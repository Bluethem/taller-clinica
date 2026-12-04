import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CrearCitaDto } from './dto/crear-cita.dto.js';

export { CrearCitaDto };

export interface Especialidad {
  id: number;
  nombre: string;
}

export interface Medico {
  id: string;
  nombres: string;
  apellidos: string;
  especialidad: string;
  especialidadId: number;
  cmp: string;
  rne?: string;
  consultorio?: string;
  subespecialidad?: string;
  avatarUrl?: string;
}

const MEDICOS_META: Record<string, { rne: string; consultorio: string; subespecialidad: string; avatarUrl?: string }> = {
  CMP90004: {
    rne: 'RNE 23981',
    consultorio: 'Consultorio C-201 (Pabellón C, 2.° Piso)',
    subespecialidad: 'Cardiología Clínica',
    avatarUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC9sHmOxrLsfAvyLb8Z5xju-80UH0pOHyUsB54rWdcTircUlveBH86a9XUl9bB6zxr0t9qJKQX8XyfuuLXYaBLM867tB9vyUU20MwU1L3B7Pm_bXtXPsGkS24fMVxDaviSubMkQTSIxYjL6OBrmizb8HYbQzGBUpoELD4Z3ZRAypAYU6IvdKFW-SdUD-QzMe3yRMMwwDPYi8aRO7pkeJ9OhRhlicluvPBrkzylVTwned8bYKzQGBqvX',
  },
  CMP51042: {
    rne: 'RNE 28114',
    consultorio: 'Consultorio C-204 (Pabellón C, 2.° Piso)',
    subespecialidad: 'Cardiología No Invasiva',
    avatarUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAW3McX_1FrH95XFOBKjnK3a2oAGO9dn3ju1aM4B4i72nAjn0RKiy1rOuvw2mq0oyVCowyOs1msWX8qNbURcPuv8SJZtVCcFR6NMzXOmFjdQWOlNu7rzaqsjhb-FbFNPaPst57pXw8lfnMzog4jpbXAmxg-AKgPwK4qw5xyCyPTPRZvHjS_VY16dIXYp3ZGPCAwDJPoliHNfn0AMGpKGJPPY7_6PsEaXqgRfgZFk8PF4Paq-r9pKI-_',
  },
  CMP48312: {
    rne: 'RNE 31205',
    consultorio: 'Consultorio C-202 (Pabellón C, 2.° Piso)',
    subespecialidad: 'Electrofisiología y Arritmias',
    avatarUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAcQd5NfU0eD7LqiiQz8upCu_HRFKgbdVcj1jVfziNVQ1V2MVd4KxTPuntLzY42T87dtfaTI3FbDQ3-TYFcXB313aFF_KFL8WU0Fmg9E2azsAImYlloD3ja2uLD5EFet-6uagP5_G6KjpvbXFfE2e3hB8tHL-eAp5g1fpqcBSbovify-kykJwNWJBjGSRdvsjJUP6pezflMsHecKtS-9T20q01WKwv5egvy45MhXTWiDjNSIyv8q8Be',
  },
  CMP90001: {
    rne: 'RNE 19842',
    consultorio: 'Consultorio C-101 (Pabellón A, 1.er Piso)',
    subespecialidad: 'Medicina Familiar e Integral',
  },
  CMP52100: {
    rne: 'RNE 22104',
    consultorio: 'Consultorio C-102 (Pabellón A, 1.er Piso)',
    subespecialidad: 'Medicina Preventiva y Ocupacional',
  },
  CMP90002: {
    rne: 'RNE 21008',
    consultorio: 'Consultorio C-205 (Pabellón C, 2.° Piso)',
    subespecialidad: 'Ginecología y Obstetricia General',
  },
  CMP47650: {
    rne: 'RNE 27610',
    consultorio: 'Consultorio C-206 (Pabellón C, 2.° Piso)',
    subespecialidad: 'Ginecología Oncológica y Menopausia',
  },
  CMP90003: {
    rne: 'RNE 25410',
    consultorio: 'Consultorio C-103 (Pabellón B, 1.er Piso)',
    subespecialidad: 'Pediatría General y Neonatología',
  },
  CMP49880: {
    rne: 'RNE 28930',
    consultorio: 'Consultorio C-104 (Pabellón B, 1.er Piso)',
    subespecialidad: 'Crecimiento y Desarrollo Infantil',
  },
  CMP90005: {
    rne: 'RNE 29401',
    consultorio: 'Consultorio C-105 (Pabellón A, 1.er Piso)',
    subespecialidad: 'Traumatología y Cirugía Articular',
  },
  CMP43290: {
    rne: 'RNE 26315',
    consultorio: 'Consultorio C-106 (Pabellón A, 1.er Piso)',
    subespecialidad: 'Ortopedia y Traumatología Deportiva',
  },
};

