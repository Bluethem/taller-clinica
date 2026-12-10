import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EmitirComprobanteDto } from './dto/emitir-comprobante.dto.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ConvenioInfo {
  convenioId: number;
  nombre: string;
  tipo: string;
  nroPoliza: string | null;
  copagoPct: number;
}

export interface TarifaItem {
  conceptoId: number;
  codigo: string;
  descripcion: string;
  precioBase: number;
  coberturaEpsPct: number;
  copagoPct: number;
  copagoPaciente: number;
  montoEps: number;
}

export interface GlosaInfo {
  id: string;
  motivo: string;
  monto: number;
  estado: string;
  registradaEn: string;
}

/** Comprobante emitido para la atención (foto de lo cobrado, no la tarifa de hoy). */
export interface ComprobanteInfo {
  id: string;
  codigo: string;
  tipo: string;
  convenio: string;
  emitidoEn: string;
  totalCopago: number;
  totalEps: number;
  glosas: GlosaInfo[];
}

export interface LiquidacionData {
  pacienteId: string;
  pacienteNombre: string;
  pacienteDni: string;
  email: string | null;
  citaId: string | null;
  citaInicio: string | null;
  /** La atención ya tiene un comprobante emitido: no se debe cobrar dos veces. */
  yaFacturada: boolean;
  comprobante: ComprobanteInfo | null;
  medicoNombre: string | null;
  especialidad: string | null;
  consultorio: string | null;
  convenio: ConvenioInfo;
  /** Convenio vigente del paciente (puede diferir del aplicado). */
  convenioPacienteId: number;
  vigenteHasta: string | null;
  items: TarifaItem[];
  /** Conceptos de la atención sin tarifa vigente en el convenio aplicado. */
  sinTarifa: string[];
  totalBruto: number;
  totalCopago: number;
  totalEps: number;
  igv: number;
}

export interface AtencionPendiente {
  citaId: string;
  inicio: string;
  pacienteId: string;
  pacienteNombre: string;
  pacienteDni: string;
  medicoNombre: string;
  especialidad: string;
}

export interface ComprobanteEmitido {
  success: boolean;
  comprobanteId: string;
  numero: string;
  tipo: string;
  serie: string;
  totalCobrado: number;
  mensaje: string;
}


@Injectable()
export class FacturacionService {
  constructor(private readonly dataSource: DataSource) {}

  /** Atenciones (citas atendidas) que aún no tienen comprobante emitido. */
  async getPendientes(): Promise<AtencionPendiente[]> {
    const rows = await this.dataSource.query(
      `SELECT c.id AS cita_id, c.inicio, p.id AS paciente_id,
              p.nombres || ' ' || p.apellido_paterno || ' ' || p.apellido_materno AS paciente_nombre,
              p.numero_documento,
              u.nombres || ' ' || u.apellidos AS medico_nombre,
              e.nombre AS especialidad
         FROM agenda.cita c
         JOIN pacientes.paciente p  ON p.id = c.paciente_id
         JOIN agenda.medico m       ON m.id = c.medico_id
         JOIN seguridad.usuario u   ON u.id = m.usuario_id
         JOIN agenda.especialidad e ON e.id = m.especialidad_id
        WHERE c.estado = 'atendida'
          AND NOT EXISTS (
                SELECT 1 FROM facturacion.comprobante f
                 WHERE f.cita_id = c.id AND f.estado = 'emitido')
        ORDER BY c.inicio DESC
        LIMIT 100`,
    );
    return rows.map((r: Record<string, unknown>) => ({
      citaId: String(r.cita_id),
      inicio: r.inicio instanceof Date ? r.inicio.toISOString() : String(r.inicio),
      pacienteId: String(r.paciente_id),
      pacienteNombre: String(r.paciente_nombre),
      pacienteDni: String(r.numero_documento),
      medicoNombre: String(r.medico_nombre),
      especialidad: String(r.especialidad),
    }));
  }

