import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PublicarResultadoDto } from './dto/publicar-resultado.dto.js';

export interface OrdenLaboratorio {
  ordenId: string;
  ordenItemId: string;
  codigoOrden: string;
  pacienteId: string;
  pacienteNombre: string;
  pacienteDni: string;
  pacienteEdad: number | null;
  examenId: number;
  examenCodigo: string;
  examenNombre: string;
  examenDetalle: string;
  medicoNombre: string;
  prioridad: 'en_proceso' | 'urgente' | 'rutina';
  tiempo: string;
  estado: 'en_proceso' | 'urgente' | 'rutina' | 'validado';
  hc: string;
  tubo: string;
  muestra: string;
  fechaToma: string;
  /** Quien registró el resultado; null mientras está pendiente. */
  bioquimico: string | null;
  valores: {
    colTotal: number | null;
    trigliceridos: number | null;
    colHdl: number | null;
    colLdl: number | null;
  };
  resultadoValor?: string;
  resultadoUnidad?: string;
  resultadoRango?: string;
  observaciones: string;
  /** Último rechazo de muestra sin resultado posterior (requiere nueva toma). */
  rechazo: { motivo: string; en: string; por: string } | null;
}

/** Tiempo desde que se creó la orden, p. ej. "hace 3 h"; reemplaza las metas fijas de 2 h / 4 h. */
export function tiempoTranscurrido(desde: Date | string | null, ahora: Date = new Date()): string {
  if (!desde) return 'sin fecha';
  const minutos = Math.max(0, Math.floor((ahora.getTime() - new Date(desde).getTime()) / 60000));
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  return `hace ${Math.floor(horas / 24)} d`;
}

@Injectable()
export class LaboratorioService {
  constructor(private readonly dataSource: DataSource) {}

