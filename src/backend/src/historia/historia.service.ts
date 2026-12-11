import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { AnularEntradaDto, CrearConsultaDto } from './dto/historia.dto.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EntradaClinica {
  id: string;
  especialidad: string;
  consultorio: string;
  medicoNombre: string;
  cmp: string;
  rne?: string;
  fecha: string;
  hora: string;
  duracion: string;
  motivo: string;
  enfermedadActual: string;
  examenFisico?: string;
  estado: 'cerrada' | 'anulada';
  signosVitales?: {
    presionArterial: string;
    paEstado: string;
    frecuenciaCardiaca: number;
    fcEstado: string;
    saturacionOxigeno: number;
    satEstado: string;
    imc: number;
    imcEstado: string;
  };
  diagnosticos: Array<{
    codigo: string;
    descripcion: string;
    tipo: 'Definitivo' | 'Presuntivo';
  }>;
  receta?: {
    codigo: string;
    vigencia: string;
    medicamentos: Array<{
      nombre: string;
      dosis: string;
      despacho: string;
    }>;
    indicacionesNoFarmacologicas?: string;
  };
  anulacion?: {
    codigo: string;
    anuladoPor: string;
    anuladoEn: string;
    motivo: string;
    diagnosticoErroneo?: string;
    prescripcionCancelada?: string;
  };
}

export interface EstudioClinico {
  id: string;
  titulo: string;
  orden: string;
  fecha: string;
  estado: 'listo' | 'pendiente';
  resumen?: string;
  valores?: Array<{ nombre: string; valor: string; ref: string }>;
  /** Quien registró el resultado en laboratorio (null si está pendiente). */
  validadoPor?: string | null;
}

export interface HistoriaPaciente {
  pacienteId: string;
  nombres: string;
  apellidos: string;
  numeroDocumento: string;
  tipoDocumento: string;
  fechaNacimiento: string;
  edad: number | null;
  sexo: string;
  grupoSanguineo: string;
  numeroHc: string;
  convenio: string;
  poliza: string;
  alertasCriticas: string[];
  entradas: EntradaClinica[];
  estudios?: EstudioClinico[];
}