  /** Últimos comprobantes emitidos con atención asociada (para glosar o anular). */
  async getComprobantesEmitidos(): Promise<
    Array<{
      comprobanteId: string;
      codigo: string;
      emitidoEn: string;
      citaId: string;
      pacienteId: string;
      pacienteNombre: string;
      pacienteDni: string;
      glosasAbiertas: number;
    }>
  > {
    const rows = await this.dataSource.query(
      `SELECT f.id, f.serie, f.numero, f.emitido_en, f.cita_id, p.id AS paciente_id,
              p.nombres || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '') AS paciente_nombre,
              p.numero_documento,
              (SELECT count(*)::int FROM facturacion.glosa g
                WHERE g.comprobante_id = f.id AND g.estado = 'abierta') AS glosas_abiertas
         FROM facturacion.comprobante f
         JOIN pacientes.paciente p ON p.id = f.paciente_id
        WHERE f.estado = 'emitido' AND f.cita_id IS NOT NULL
        ORDER BY f.emitido_en DESC
        LIMIT 50`,
    );
    return rows.map((r: any) => ({
      comprobanteId: r.id,
      codigo: `${r.serie}-${String(r.numero).padStart(7, '0')}`,
      emitidoEn: new Date(r.emitido_en).toISOString(),
      citaId: r.cita_id,
      pacienteId: r.paciente_id,
      pacienteNombre: String(r.paciente_nombre).trim(),
      pacienteDni: r.numero_documento,
      glosasAbiertas: Number(r.glosas_abiertas),
    }));
  }

  async getConvenios(): Promise<Array<{ id: number; nombre: string; tipo: string }>> {
    const rows = await this.dataSource.query(
      `SELECT id, nombre, tipo FROM facturacion.convenio ORDER BY id`,
    );
    return rows.map((r: Record<string, unknown>) => ({
      id: Number(r.id),
      nombre: String(r.nombre),
      tipo: String(r.tipo),
    }));
  }

