import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AccionBitacora, RegistrarAuditoriaInput } from './auditoria.types.js';

type QueryExecutor = Pick<DataSource, 'query'>;

@Injectable()
export class AuditoriaService {
  constructor(private readonly dataSource: DataSource) {}

  async registrar(
    input: RegistrarAuditoriaInput,
    executor: QueryExecutor = this.dataSource,
  ): Promise<void> {
    await executor.query(
      `INSERT INTO auditoria.bitacora
         (usuario_id, accion, recurso, recurso_id, paciente_id, ip, detalle)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [
        input.usuarioId,
        input.accion,
        input.recurso,
        input.recursoId ?? null,
        input.pacienteId ?? null,
        input.ip?.trim() || null,
        JSON.stringify(input.detalle ?? {}),
      ],
    );
  }

  async listarPorPaciente(pacienteId: string): Promise<
    Array<{
      id: string;
      ocurrioEn: string;
      usuarioId: string | null;
      accion: string;
      recurso: string;
      recursoId: string | null;
      detalle: unknown;
    }>
  > {
    const rows = await this.dataSource.query(
      `SELECT id, ocurrio_en, usuario_id, accion, recurso, recurso_id, detalle
       FROM auditoria.bitacora
       WHERE paciente_id = $1
       ORDER BY ocurrio_en DESC
       LIMIT 200`,
      [pacienteId],
    );
    return rows.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      ocurrioEn:
        r.ocurrio_en instanceof Date
          ? r.ocurrio_en.toISOString()
          : String(r.ocurrio_en),
      usuarioId: (r.usuario_id as string | null) ?? null,
      accion: String(r.accion),
      recurso: String(r.recurso),
      recursoId: (r.recurso_id as string | null) ?? null,
      detalle: r.detalle,
    }));
  }

  async listarRecientes(
    accion: AccionBitacora | undefined,
    limite: number,
  ): Promise<
    Array<{
      id: string;
      ocurrioEn: string;
      usuario: string | null;
      rol: string | null;
      accion: string;
      recurso: string;
      paciente: string | null;
      ip: string | null;
      detalle: unknown;
    }>
  > {
    const rows = await this.dataSource.query(
      `SELECT b.id, b.ocurrio_en, u.username, r.nombre AS rol, b.accion, b.recurso,
              p.numero_documento AS paciente_documento, host(b.ip) AS ip, b.detalle
         FROM auditoria.bitacora b
         LEFT JOIN seguridad.usuario u  ON u.id = b.usuario_id
         LEFT JOIN seguridad.rol r      ON r.id = u.rol_id
         LEFT JOIN pacientes.paciente p ON p.id = b.paciente_id
        WHERE ($1::varchar IS NULL OR b.accion = $1)
        ORDER BY b.ocurrio_en DESC, b.id DESC
        LIMIT $2`,
      [accion ?? null, limite],
    );
    return rows.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      ocurrioEn:
        r.ocurrio_en instanceof Date
          ? r.ocurrio_en.toISOString()
          : String(r.ocurrio_en),
      usuario: (r.username as string | null) ?? null,
      rol: (r.rol as string | null) ?? null,
      accion: String(r.accion),
      recurso: String(r.recurso),
      paciente: (r.paciente_documento as string | null) ?? null,
      ip: (r.ip as string | null) ?? null,
      detalle: r.detalle,
    }));
  }
}