  async getColaOrdenes(): Promise<OrdenLaboratorio[]> {
    try {
      const rows = await this.dataSource.query(`
        SELECT
          o.id AS orden_id,
          oi.id AS orden_item_id,
          'ORD-LAB-' || to_char(o.creada_en, 'YYYY') || '-' || UPPER(RIGHT(o.id::text, 6)) AS codigo_orden,
          p.id AS paciente_id,
          p.nombres || ' ' || p.apellido_paterno || ' ' || COALESCE(p.apellido_materno, '') AS paciente_nombre,
          p.numero_documento AS paciente_dni,
          DATE_PART('year', AGE(p.fecha_nacimiento))::int AS paciente_edad,
          e.id AS examen_id,
          e.codigo AS examen_codigo,
          e.nombre AS examen_nombre,
          COALESCE(o.indicacion_clinica, e.nombre) AS examen_detalle,
          COALESCE('Dr(a). ' || u.nombres || ' ' || u.apellidos, 'Dr(a). Consulta Externa') AS medico_nombre,
          esp.nombre AS especialidad_nombre,
          o.creada_en,
          r.id AS resultado_id,
          r.valor AS resultado_valor,
          r.unidad AS resultado_unidad,
          r.rango_referencia AS resultado_rango,
          r.archivo_url AS resultado_archivo,
          r.observaciones AS resultado_obs,
          r.registrado_en,
          ur.nombres || ' ' || ur.apellidos AS bioquimico_nombre,
          rz.detalle->>'motivo' AS rechazo_motivo,
          rz.ocurrio_en AS rechazo_en,
          rz.por AS rechazo_por
        FROM laboratorio.orden o
        JOIN laboratorio.orden_item oi ON oi.orden_id = o.id
        JOIN laboratorio.examen e ON e.id = oi.examen_id
        JOIN pacientes.paciente p ON p.id = o.paciente_id
        LEFT JOIN agenda.medico m ON m.id = o.medico_id
        LEFT JOIN seguridad.usuario u ON u.id = m.usuario_id
        LEFT JOIN agenda.especialidad esp ON esp.id = m.especialidad_id
        LEFT JOIN laboratorio.resultado r ON r.orden_item_id = oi.id
        LEFT JOIN seguridad.usuario ur ON ur.id = r.registrado_por
        LEFT JOIN LATERAL (
          SELECT b.detalle, b.ocurrio_en, ub.nombres || ' ' || ub.apellidos AS por
            FROM auditoria.bitacora b
            LEFT JOIN seguridad.usuario ub ON ub.id = b.usuario_id
           WHERE b.recurso = 'laboratorio.orden_item'
             AND b.recurso_id = oi.id
             AND b.detalle->>'accion' = 'RECHAZAR_MUESTRA'
           ORDER BY b.ocurrio_en DESC
           LIMIT 1
        ) rz ON r.id IS NULL
        ORDER BY
          CASE WHEN r.id IS NULL THEN 0 ELSE 1 END ASC,
          o.creada_en DESC,
          oi.id ASC
      `);

      return rows.map((row: any) => {
        const esValidado = !!row.resultado_id;
        const indicacion = (row.examen_detalle || '').toLowerCase();
        const esUrgente =
          indicacion.includes('descartar') ||
          indicacion.includes('infeccioso') ||
          indicacion.includes('urgente') ||
          indicacion.includes('trauma');
        const prioridad: 'urgente' | 'rutina' | 'en_proceso' = esUrgente ? 'urgente' : 'rutina';
        const estado: 'validado' | 'urgente' | 'rutina' | 'en_proceso' = esValidado ? 'validado' : prioridad;

        // Metadatos de tubo y muestra según examen
        let tubo = 'Tubo Vacutainer Tapa Roja (Gel)';
        let muestra = 'Suero sanguíneo';
        const codEx = (row.examen_codigo || '').toUpperCase();
        if (codEx === 'HEMOGRAMA') {
          tubo = 'Tubo Vacutainer Tapa Lila (EDTA K2)';
          muestra = 'Sangre total con EDTA';
        } else if (codEx === 'GLUCOSA') {
          tubo = 'Tubo Vacutainer Tapa Gris (Fluoruro)';
          muestra = 'Plasma fluorado';
        } else if (codEx === 'PAPANICOLAOU') {
          tubo = 'Lámina portaobjetos en alcohol 96°';
          muestra = 'Citología cervical';
        } else if (codEx === 'RX_RODILLA') {
          tubo = 'Placa Radiográfica Digital';
          muestra = 'Estudio de Imagenología';
        }

        // Extracción de valores bioquímicos si ya existen
        let colTotal: number | null = null;
        let trigliceridos: number | null = null;
        let colHdl: number | null = null;
        let colLdl: number | null = null;

        if (row.resultado_valor) {
          const ctMatch = row.resultado_valor.match(/(?:Colesterol\s*(?:total)?[:\s]*)(\d+)/i);
          const tgMatch = row.resultado_valor.match(/(?:Triglic[eé]ridos[:\s]*)(\d+)/i);
          const hdlMatch = row.resultado_valor.match(/(?:HDL[:\s]*)(\d+)/i);
          const ldlMatch = row.resultado_valor.match(/(?:LDL[:\s]*)(\d+)/i);
          if (ctMatch) colTotal = Number(ctMatch[1]);
          if (tgMatch) trigliceridos = Number(tgMatch[1]);
          if (hdlMatch) colHdl = Number(hdlMatch[1]);
          if (ldlMatch) colLdl = Number(ldlMatch[1]);
        }

        const fechaToma = row.creada_en
          ? new Date(row.creada_en).toLocaleDateString('es-PE', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '';

        return {
          ordenId: row.orden_id,
          ordenItemId: row.orden_item_id,
          codigoOrden: row.codigo_orden,
          pacienteId: row.paciente_id,
          pacienteNombre: row.paciente_nombre.trim(),
          pacienteDni: row.paciente_dni,
          pacienteEdad: row.paciente_edad ?? null,
          examenId: row.examen_id,
          examenCodigo: row.examen_codigo,
          examenNombre: row.examen_nombre,
          examenDetalle: row.examen_detalle,
          medicoNombre: row.medico_nombre,
          prioridad,
          tiempo: esValidado
            ? 'Validado'
            : `${esUrgente ? 'Urgente' : 'Rutina'} · ${tiempoTranscurrido(row.creada_en)}`,
          estado,
          hc: `HC-${row.paciente_dni.slice(-6)}`,
          tubo,
          muestra,
          fechaToma,
          bioquimico: row.bioquimico_nombre ?? null,
          valores: {
            colTotal,
            trigliceridos,
            colHdl,
            colLdl,
          },
          resultadoValor: row.resultado_valor || '',
          resultadoUnidad: row.resultado_unidad || '',
          resultadoRango: row.resultado_rango || '',
          observaciones: row.resultado_obs || '',
          rechazo: row.rechazo_motivo
            ? {
                motivo: row.rechazo_motivo,
                en: new Date(row.rechazo_en).toISOString(),
                por: row.rechazo_por ?? '',
              }
            : null,
        };
      });
    } catch (err: any) {
      console.error('Error al consultar cola de laboratorio desde BD:', err.message);
      return [];
    }
  }

  async guardarResultado(
    dto: PublicarResultadoDto,
    usuarioId: string,
  ): Promise<{ success: boolean; id: string; mensaje: string }> {
    let valorCadena = dto.resultadoValor?.trim();
    if (!valorCadena && dto.colTotal !== undefined) {
      valorCadena = `Colesterol Total: ${dto.colTotal} mg/dL; Triglicéridos: ${dto.trigliceridos} mg/dL; HDL: ${dto.colHdl} mg/dL; LDL: ${dto.colLdl} mg/dL`;
    }
    // Un resultado clínico nunca se completa con un texto por defecto.
    if (!valorCadena) {
      throw new BadRequestException('El resultado del examen es obligatorio.');
    }

    const rangoReferencia = dto.rangoReferencia || 'CT < 200; TG < 150; HDL > 50; LDL < 100';
    const unidad = dto.unidad || 'mg/dL';
    const archivoUrl = dto.archivoUrl?.trim() || null;

    // Insertar o actualizar resultado en laboratorio.resultado (UPSERT)
    const result = await this.dataSource.query(
      `INSERT INTO laboratorio.resultado (orden_item_id, valor, unidad, rango_referencia, archivo_url, observaciones, registrado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (orden_item_id)
       DO UPDATE SET
         valor = EXCLUDED.valor,
         unidad = EXCLUDED.unidad,
         rango_referencia = EXCLUDED.rango_referencia,
         archivo_url = EXCLUDED.archivo_url,
         observaciones = EXCLUDED.observaciones,
         registrado_en = now()
       RETURNING id`,
      [
        dto.ordenItemId,
        valorCadena,
        unidad,
        rangoReferencia,
        archivoUrl,
        dto.observaciones,
        usuarioId,
      ],
    );

    const resultadoId = result[0]?.id;

    // Registrar en auditoria.bitacora (HU11)
    try {
      await this.dataSource.query(
        `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
         VALUES ($1, 'ESCRITURA', 'laboratorio.resultado', $2, $3, $4::jsonb)`,
        [
          usuarioId,
          resultadoId,
          dto.pacienteId,
          JSON.stringify({
            accion: 'PUBLICAR_RESULTADO_LAB',
            ordenItemId: dto.ordenItemId,
            valor: valorCadena,
            valores: {
              colTotal: dto.colTotal,
              trigliceridos: dto.trigliceridos,
              colHdl: dto.colHdl,
              colLdl: dto.colLdl,
            },
          }),
        ],
      );
    } catch (err) {
      console.error('Error registrando auditoría laboratorio:', err);
    }

    return {
      success: true,
      id: resultadoId,
      mensaje: 'Resultado publicado con éxito en la historia clínica del paciente',
    };
  }

  /**
   * Rechaza la muestra de un ítem pendiente (hemólisis, lipemia, muestra
   * insuficiente…). No crea un resultado: el ítem sigue pendiente y queda
   * marcado para nueva toma. El rechazo se guarda en la bitácora de auditoría.
   */
  async rechazarMuestra(
    ordenItemId: string,
    motivoEntrada: string | undefined,
    usuarioId: string,
  ): Promise<{ ordenItemId: string; mensaje: string }> {
    if (!/^[0-9a-f-]{36}$/i.test(ordenItemId)) {
      throw new BadRequestException('El id del ítem de la orden no es válido.');
    }
    const motivo = (motivoEntrada ?? '').trim();
    if (motivo.length < 5 || motivo.length > 200) {
      throw new BadRequestException('Indique el motivo del rechazo (entre 5 y 200 caracteres).');
    }
    const [item] = await this.dataSource.query(
      `SELECT oi.id, o.paciente_id, r.id AS resultado_id
         FROM laboratorio.orden_item oi
         JOIN laboratorio.orden o ON o.id = oi.orden_id
         LEFT JOIN laboratorio.resultado r ON r.orden_item_id = oi.id
        WHERE oi.id = $1`,
      [ordenItemId],
    );
    if (!item) throw new NotFoundException('Ítem de orden no encontrado.');
    if (item.resultado_id) {
      throw new ConflictException('El examen ya tiene un resultado publicado: no se puede rechazar la muestra.');
    }
    await this.dataSource.query(
      `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
       VALUES ($1, 'ESCRITURA', 'laboratorio.orden_item', $2, $3, $4::jsonb)`,
      [usuarioId, ordenItemId, item.paciente_id, JSON.stringify({ accion: 'RECHAZAR_MUESTRA', motivo })],
    );
    return { ordenItemId, mensaje: 'Muestra rechazada: el examen queda pendiente de nueva toma.' };
  }

}