  /**
   * Liquidación de una atención real: consulta según la especialidad de la
   * cita + exámenes pedidos al paciente ese mismo día, valorizados con la
   * tarifa vigente del convenio (el del paciente o el elegido en caja).
   * Sin datos inventados: si algo no existe, se devuelve vacío o nulo.
   */
  async getLiquidacion(
    pacienteId: string,
    citaId?: string,
    convenioId?: number,
  ): Promise<LiquidacionData> {
    if (!UUID.test(pacienteId ?? '')) {
      throw new BadRequestException('pacienteId es obligatorio y debe ser un UUID válido.');
    }
    if (citaId !== undefined && !UUID.test(citaId)) {
      throw new BadRequestException('citaId debe ser un UUID válido.');
    }
    if (convenioId !== undefined && (!Number.isInteger(convenioId) || convenioId < 1)) {
      throw new BadRequestException('convenioId debe ser un entero positivo.');
    }

    const [pac] = await this.dataSource.query(
      `SELECT p.id, p.nombres, p.apellido_paterno, p.apellido_materno,
              p.numero_documento, p.email
         FROM pacientes.paciente p WHERE p.id = $1`,
      [pacienteId],
    );
    if (!pac) throw new NotFoundException('Paciente no encontrado.');

    // Atención: la indicada, o la última atendida sin comprobante, o la última atendida.
    const [cita] = await this.dataSource.query(
      `SELECT c.id, c.inicio,
              u.nombres || ' ' || u.apellidos AS medico_nombre,
              e.nombre AS especialidad,
              co.codigo AS consultorio,
              EXISTS (SELECT 1 FROM facturacion.comprobante f
                       WHERE f.cita_id = c.id AND f.estado = 'emitido') AS ya_facturada
         FROM agenda.cita c
         JOIN agenda.medico m       ON m.id = c.medico_id
         JOIN seguridad.usuario u   ON u.id = m.usuario_id
         JOIN agenda.especialidad e ON e.id = m.especialidad_id
         JOIN agenda.consultorio co ON co.id = c.consultorio_id
        WHERE c.paciente_id = $1
          AND ($2::uuid IS NULL OR c.id = $2::uuid)
          AND ($2::uuid IS NOT NULL OR c.estado = 'atendida')
        ORDER BY 6 ASC, c.inicio DESC
        LIMIT 1`,
      [pacienteId, citaId ?? null],
    );
    if (citaId && !cita) {
      throw new NotFoundException('La atención no existe o no pertenece al paciente.');
    }

    // Convenio vigente del paciente (Particular si no tiene).
    const [convPaciente] = await this.dataSource.query(
      `SELECT pc.convenio_id, pc.nro_poliza, pc.vigente_hasta
         FROM facturacion.paciente_convenio pc
        WHERE pc.paciente_id = $1
          AND pc.vigente_desde <= CURRENT_DATE
          AND (pc.vigente_hasta IS NULL OR pc.vigente_hasta >= CURRENT_DATE)
        ORDER BY pc.vigente_desde DESC LIMIT 1`,
      [pacienteId],
    );
    const [particular] = await this.dataSource.query(
      `SELECT id FROM facturacion.convenio WHERE tipo = 'particular' ORDER BY id LIMIT 1`,
    );
    const convenioPacienteId = Number(convPaciente?.convenio_id ?? particular?.id ?? 1);
    const aplicadoId = convenioId ?? convenioPacienteId;
    const [conv] = await this.dataSource.query(
      `SELECT id, nombre, tipo FROM facturacion.convenio WHERE id = $1`,
      [aplicadoId],
    );
    if (!conv) throw new BadRequestException('El convenio indicado no existe.');

    // Conceptos de la atención.
    const conceptos: string[] = [];
    if (cita) {
      conceptos.push(/medicina general/i.test(cita.especialidad) ? 'CONS_MG' : 'CONS_ESP');
      const examenes = await this.dataSource.query(
        `SELECT DISTINCT CASE ex.tipo WHEN 'imagen' THEN 'IMG_' ELSE 'LAB_' END || ex.codigo AS codigo
           FROM laboratorio.orden o
           JOIN laboratorio.orden_item oi ON oi.orden_id = o.id
           JOIN laboratorio.examen ex     ON ex.id = oi.examen_id
          WHERE o.paciente_id = $1
            AND o.creada_en::date = $2::timestamptz::date`,
        [pacienteId, cita.inicio],
      );
      for (const ex of examenes as Array<{ codigo: string }>) conceptos.push(ex.codigo);
    }

    const tarifas: Array<Record<string, unknown>> = conceptos.length
      ? await this.dataSource.query(
          `SELECT co.id AS concepto_id, co.codigo, co.descripcion, t.precio, t.copago_pct
             FROM facturacion.concepto co
             JOIN facturacion.tarifa t ON t.concepto_id = co.id
            WHERE t.convenio_id = $1
              AND co.codigo = ANY($2::varchar[])
              AND t.vigente_desde <= CURRENT_DATE
              AND (t.vigente_hasta IS NULL OR t.vigente_hasta > CURRENT_DATE)
            ORDER BY co.id`,
          [aplicadoId, conceptos],
        )
      : [];

    const items: TarifaItem[] = tarifas.map((t) => {
      const precio = Number(t.precio);
      const copagoPct = Number(t.copago_pct);
      const copagoPaciente = Math.round(precio * copagoPct) / 100;
      return {
        conceptoId: Number(t.concepto_id),
        codigo: String(t.codigo),
        descripcion: String(t.descripcion),
        precioBase: precio,
        coberturaEpsPct: 100 - copagoPct,
        copagoPct,
        copagoPaciente,
        montoEps: Math.round((precio - copagoPaciente) * 100) / 100,
      };
    });
    const conTarifa = new Set(items.map((i) => i.codigo));
    const redondear = (n: number) => Math.round(n * 100) / 100;
    const totalBruto = redondear(items.reduce((s, i) => s + i.precioBase, 0));
    const totalCopago = redondear(items.reduce((s, i) => s + i.copagoPaciente, 0));
    const totalEps = redondear(items.reduce((s, i) => s + i.montoEps, 0));
    const fecha = (v: unknown) =>
      v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : null;

    return {
      pacienteId,
      pacienteNombre: `${pac.nombres} ${pac.apellido_paterno} ${pac.apellido_materno}`,
      pacienteDni: pac.numero_documento,
      email: pac.email ?? null,
      citaId: cita?.id ?? null,
      citaInicio: fecha(cita?.inicio),
      yaFacturada: Boolean(cita?.ya_facturada),
      comprobante: cita?.ya_facturada ? await this.getComprobanteDeCita(cita.id) : null,
      medicoNombre: cita?.medico_nombre ?? null,
      especialidad: cita?.especialidad ?? null,
      consultorio: cita?.consultorio ?? null,
      convenio: {
        convenioId: Number(conv.id),
        nombre: conv.nombre,
        tipo: conv.tipo,
        nroPoliza: Number(conv.id) === convenioPacienteId ? (convPaciente?.nro_poliza ?? null) : null,
        copagoPct: items[0]?.copagoPct ?? (conv.tipo === 'particular' ? 100 : 0),
      },
      convenioPacienteId,
      vigenteHasta:
        Number(conv.id) === convenioPacienteId ? fecha(convPaciente?.vigente_hasta)?.slice(0, 10) ?? null : null,
      items,
      sinTarifa: conceptos.filter((c) => !conTarifa.has(c)),
      totalBruto,
      totalCopago,
      totalEps,
      igv: redondear(totalCopago - totalCopago / 1.18),
    };
  }