@Injectable()
export class HistoriaService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditoria: AuditoriaService,
  ) {}

  async getHistoria(pacienteIdOrDni: string): Promise<HistoriaPaciente> {
    // 1. Obtener paciente de la BD ya sea por UUID o por número de documento
    const pacientes = await this.dataSource.query(
      `SELECT id, tipo_documento, numero_documento, nombres, apellido_paterno, apellido_materno,
              fecha_nacimiento, sexo
       FROM pacientes.paciente
       WHERE id::text = $1 OR numero_documento = $1`,
      [pacienteIdOrDni],
    );

    const pac = pacientes[0];
    if (!pac) {
      throw new NotFoundException('Paciente no encontrado');
    }

    // Calcular edad estimada si tiene fecha_nacimiento
    let edad: number | null = null;
    if (pac.fecha_nacimiento) {
      const fn = new Date(pac.fecha_nacimiento);
      const hoy = new Date();
      edad = hoy.getFullYear() - fn.getFullYear();
    }

    {
      // Alergias del paciente
      const antecedentesBd = await this.dataSource.query(
        `SELECT tipo, descripcion FROM pacientes.antecedente WHERE paciente_id = $1`,
        [pac.id],
      );
      const alergiasBd = antecedentesBd
        .filter((a: any) => a.tipo === 'alergia')
        .map((a: any) => a.descripcion);

      // Convenio y póliza
      const conveniosBd = await this.dataSource.query(
        `SELECT c.nombre AS convenio, pc.nro_poliza
         FROM facturacion.paciente_convenio pc
         JOIN facturacion.convenio c ON c.id = pc.convenio_id
         WHERE pc.paciente_id = $1
         ORDER BY pc.vigente_desde DESC LIMIT 1`,
        [pac.id],
      );
      const convenioNombre = conveniosBd[0]?.convenio || 'Particular';
      const nroPoliza = conveniosBd[0]?.nro_poliza || 'Sin póliza';

      // Órdenes y resultados de laboratorio
      const labsBd = await this.dataSource.query(
        `SELECT 
           o.id AS orden_id,
           o.creada_en,
           oi.id AS orden_item_id,
           ex.nombre AS examen_nombre,
           r.valor,
           r.unidad,
           r.rango_referencia,
           ur.nombres || ' ' || ur.apellidos AS validado_por,
           r.observaciones,
           r.archivo_url
         FROM laboratorio.orden o
         JOIN laboratorio.orden_item oi ON oi.orden_id = o.id
         JOIN laboratorio.examen ex ON ex.id = oi.examen_id
         LEFT JOIN laboratorio.resultado r ON r.orden_item_id = oi.id
         LEFT JOIN seguridad.usuario ur ON ur.id = r.registrado_por
         WHERE o.paciente_id = $1
         ORDER BY o.creada_en DESC`,
        [pac.id],
      );

      const estudiosMapeados: EstudioClinico[] = labsBd.map((l: any) => {
        const tieneResultado = Boolean(l.valor || l.archivo_url);
        return {
          id: l.orden_item_id,
          titulo: l.examen_nombre,
          // Mismo código que muestra Laboratorio: año + últimos 6 caracteres del id.
          orden: `ORD-LAB-${new Date(l.creada_en).getFullYear()}-${l.orden_id.slice(-6).toUpperCase()}`,
          fecha: new Date(l.creada_en).toLocaleDateString('es-PE'),
          estado: tieneResultado ? ('listo' as const) : ('pendiente' as const),
          resumen: l.valor || l.observaciones || 'Pendiente de resultado',
          valores: tieneResultado
            ? [
                {
                  nombre: l.examen_nombre,
                  // La unidad se agrega solo si el valor no la trae ya escrita.
                  valor:
                    l.valor && l.unidad && !String(l.valor).includes(l.unidad)
                      ? `${l.valor} ${l.unidad}`
                      : l.valor || 'Ver archivo adjunto',
                  ref: l.rango_referencia || 'sin rango registrado',
                },
              ]
            : undefined,
          validadoPor: l.validado_por ?? null,
        };
      });

      // Consultas / HCE
      const entradasBd = await this.dataSource.query(
        `SELECT 
           e.id,
           e.fecha,
           e.motivo_consulta,
           e.enfermedad_actual,
           e.examen_fisico,
           u.nombres || ' ' || u.apellidos AS medico_nombre,
           m.cmp,
           esp.nombre AS especialidad,
           c.codigo AS consultorio_codigo,
           c.piso AS consultorio_piso,
           a.id AS anulacion_id,
           a.motivo AS anulacion_motivo,
           a.anulado_en,
           ua.nombres || ' ' || ua.apellidos AS anulado_por_nombre
         FROM hce.entrada e
         JOIN agenda.medico m ON m.id = e.medico_id
         JOIN seguridad.usuario u ON u.id = m.usuario_id
         JOIN agenda.especialidad esp ON esp.id = m.especialidad_id
         LEFT JOIN agenda.cita ci ON ci.id = e.cita_id
         LEFT JOIN agenda.consultorio c ON c.id = ci.consultorio_id
         LEFT JOIN hce.anulacion a ON a.entrada_id = e.id
         LEFT JOIN seguridad.usuario ua ON ua.id = a.anulado_por
         WHERE e.paciente_id = $1
         ORDER BY e.fecha DESC`,
        [pac.id],
      );

      const entradaIds = entradasBd.map((e: any) => e.id);
      let diagnosticosBd: any[] = [];
      let recetasBd: any[] = [];
      let indicacionesBd: any[] = [];

      if (entradaIds.length > 0) {
        diagnosticosBd = await this.dataSource.query(
          `SELECT d.entrada_id, d.cie10_codigo, c.descripcion, d.tipo
           FROM hce.diagnostico d
           JOIN hce.cie10 c ON c.codigo = d.cie10_codigo
           WHERE d.entrada_id = ANY($1)`,
          [entradaIds],
        );

        recetasBd = await this.dataSource.query(
          `SELECT entrada_id, medicamento, dosis, frecuencia, duracion_dias
           FROM hce.receta_item
           WHERE entrada_id = ANY($1)`,
          [entradaIds],
        );

        indicacionesBd = await this.dataSource.query(
          `SELECT entrada_id, descripcion
           FROM hce.indicacion
           WHERE entrada_id = ANY($1)`,
          [entradaIds],
        );
      }

      const diagMap = new Map<string, any[]>();
      diagnosticosBd.forEach((d: any) => {
        if (!diagMap.has(d.entrada_id)) diagMap.set(d.entrada_id, []);
        diagMap.get(d.entrada_id)!.push({
          codigo: d.cie10_codigo,
          descripcion: d.descripcion,
          tipo: d.tipo === 'principal' ? 'Definitivo' : 'Presuntivo',
        });
      });

      const recetaMap = new Map<string, any[]>();
      recetasBd.forEach((r: any) => {
        if (!recetaMap.has(r.entrada_id)) recetaMap.set(r.entrada_id, []);
        recetaMap.get(r.entrada_id)!.push({
          nombre: r.medicamento,
          dosis: `${r.dosis} · ${r.frecuencia} por ${r.duracion_dias} días`,
          despacho: '',
        });
      });

      const indMap = new Map<string, string>();
      indicacionesBd.forEach((i: any) => {
        indMap.set(i.entrada_id, i.descripcion);
      });

      const entradasMapeadas: EntradaClinica[] = entradasBd.map((e: any) => {
        const fechaObj = new Date(e.fecha);
        const fechaStr = fechaObj.toLocaleDateString('es-PE', {
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        });
        const horaStr = fechaObj.toLocaleTimeString('es-PE', {
          hour: '2-digit',
          minute: '2-digit',
        }) + ' hrs';

        const esAnulada = Boolean(e.anulacion_id);
        const diags = diagMap.get(e.id) || [];
        const meds = recetaMap.get(e.id) || [];
        const ind = indMap.get(e.id);

        return {
          id: e.id,
          especialidad: e.especialidad,
          consultorio: e.consultorio_codigo
            ? `Consultorio ${e.consultorio_codigo} · Piso ${e.consultorio_piso}`
            : 'Sin consultorio asociado',
          medicoNombre: `Dr(a). ${e.medico_nombre}`,
          cmp: e.cmp,
          fecha: fechaStr,
          hora: horaStr,
          duracion: '30 min',
          motivo: e.motivo_consulta,
          enfermedadActual: e.enfermedad_actual,
          examenFisico: e.examen_fisico ?? undefined,
          estado: esAnulada ? ('anulada' as const) : ('cerrada' as const),
          // Sin tabla de signos vitales en el esquema: no se inventan valores.
          diagnosticos: diags,
          receta: meds.length > 0 ? {
            codigo: `#RX-2026-${e.id.substring(0, 5).toUpperCase()}`,
            vigencia: '30 días',
            medicamentos: meds,
            indicacionesNoFarmacologicas: ind,
          } : undefined,
          anulacion: esAnulada ? {
            codigo: `#ANUL-${e.id.substring(0, 8).toUpperCase()}`,
            anuladoPor: e.anulado_por_nombre || 'Médico auditor',
            anuladoEn: new Date(e.anulado_en).toLocaleString('es-PE'),
            motivo: e.anulacion_motivo,
          } : undefined,
        };
      });

      return {
        pacienteId: pac.id,
        nombres: pac.nombres,
        apellidos: `${pac.apellido_paterno} ${pac.apellido_materno || ''}`.trim(),
        numeroDocumento: pac.numero_documento,
        tipoDocumento: pac.tipo_documento,
        fechaNacimiento: pac.fecha_nacimiento,
        edad,
        sexo: pac.sexo === 'M' || pac.sexo === 'Masculino' ? 'Masculino' : 'Femenino',
        grupoSanguineo: 'No registrado',
        numeroHc: `HC-${pac.numero_documento ? pac.numero_documento.slice(-6) : '000000'}`,
        convenio: convenioNombre,
        poliza: nroPoliza,
        alertasCriticas: alergiasBd,
        entradas: entradasMapeadas,
        estudios: estudiosMapeados,
      };
    }

  }

  async anularEntrada(
    dto: AnularEntradaDto,
    usuarioId: string,
  ): Promise<{ success: boolean; mensaje: string; anulacionId: string }> {
    if (!UUID_PATTERN.test(dto.entradaId)) {
      throw new BadRequestException('entradaId debe ser un UUID válido');
    }

    const motivoLimpio = (dto.motivo || '').trim();
    if (motivoLimpio.length < 10) {
      throw new BadRequestException('El motivo de anulación debe tener al menos 10 caracteres');
    }

    return this.dataSource.transaction(async (manager) => {
      const [entrada]: Array<{ paciente_id: string }> = await manager.query(
        `SELECT paciente_id
         FROM hce.entrada
         WHERE id = $1
         FOR UPDATE`,
        [dto.entradaId],
      );
      if (!entrada) {
        throw new NotFoundException('Entrada clínica no encontrada');
      }

      const anulaciones: Array<{ id: string }> = await manager.query(
        `SELECT id FROM hce.anulacion WHERE entrada_id = $1`,
        [dto.entradaId],
      );
      if (anulaciones.length > 0) {
        throw new ConflictException('La entrada clínica ya está anulada');
      }

      const [anulacion]: Array<{ id: string }> = await manager.query(
        `INSERT INTO hce.anulacion (entrada_id, anulado_por, motivo)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [dto.entradaId, usuarioId, motivoLimpio],
      );

      await this.auditoria.registrar({
        usuarioId,
        accion: 'ANULACION',
        recurso: 'hce.anulacion',
        recursoId: dto.entradaId,
        pacienteId: entrada.paciente_id,
        detalle: {
          accion: 'ANULAR_ENTRADA_HCE',
          motivo: motivoLimpio,
          norma: 'NTS N° 139-MINSA',
        },
      }, manager);

      return {
        success: true,
        mensaje: 'Entrada anulada formalmente conforme a NTS N° 139-MINSA.',
        anulacionId: anulacion.id,
      };
    });
  }

  async crearConsulta(
    dto: CrearConsultaDto,
    usuarioId: string,
  ): Promise<{ success: boolean; id: string; mensaje: string }> {
    const diagnosticoCie10 = (dto.diagnosticoCie10 || '').trim();
    if (!diagnosticoCie10) {
      throw new BadRequestException('El diagnóstico CIE-10 es obligatorio');
    }

    const cie10 = await this.dataSource.query(
      `SELECT codigo FROM hce.cie10 WHERE codigo = $1 LIMIT 1`,
      [diagnosticoCie10],
    );
    if (cie10.length === 0) {
      throw new BadRequestException('El diagnóstico CIE-10 no existe');
    }

    // La consulta la firma el médico vinculado al usuario de la sesión.
    const medicos: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM agenda.medico WHERE usuario_id = $1 AND activo`,
      [usuarioId],
    );
    const medicoId = medicos[0]?.id;
    if (!medicoId) {
      throw new ForbiddenException('Solo un médico activo puede registrar consultas en la HCE.');
    }

    const prescripcion = dto.prescripcion?.trim();
    const entradaId = await this.dataSource.transaction(async (manager) => {
      const insertResult = await manager.query(
        `INSERT INTO hce.entrada (paciente_id, medico_id, motivo_consulta, enfermedad_actual, examen_fisico)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [
          dto.pacienteId,
          medicoId,
          dto.motivoConsulta,
          dto.enfermedadActual,
          dto.examenFisico || 'Sin particularidades en examen físico.',
        ],
      );
      const id = insertResult[0]?.id;

      await manager.query(
        `INSERT INTO hce.diagnostico (entrada_id, cie10_codigo, tipo)
         VALUES ($1, $2, 'principal')
         ON CONFLICT DO NOTHING`,
        [id, diagnosticoCie10],
      );

      if (prescripcion) {
        await manager.query(
          `INSERT INTO hce.indicacion (entrada_id, descripcion)
           VALUES ($1, $2)`,
          [id, prescripcion],
        );
      }

      await this.auditoria.registrar({
        usuarioId,
        accion: 'ESCRITURA',
        recurso: 'hce.entrada',
        recursoId: id,
        pacienteId: dto.pacienteId,
        detalle: prescripcion ? { prescripcion } : {},
      }, manager);

      return id;
    });

    return {
      success: true,
      id: entradaId,
      mensaje: 'Nueva consulta médica registrada con éxito en la HCE.',
    };
  }
}