export interface Paciente {
  id: string;
  tipo_documento: string;
  numero_documento: string;
  nombres: string;
  apellido_paterno: string;
  apellido_materno: string;
  fecha_nacimiento: string | null;
}

export interface SlotDisponible {
  fecha: string;        // fecha en Lima, YYYY-MM-DD
  hora: string;         // HH:MM (Lima)
  inicio: string;       // ISO datetime
  fin: string;          // ISO datetime
  disponible: boolean;  // true solo si está libre y aún no pasó
  estado: 'libre' | 'ocupado' | 'pasado';
}

/** Horario estándar de consulta (Lima): franjas de 30 min, sin la hora de almuerzo. */
const HORAS_CONSULTA = [
  '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
  '11:00', '11:30', '14:00', '14:30', '15:00', '15:30',
  '16:00', '16:30', '17:00', '17:30',
];
const MINUTOS_FRANJA = 30;
/** Perú no usa horario de verano: Lima es siempre UTC-5. */
const OFFSET_LIMA = '-05:00';
const MS_DIA = 24 * 60 * 60 * 1000;
/** Tope de búsqueda de "próximos horarios libres". */
const DIAS_BUSQUEDA_PROXIMOS = 28;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fecha YYYY-MM-DD en Lima de un instante, sin depender de la zona del servidor. */
export function fechaLima(instante: Date): string {
  return new Date(instante.getTime() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function fechaValida(valor: string | undefined, campo: string): Date {
  const d = new Date(valor ?? '');
  if (!valor || Number.isNaN(d.getTime())) {
    throw new BadRequestException(`${campo} debe ser una fecha ISO válida.`);
  }
  return d;
}


@Injectable()
export class AgendaService {
  constructor(private readonly dataSource: DataSource) {}

  async getEspecialidades(): Promise<Especialidad[]> {
    const rows = await this.dataSource.query(
      `SELECT id, nombre FROM agenda.especialidad ORDER BY nombre`,
    );
    return rows;
  }

  async getMedicosByEspecialidad(especialidadId: number): Promise<Medico[]> {
    const rows = await this.dataSource.query(
      `SELECT m.id, u.nombres, u.apellidos, e.nombre as especialidad, e.id as "especialidadId", m.cmp
       FROM agenda.medico m
       JOIN seguridad.usuario u ON u.id = m.usuario_id
       JOIN agenda.especialidad e ON e.id = m.especialidad_id
       WHERE m.especialidad_id = $1 AND m.activo = true
       ORDER BY u.apellidos`,
      [especialidadId],
    );
    return rows.map((r: any) => {
      const meta = MEDICOS_META[r.cmp] || {
        rne: 'RNE General',
        consultorio: 'Consultorio C-101 (Sede San Borja)',
        subespecialidad: r.especialidad,
      };
      return {
        ...r,
        ...meta,
      };
    });
  }

  async buscarPaciente(query: string): Promise<Paciente[]> {
    const q = `%${query.toLowerCase()}%`;
    const rows = await this.dataSource.query(
      `SELECT id, tipo_documento, numero_documento, nombres,
              apellido_paterno, apellido_materno, fecha_nacimiento
       FROM pacientes.paciente
       WHERE LOWER(numero_documento) LIKE $1
          OR LOWER(apellido_paterno) LIKE $1
          OR LOWER(apellido_materno) LIKE $1
          OR LOWER(nombres) LIKE $1
       ORDER BY apellido_paterno
       LIMIT 10`,
      [q],
    );
    return rows;
  }

  /**
   * Franjas de un médico entre `desde` y `hasta`. Una franja es `ocupado` si se
   * SOLAPA con una cita no cancelada (no solo si empieza a la misma hora) y
   * `pasado` si ya empezó: ninguna de las dos se puede reservar.
   */
  async getSlotsDisponibles(
    medicoId: string,
    desde: string,
    hasta: string,
    ahora: Date = new Date(),
  ): Promise<SlotDisponible[]> {
    if (!UUID.test(medicoId ?? '')) {
      throw new BadRequestException('medicoId no es válido.');
    }
    const ini = fechaValida(desde, 'desde');
    const fin = fechaValida(hasta, 'hasta');
    if (fin <= ini) {
      throw new BadRequestException('hasta debe ser posterior a desde.');
    }
    if (fin.getTime() - ini.getTime() > 62 * MS_DIA) {
      throw new BadRequestException('El rango no puede superar 62 días.');
    }

    // Citas que se cruzan con el rango (también las que empezaron antes de `desde`).
    const citas: Array<{ inicio: string | Date; fin: string | Date }> = await this.dataSource.query(
      `SELECT inicio, fin FROM agenda.cita
       WHERE medico_id = $1
         AND inicio < $3::timestamptz
         AND fin > $2::timestamptz
         AND estado <> 'cancelada'`,
      [medicoId, ini.toISOString(), fin.toISOString()],
    );
    const ocupadas = citas.map((c) => ({
      ini: new Date(c.inicio).getTime(),
      fin: new Date(c.fin).getTime(),
    }));

    // Consultorios ocupados por CUALQUIER médico: si a una hora no queda ninguno
    // libre, la franja tampoco se puede reservar.
    const [{ total }]: Array<{ total: number }> = await this.dataSource.query(
      `SELECT count(*)::int AS total FROM agenda.consultorio`,
    );
    const usoConsultorios: Array<{ consultorio_id: number; inicio: string | Date; fin: string | Date }> =
      await this.dataSource.query(
        `SELECT consultorio_id, inicio, fin FROM agenda.cita
         WHERE inicio < $2::timestamptz AND fin > $1::timestamptz AND estado <> 'cancelada'`,
        [ini.toISOString(), fin.toISOString()],
      );
    const sinConsultorio = (a: number, b: number) =>
      total > 0 &&
      new Set(
        usoConsultorios
          .filter((c) => new Date(c.inicio).getTime() < b && new Date(c.fin).getTime() > a)
          .map((c) => c.consultorio_id),
      ).size >= total;

    const slots: SlotDisponible[] = [];
    // Recorre los días según el calendario de Lima (lunes a viernes).
    for (let dia = fechaLima(ini); ; ) {
      const medianoche = new Date(`${dia}T00:00:00${OFFSET_LIMA}`);
      if (medianoche >= fin) break;
      const diaSemana = new Date(`${dia}T12:00:00Z`).getUTCDay(); // 0=dom, 6=sáb
      if (diaSemana !== 0 && diaSemana !== 6) {
        for (const hora of HORAS_CONSULTA) {
          const slotIni = new Date(`${dia}T${hora}:00${OFFSET_LIMA}`);
          const slotFin = new Date(slotIni.getTime() + MINUTOS_FRANJA * 60 * 1000);
          if (slotIni < ini || slotIni >= fin) continue;
          const ocupado =
            ocupadas.some((c) => c.ini < slotFin.getTime() && c.fin > slotIni.getTime()) ||
            sinConsultorio(slotIni.getTime(), slotFin.getTime());
          const pasado = slotIni.getTime() <= ahora.getTime();
          const estado = ocupado ? 'ocupado' : pasado ? 'pasado' : 'libre';
          slots.push({
            fecha: dia,
            hora,
            inicio: slotIni.toISOString(),
            fin: slotFin.toISOString(),
            disponible: estado === 'libre',
            estado,
          });
        }
      }
      dia = fechaLima(new Date(medianoche.getTime() + MS_DIA + 12 * 60 * 60 * 1000));
    }
    return slots;
  }

  /** Próximas `n` franjas libres desde ahora (hasta 4 semanas adelante), sin importar la semana mostrada. */
  async getProximosLibres(
    medicoId: string,
    n = 5,
    ahora: Date = new Date(),
  ): Promise<SlotDisponible[]> {
    const cantidad = Math.min(Math.max(Math.trunc(Number(n)) || 5, 1), 20);
    const hasta = new Date(ahora.getTime() + DIAS_BUSQUEDA_PROXIMOS * MS_DIA);
    const slots = await this.getSlotsDisponibles(medicoId, ahora.toISOString(), hasta.toISOString(), ahora);
    return slots.filter((s) => s.disponible).slice(0, cantidad);
  }

  async getMisCitas(usuarioId: string, diaIso?: string): Promise<
    Array<{
      id: string;
      inicio: string;
      fin: string;
      estado: string;
      motivo: string | null;
      pacienteId: string;
      pacienteNombres: string;
      pacienteApellidos: string;
      numeroDocumento: string;
    }>
  > {
    // Si piden un día concreto, filtra ese día (Lima). Si no, próximas programadas
    // del médico (incluye la semana demo de admisión, no solo "hoy" del servidor).
    const rows = diaIso
      ? await this.dataSource.query(
          `SELECT c.id,
                  c.inicio,
                  c.fin,
                  c.estado,
                  c.motivo,
                  p.id AS "pacienteId",
                  p.nombres AS "pacienteNombres",
                  trim(concat(p.apellido_paterno, ' ', coalesce(p.apellido_materno, ''))) AS "pacienteApellidos",
                  p.numero_documento AS "numeroDocumento"
           FROM agenda.cita c
           JOIN agenda.medico m ON m.id = c.medico_id
           JOIN pacientes.paciente p ON p.id = c.paciente_id
           WHERE m.usuario_id = $1
             AND c.estado <> 'cancelada'
             AND (c.inicio AT TIME ZONE 'America/Lima')::date = $2::date
           ORDER BY c.inicio ASC`,
          [usuarioId, diaIso],
        )
      : await this.dataSource.query(
          `SELECT c.id,
                  c.inicio,
                  c.fin,
                  c.estado,
                  c.motivo,
                  p.id AS "pacienteId",
                  p.nombres AS "pacienteNombres",
                  trim(concat(p.apellido_paterno, ' ', coalesce(p.apellido_materno, ''))) AS "pacienteApellidos",
                  p.numero_documento AS "numeroDocumento"
           FROM agenda.cita c
           JOIN agenda.medico m ON m.id = c.medico_id
           JOIN pacientes.paciente p ON p.id = c.paciente_id
           WHERE m.usuario_id = $1
             AND c.estado <> 'cancelada'
           ORDER BY c.inicio ASC
           LIMIT 40`,
          [usuarioId],
        );
    return rows.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      inicio: new Date(r.inicio as string).toISOString(),
      fin: new Date(r.fin as string).toISOString(),
      estado: String(r.estado),
      motivo: (r.motivo as string | null) ?? null,
      pacienteId: String(r.pacienteId),
      pacienteNombres: String(r.pacienteNombres),
      pacienteApellidos: String(r.pacienteApellidos),
      numeroDocumento: String(r.numeroDocumento),
    }));
  }

  async crearCita(
    dto: CrearCitaDto,
    usuarioId: string,
    ahora: Date = new Date(),
  ): Promise<{ id: string; folio: string; consultorio: string | null }> {
    const inicio = fechaValida(dto?.inicio, 'inicio');
    if (inicio.getTime() <= ahora.getTime()) {
      throw new BadRequestException('No se puede agendar una cita en un horario que ya pasó.');
    }
    const fin = new Date(inicio.getTime() + MINUTOS_FRANJA * 60 * 1000);

    // Antes se usaba SIEMPRE el primer consultorio (C-101): como la BD impide dos
    // citas a la vez en un consultorio, dos médicos distintos no podían atender a
    // la misma hora (409 aunque la grilla del médico mostrara el horario libre).
    // Ahora se toma un consultorio libre en ese horario, de preferencia el último
    // que usó el médico. Las restricciones EXCLUDE siguen protegiendo la concurrencia.
    let result: { id: string; consultorio_id: number }[];
    try {
      result = await this.dataSource.query(
        `WITH libre AS (
           SELECT k.id
             FROM agenda.consultorio k
            WHERE NOT EXISTS (
                    SELECT 1 FROM agenda.cita c
                     WHERE c.consultorio_id = k.id
                       AND c.estado <> 'cancelada'
                       AND tstzrange(c.inicio, c.fin, '[)') && tstzrange($4::timestamptz, $5::timestamptz, '[)'))
            ORDER BY (k.id = (SELECT c2.consultorio_id FROM agenda.cita c2
                               WHERE c2.medico_id = $2 ORDER BY c2.inicio DESC LIMIT 1)) DESC NULLS LAST,
                     k.id
            LIMIT 1
         )
         INSERT INTO agenda.cita (paciente_id, medico_id, consultorio_id, inicio, fin, motivo, estado, creado_por)
         SELECT $1, $2, libre.id, $4, $5, $6, 'programada', $3
           FROM libre
         RETURNING id, consultorio_id`,
        [
          dto.pacienteId,
          dto.medicoId,
          usuarioId,
          inicio.toISOString(),
          fin.toISOString(),
          dto.motivo,
        ],
      );
    } catch (e) {
      if ((e as { code?: string }).code === '23P01') {
        throw new ConflictException('Horario no disponible');
      }
      throw e;
    }
    if (result.length === 0) {
      throw new ConflictException('Horario no disponible: no hay consultorios libres a esa hora.');
    }

    const citaId: string = result[0].id;
    const [k]: Array<{ codigo: string }> = await this.dataSource.query(
      `SELECT codigo FROM agenda.consultorio WHERE id = $1`,
      [result[0].consultorio_id],
    );
    const consultorio = k?.codigo ?? null;
    // Folio legible tipo CIT-YYYY-XXXX
    const folio = `CIT-${new Date().getFullYear()}-${Math.floor(Math.random() * 9000) + 1000}`;

    // Registrar en auditoría
    try {
      await this.dataSource.query(
        `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
         VALUES ($1, 'ESCRITURA', 'agenda.cita', $2, $3, $4::jsonb)`,
        [
          usuarioId,
          citaId,
          dto.pacienteId,
          JSON.stringify({ accion: 'CREAR_CITA', folio, inicio: dto.inicio }),
        ],
      );
    } catch (err) {
      console.error('Auditoría cita:', err);
    }

    return { id: citaId, folio, consultorio };
  }
}