  private async getComprobanteDeCita(citaId: string): Promise<ComprobanteInfo | null> {
    const [c] = await this.dataSource.query(
      `SELECT f.id, f.tipo, f.serie, f.numero, f.emitido_en, cv.nombre AS convenio,
              COALESCE(SUM(i.copago_monto), 0) AS total_copago,
              COALESCE(SUM(i.precio_unitario * i.cantidad - i.copago_monto), 0) AS total_eps
         FROM facturacion.comprobante f
         JOIN facturacion.convenio cv ON cv.id = f.convenio_id
         LEFT JOIN facturacion.comprobante_item i ON i.comprobante_id = f.id
        WHERE f.cita_id = $1 AND f.estado = 'emitido'
        GROUP BY f.id, cv.nombre
        ORDER BY f.emitido_en DESC
        LIMIT 1`,
      [citaId],
    );
    if (!c) return null;
    const glosas = await this.dataSource.query(
      `SELECT id, motivo, monto, estado, registrada_en
         FROM facturacion.glosa WHERE comprobante_id = $1 ORDER BY registrada_en DESC`,
      [c.id],
    );
    return {
      id: c.id,
      codigo: `${c.serie}-${String(c.numero).padStart(7, '0')}`,
      tipo: c.tipo === 'boleta' ? 'Boleta' : 'Factura',
      convenio: c.convenio,
      emitidoEn: new Date(c.emitido_en).toISOString(),
      totalCopago: Number(c.total_copago),
      totalEps: Number(c.total_eps),
      glosas: glosas.map((g: any) => ({
        id: g.id,
        motivo: g.motivo,
        monto: Number(g.monto),
        estado: g.estado,
        registradaEn: new Date(g.registrada_en).toISOString(),
      })),
    };
  }

  /**
   * Registra una glosa (observación del financiador) sobre un comprobante emitido.
   * El monto glosado no puede superar lo que se cobra al convenio.
   */
  async registrarGlosa(
    dto: { comprobanteId?: string; motivo?: string; monto?: number },
    usuarioId: string,
  ): Promise<GlosaInfo> {
    if (!dto.comprobanteId || !UUID.test(dto.comprobanteId)) {
      throw new BadRequestException('comprobanteId debe ser un UUID válido.');
    }
    const motivo = (dto.motivo ?? '').trim();
    if (motivo.length < 10 || motivo.length > 300) {
      throw new BadRequestException('El motivo de la glosa debe tener entre 10 y 300 caracteres.');
    }
    const monto = Math.round(Number(dto.monto) * 100) / 100;
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new BadRequestException('El monto glosado debe ser mayor a 0.');
    }

    return this.dataSource.transaction(async (m) => {
      const [c] = await m.query(
        `SELECT f.id, f.estado, f.paciente_id,
                (SELECT COALESCE(SUM(i.precio_unitario * i.cantidad - i.copago_monto), 0)
                   FROM facturacion.comprobante_item i WHERE i.comprobante_id = f.id) AS total_eps,
                (SELECT COALESCE(SUM(g.monto), 0)
                   FROM facturacion.glosa g WHERE g.comprobante_id = f.id) AS glosado
           FROM facturacion.comprobante f
          WHERE f.id = $1
          FOR UPDATE`,
        [dto.comprobanteId],
      );
      if (!c) throw new NotFoundException('Comprobante no encontrado.');
      if (c.estado !== 'emitido') {
        throw new ConflictException('No se puede glosar un comprobante anulado.');
      }
      const disponible = Number(c.total_eps) - Number(c.glosado);
      if (Number(c.total_eps) <= 0) {
        throw new BadRequestException('El comprobante no tiene monto a cargo de un convenio: no admite glosas.');
      }
      if (monto > disponible + 0.001) {
        throw new BadRequestException(
          `El monto glosado supera lo cobrable al convenio (disponible: S/ ${disponible.toFixed(2)}).`,
        );
      }
      const [g] = await m.query(
        `INSERT INTO facturacion.glosa (comprobante_id, motivo, monto)
         VALUES ($1, $2, $3)
         RETURNING id, motivo, monto, estado, registrada_en`,
        [dto.comprobanteId, motivo, monto],
      );
      await m.query(
        `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
         VALUES ($1, 'ESCRITURA', 'facturacion.glosa', $2, $3, $4::jsonb)`,
        [usuarioId, g.id, c.paciente_id, JSON.stringify({ accion: 'REGISTRAR_GLOSA', comprobanteId: dto.comprobanteId, motivo, monto })],
      );
      return {
        id: g.id,
        motivo: g.motivo,
        monto: Number(g.monto),
        estado: g.estado,
        registradaEn: new Date(g.registrada_en).toISOString(),
      };
    });
  }

  /** Cierra una glosa abierta: 'subsanada' (se corrigió) o 'aceptada' (se asume el descuento). */
  async resolverGlosa(
    glosaId: string,
    estado: string | undefined,
    usuarioId: string,
  ): Promise<GlosaInfo> {
    if (!UUID.test(glosaId)) throw new BadRequestException('El id de la glosa no es válido.');
    if (estado !== 'subsanada' && estado !== 'aceptada') {
      throw new BadRequestException("El estado debe ser 'subsanada' o 'aceptada'.");
    }
    return this.dataSource.transaction(async (m) => {
      const [g] = await m.query(
        `SELECT g.id, g.estado, f.paciente_id
           FROM facturacion.glosa g
           JOIN facturacion.comprobante f ON f.id = g.comprobante_id
          WHERE g.id = $1
          FOR UPDATE OF g`,
        [glosaId],
      );
      if (!g) throw new NotFoundException('Glosa no encontrada.');
      if (g.estado !== 'abierta') throw new ConflictException('La glosa ya está resuelta.');
      // En un UPDATE … RETURNING, TypeORM (postgres) devuelve [filas, cantidad].
      const salida = await m.query(
        `UPDATE facturacion.glosa SET estado = $2, resuelta_en = now()
          WHERE id = $1
          RETURNING id, motivo, monto, estado, registrada_en`,
        [glosaId, estado],
      );
      const r = Array.isArray(salida[0]) ? salida[0][0] : salida[0];
      await m.query(
        `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
         VALUES ($1, 'ESCRITURA', 'facturacion.glosa', $2, $3, $4::jsonb)`,
        [usuarioId, glosaId, g.paciente_id, JSON.stringify({ accion: 'RESOLVER_GLOSA', estado })],
      );
      return {
        id: r.id,
        motivo: r.motivo,
        monto: Number(r.monto),
        estado: r.estado,
        registradaEn: new Date(r.registrada_en).toISOString(),
      };
    });
  }

  /**
   * Anula un comprobante emitido (no se borra: queda con estado 'anulado' y
   * el motivo en la bitácora). La atención vuelve a la lista de pendientes.
   */
  async anularComprobante(
    comprobanteId: string,
    motivoEntrada: string | undefined,
    usuarioId: string,
  ): Promise<{ id: string; estado: 'anulado'; mensaje: string }> {
    if (!UUID.test(comprobanteId)) {
      throw new BadRequestException('El id del comprobante no es válido.');
    }
    const motivo = (motivoEntrada ?? '').trim();
    if (motivo.length < 10) {
      throw new BadRequestException('El motivo de anulación debe tener al menos 10 caracteres.');
    }
    return this.dataSource.transaction(async (m) => {
      const [c] = await m.query(
        `SELECT id, estado, paciente_id, serie, numero FROM facturacion.comprobante WHERE id = $1 FOR UPDATE`,
        [comprobanteId],
      );
      if (!c) throw new NotFoundException('Comprobante no encontrado.');
      if (c.estado === 'anulado') throw new ConflictException('El comprobante ya está anulado.');
      const [{ abiertas }] = await m.query(
        `SELECT count(*)::int AS abiertas FROM facturacion.glosa
          WHERE comprobante_id = $1 AND estado = 'abierta'`,
        [comprobanteId],
      );
      if (abiertas > 0) {
        throw new ConflictException('El comprobante tiene glosas abiertas: resuélvalas antes de anularlo.');
      }
      await m.query(`UPDATE facturacion.comprobante SET estado = 'anulado' WHERE id = $1`, [comprobanteId]);
      const codigo = `${c.serie}-${String(c.numero).padStart(7, '0')}`;
      await m.query(
        `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
         VALUES ($1, 'ANULACION', 'facturacion.comprobante', $2, $3, $4::jsonb)`,
        [usuarioId, comprobanteId, c.paciente_id, JSON.stringify({ accion: 'ANULAR_COMPROBANTE', codigo, motivo })],
      );
      return { id: comprobanteId, estado: 'anulado' as const, mensaje: `Comprobante ${codigo} anulado.` };
    });
  }

  async emitirComprobante(
    dto: EmitirComprobanteDto,
    usuarioId: string,
  ): Promise<ComprobanteEmitido> {
    const emitidoPor = usuarioId;

    // Calcular siguiente número de comprobante para la serie
    const res = await this.dataSource.query(
      `SELECT COALESCE(MAX(numero), 0) + 1 AS siguiente
       FROM facturacion.comprobante
       WHERE serie = $1`,
      [dto.serie],
    );
    const numero: number = res[0].siguiente;

    // Insertar comprobante
    const compResult = await this.dataSource.query(
      `INSERT INTO facturacion.comprobante
         (tipo, serie, numero, paciente_id, convenio_id, cita_id, emitido_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [dto.tipo, dto.serie, numero, dto.pacienteId, dto.convenioId, dto.citaId ?? null, emitidoPor],
    );
    const comprobanteId: string = compResult[0].id;

    // Insertar ítems
    for (const item of dto.items) {
      await this.dataSource.query(
        `INSERT INTO facturacion.comprobante_item
           (comprobante_id, concepto_id, cantidad, precio_unitario, copago_monto)
         VALUES ($1, $2, $3, $4, $5)`,
        [comprobanteId, item.conceptoId, item.cantidad, item.precioUnitario, item.copagoMonto],
      );
    }

    // Registrar auditoría
    const totalCopago = dto.items.reduce((s, i) => s + i.copagoMonto, 0);
    try {
      await this.dataSource.query(
        `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
         VALUES ($1, 'ESCRITURA', 'facturacion.comprobante', $2, $3, $4::jsonb)`,
        [
          emitidoPor,
          comprobanteId,
          dto.pacienteId,
          JSON.stringify({
            accion: 'EMITIR_COMPROBANTE',
            tipo: dto.tipo,
            serie: dto.serie,
            numero,
            metodoPago: dto.metodoPago,
            referenciaPos: dto.referenciaPos,
            totalCopago,
          }),
        ],
      );
    } catch (err) {
      console.error('Error auditoria facturacion:', err);
    }

    const tipoLabel = dto.tipo === 'boleta' ? 'Boleta' : 'Factura';
    const codigoDoc = `${dto.serie}-${String(numero).padStart(7, '0')}`;

    return {
      success: true,
      comprobanteId,
      numero: codigoDoc,
      tipo: tipoLabel,
      serie: dto.serie,
      totalCobrado: totalCopago,
      mensaje: `${tipoLabel} ${codigoDoc} emitida con éxito.`,
    };
  }
}
