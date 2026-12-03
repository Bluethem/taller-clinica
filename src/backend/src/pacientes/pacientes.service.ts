import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ActualizarPacienteDto } from './dto/actualizar-paciente.dto.js';
import { CrearPacienteDto } from './dto/crear-paciente.dto.js';
import {
  RegistrarAntecedenteDto,
  TIPOS_ANTECEDENTE,
} from './dto/registrar-antecedente.dto.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Campo del DTO de actualización -> columna de pacientes.paciente. */
const COLUMNAS_EDITABLES: Record<keyof ActualizarPacienteDto, string> = {
  tipoDocumento: 'tipo_documento',
  numeroDocumento: 'numero_documento',
  nombres: 'nombres',
  apellidoPaterno: 'apellido_paterno',
  apellidoMaterno: 'apellido_materno',
  fechaNacimiento: 'fecha_nacimiento',
  sexo: 'sexo',
  telefono: 'telefono',
  email: 'email',
  direccion: 'direccion',
  canalRecordatorio: 'canal_recordatorio',
};

export interface AntecedenteRegistrado {
  id: string;
  pacienteId: string;
  tipo: string;
  descripcion: string;
  registradoEn: string;
}

export interface PacienteDirectorio {
  id: string;
  nombres: string;
  apellidos: string;
  nombreCompleto: string;
  iniciales: string;
  edad: number;
  sexo: 'Femenino' | 'Masculino';
  tipoDocumento: string;
  numeroDocumento: string;
  numeroHc: string;
  seguro: string;
  seguroClase: string;
  ultimaAtencion: {
    especialidad: string;
    medico: string;
  };
  estado: string;
  estadoClase: string;
  telefono: string;
  email: string;
  direccion: string;
  alergias: string;
  diagnosticoReciente: string;
  medicoTratante: string;
}

export interface PacienteFicha {
  id: string;
  tipoDocumento: string;
  numeroDocumento: string;
  nombres: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  fechaNacimiento: string | null;
  sexo: string;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  canalRecordatorio: string | null;
  antecedentes: Array<{ id: string; tipo: string; descripcion: string }>;
  citasRecientes: Array<{
    id: string;
    inicio: string;
    fin: string;
    estado: string;
    motivo: string | null;
    medicoNombre?: string;
  }>;
}

@Injectable()
export class PacientesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditoria: AuditoriaService,
  ) {}

  async getDirectorio(q?: string, filtro?: string): Promise<PacienteDirectorio[]> {
    try {
      // DISTINCT ON elimina duplicados por nombre completo, conservando el registro más antiguo
      const rows = await this.dataSource.query(
        `SELECT DISTINCT ON (p.nombres, p.apellido_paterno, p.apellido_materno)
           p.id,
           p.tipo_documento,
           p.numero_documento,
           p.nombres,
           p.apellido_paterno,
           p.apellido_materno,
           p.fecha_nacimiento,
           p.sexo,
           p.telefono,
           p.email,
           p.direccion,
           COALESCE(c.nombre, 'Particular') AS seguro,
           pc.nro_poliza,
           (
             SELECT string_agg(a.descripcion, ', ')
             FROM pacientes.antecedente a
             WHERE a.paciente_id = p.id AND a.tipo = 'alergia'
           ) AS alergias,
           (
             SELECT dx.codigo || ' - ' || dx.descripcion
             FROM hce.entrada e
             JOIN hce.diagnostico d ON d.entrada_id = e.id
             JOIN hce.cie10 dx ON dx.codigo = d.cie10_codigo
             WHERE e.paciente_id = p.id
             ORDER BY e.fecha DESC
             LIMIT 1
           ) AS diagnostico_reciente,
           (
             SELECT u.nombres || ' ' || u.apellidos
             FROM hce.entrada e
             JOIN agenda.medico m ON m.id = e.medico_id
             JOIN seguridad.usuario u ON u.id = m.usuario_id
             WHERE e.paciente_id = p.id
             ORDER BY e.fecha DESC
             LIMIT 1
           ) AS medico_tratante,
           (
             SELECT esp.nombre
             FROM hce.entrada e
             JOIN agenda.medico m ON m.id = e.medico_id
             JOIN agenda.especialidad esp ON esp.id = m.especialidad_id
             WHERE e.paciente_id = p.id
             ORDER BY e.fecha DESC
             LIMIT 1
           ) AS especialidad_reciente,
           (
             SELECT ci.estado
             FROM agenda.cita ci
             WHERE ci.paciente_id = p.id
             ORDER BY ci.inicio DESC
             LIMIT 1
           ) AS estado_cita
         FROM pacientes.paciente p
         LEFT JOIN facturacion.paciente_convenio pc ON pc.paciente_id = p.id
         LEFT JOIN facturacion.convenio c ON c.id = pc.convenio_id
         ORDER BY p.nombres, p.apellido_paterno, p.apellido_materno, p.creado_en ASC`,
      );

      let lista: PacienteDirectorio[] = rows.map((bp: any) => {
        const nombres = bp.nombres;
        const apellidos = `${bp.apellido_paterno} ${bp.apellido_materno || ''}`.trim();
        const nombreCompleto = `${nombres} ${apellidos}`;
        const iniciales = `${nombres.charAt(0)}${bp.apellido_paterno.charAt(0)}`.toUpperCase();
        const birthYear = bp.fecha_nacimiento ? new Date(bp.fecha_nacimiento).getFullYear() : 1990;
        const edad = new Date().getFullYear() - birthYear;
        const seguroLimpio = (bp.seguro || 'Particular').replace(' (ficticia)', '');

        let seguroClase = 'bg-slate-100 text-slate-700 border-slate-200';
        if (/Andina|Rímac/i.test(seguroLimpio)) {
          seguroClase = 'bg-red-50 text-red-700 border-red-200';
        } else if (/Vida Plena|Pacífico/i.test(seguroLimpio)) {
          seguroClase = 'bg-blue-50 text-blue-700 border-blue-200';
        } else if (/Costa Azul|Sanitas/i.test(seguroLimpio)) {
          seguroClase = 'bg-sky-50 text-sky-700 border-sky-200';
        } else if (/SOAT/i.test(seguroLimpio)) {
          seguroClase = 'bg-purple-50 text-purple-700 border-purple-200';
        }

        let estadoTexto = 'Activo';
        let estadoClase = 'bg-emerald-100 text-emerald-800';
        if (bp.estado_cita === 'programada') {
          estadoTexto = 'Cita Agendada';
          estadoClase = 'bg-blue-100 text-blue-800';
        } else if (bp.estado_cita === 'atendida') {
          estadoTexto = 'Atendido';
          estadoClase = 'bg-slate-100 text-slate-700';
        } else if (bp.estado_cita === 'confirmada') {
          estadoTexto = 'Confirmada';
          estadoClase = 'bg-indigo-100 text-indigo-800';
        } else if (bp.estado_cita === 'cancelada') {
          estadoTexto = 'Cita Cancelada';
          estadoClase = 'bg-rose-100 text-rose-800';
        } else if (bp.estado_cita === 'inasistencia') {
          estadoTexto = 'Inasistencia';
          estadoClase = 'bg-amber-100 text-amber-800';
        }

        const ultEsp = bp.especialidad_reciente || 'Medicina General';
        const ultMed = bp.medico_tratante ? `Dr(a). ${bp.medico_tratante}` : 'Consultorios externos';

        return {
          id: bp.id,
          nombres,
          apellidos,
          nombreCompleto,
          iniciales,
          edad,
          sexo: bp.sexo === 'M' || bp.sexo === 'Masculino' ? 'Masculino' : 'Femenino',
          tipoDocumento: bp.tipo_documento || 'DNI',
          numeroDocumento: bp.numero_documento,
          numeroHc: `HC-${bp.numero_documento.slice(-6)}`,
          seguro: seguroLimpio,
          seguroClase,
          ultimaAtencion: {
            especialidad: ultEsp,
            medico: ultMed,
          },
          estado: estadoTexto,
          estadoClase,
          telefono: bp.telefono || '+51 900 000 000',
          email: bp.email || `${bp.numero_documento}@clinica.pe`,
          direccion: bp.direccion || 'Sede San Borja',
          alergias: bp.alergias || 'Ninguna registrada',
          diagnosticoReciente: bp.diagnostico_reciente || 'Control médico preventivo',
          medicoTratante: ultMed,
        };
      });

      // Filtro por texto si existe
      if (q && q.trim()) {
        const term = q.trim().toLowerCase();
        lista = lista.filter(
          (p) =>
            p.nombreCompleto.toLowerCase().includes(term) ||
            p.numeroDocumento.includes(term) ||
            p.numeroHc.toLowerCase().includes(term),
        );
      }

      // Filtro rápido si existe
      if (filtro && filtro !== 'todos') {
        if (filtro === 'citas') {
          lista = lista.filter((p) => p.estado.toLowerCase().includes('cita') || p.estado.toLowerCase().includes('agendada'));
        } else if (filtro === 'triaje') {
          lista = lista.filter((p) => p.estado.toLowerCase().includes('triaje') || p.estado.toLowerCase().includes('espera'));
        } else if (filtro === 'atendidos') {
          lista = lista.filter((p) => p.estado.toLowerCase().includes('atendido'));
        }
      }

      return lista;
    } catch (err: any) {
      console.error('Error al obtener directorio de pacientes desde BD:', err.message);
      return [];
    }
  }

  async crearPaciente(dto: CrearPacienteDto): Promise<{ success: boolean; id: string; mensaje: string }> {
    if (!dto.numeroDocumento || !dto.nombres || !dto.apellidoPaterno) {
      throw new BadRequestException('Documento, nombres y apellido paterno son requeridos');
    }

    if (
      (dto.tipoDocumento || 'DNI') === 'DNI' &&
      !/^\d{8}$/.test(dto.numeroDocumento)
    ) {
      throw new BadRequestException('El DNI debe tener exactamente 8 dígitos');
    }

    const creadorId = dto.creadoPor || '10000000-0000-7000-8000-000000000001';
    const emailDefault = dto.email || `${dto.nombres.toLowerCase().replace(/\s+/g, '')}@ejemplo.pe`;
    const canal = dto.canalRecordatorio || 'email';

    const insertResult = await this.dataSource.query(
      `INSERT INTO pacientes.paciente
         (tipo_documento, numero_documento, nombres, apellido_paterno, apellido_materno,
          fecha_nacimiento, sexo, telefono, email, direccion, canal_recordatorio, creado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        dto.tipoDocumento || 'DNI',
        dto.numeroDocumento,
        dto.nombres,
        dto.apellidoPaterno,
        dto.apellidoMaterno || '',
        dto.fechaNacimiento || '1995-01-01',
        dto.sexo || 'F',
        dto.telefono || null,
        emailDefault,
        dto.direccion || null,
        canal,
        creadorId,
      ],
    );

    const pacienteId = insertResult[0]?.id;

    // Si tiene alergias, insertar antecedente
    if (dto.alergias) {
      try {
        await this.dataSource.query(
          `INSERT INTO pacientes.antecedente (paciente_id, tipo, descripcion, registrado_por)
           VALUES ($1, 'alergia', $2, $3)`,
          [pacienteId, dto.alergias, creadorId],
        );
      } catch (err) {
        console.warn('Error registrando antecedente:', err);
      }
    }

    // Registrar en auditoria.bitacora
    try {
      await this.dataSource.query(
        `INSERT INTO auditoria.bitacora (usuario_id, accion, recurso, recurso_id, paciente_id, detalle)
         VALUES ($1, 'ESCRITURA', 'pacientes.paciente', $2, $2, $3::jsonb)`,
        [
          creadorId,
          pacienteId,
          JSON.stringify({
            accion: 'REGISTRAR_PACIENTE',
            documento: dto.numeroDocumento,
            nombreCompleto: `${dto.nombres} ${dto.apellidoPaterno}`,
          }),
        ],
      );
    } catch (err) {
      console.error('Error auditoria bitacora paciente:', err);
    }

    return {
      success: true,
      id: pacienteId,
      mensaje: `Paciente ${dto.nombres} ${dto.apellidoPaterno} registrado con éxito con HC generada.`,
    };
  }

  /**
   * HU06 · PUT /pacientes/:id — actualiza solo los campos enviados.
   * Un numeroDocumento sin tipoDocumento se valida como DNI (igual que el alta).
   */
  async actualizarPaciente(
    id: string,
    dto: ActualizarPacienteDto,
    usuarioId: string,
  ): Promise<{ success: boolean; id: string; mensaje: string }> {
    if (!UUID_PATTERN.test(id)) {
      throw new BadRequestException('El id del paciente debe ser un UUID válido');
    }

    const campos = (Object.keys(COLUMNAS_EDITABLES) as Array<keyof ActualizarPacienteDto>)
      .filter((campo) => dto?.[campo] !== undefined);
    if (campos.length === 0) {
      throw new BadRequestException('No se envió ningún dato del paciente para actualizar');
    }

    if (
      dto.numeroDocumento !== undefined &&
      (dto.tipoDocumento ?? 'DNI') === 'DNI' &&
      !/^\d{8}$/.test(String(dto.numeroDocumento))
    ) {
      throw new BadRequestException('El DNI debe tener exactamente 8 dígitos');
    }
    for (const campo of ['numeroDocumento', 'nombres', 'apellidoPaterno', 'apellidoMaterno'] as const) {
      if (dto[campo] !== undefined && !String(dto[campo]).trim()) {
        throw new BadRequestException(`El campo ${campo} no puede quedar vacío`);
      }
    }

    const valores = campos.map((campo) => {
      const valor = dto[campo];
      return typeof valor === 'string' ? valor.trim() || null : valor;
    });
    const asignaciones = campos.map((campo, i) => `${COLUMNAS_EDITABLES[campo]} = $${i + 1}`);

    try {
      return await this.dataSource.transaction(async (manager) => {
        // Con PostgreSQL, TypeORM devuelve un UPDATE ... RETURNING como
        // [filas, cantidad]; el CTE hace que la consulta sea un SELECT y
        // devuelva solo las filas actualizadas (vacío si el id no existe).
        const filas: Array<{ id: string }> = await manager.query(
          `WITH actualizado AS (
             UPDATE pacientes.paciente
             SET ${asignaciones.join(', ')}
             WHERE id = $${campos.length + 1}
             RETURNING id
           )
           SELECT id FROM actualizado`,
          [...valores, id],
        );
        if (filas.length === 0) {
          throw new NotFoundException('Paciente no encontrado');
        }

        await this.auditoria.registrar(
          {
            usuarioId,
            accion: 'ESCRITURA',
            recurso: 'pacientes.paciente',
            recursoId: id,
            pacienteId: id,
            detalle: { accion: 'ACTUALIZAR_PACIENTE', campos },
          },
          manager,
        );

        return { success: true, id, mensaje: 'Datos del paciente actualizados.' };
      });
    } catch (err) {
      throw this.traducirErrorBd(err);
    }
  }

  /** HU06 · POST /pacientes/:id/antecedentes */
  async registrarAntecedente(
    pacienteId: string,
    dto: RegistrarAntecedenteDto,
    usuarioId: string,
  ): Promise<AntecedenteRegistrado> {
    if (!UUID_PATTERN.test(pacienteId)) {
      throw new BadRequestException('El id del paciente debe ser un UUID válido');
    }
    if (!TIPOS_ANTECEDENTE.includes(dto?.tipo)) {
      throw new BadRequestException(
        `El tipo de antecedente debe ser uno de: ${TIPOS_ANTECEDENTE.join(', ')}`,
      );
    }
    const descripcion = String(dto.descripcion ?? '').trim();
    if (!descripcion || descripcion.length > 300) {
      throw new BadRequestException('La descripción es obligatoria y admite hasta 300 caracteres');
    }

    return this.dataSource.transaction(async (manager) => {
      const pacientes: Array<{ id: string }> = await manager.query(
        `SELECT id FROM pacientes.paciente WHERE id = $1`,
        [pacienteId],
      );
      if (pacientes.length === 0) {
        throw new NotFoundException('Paciente no encontrado');
      }

      const [fila]: Array<{ id: string; tipo: string; descripcion: string; registrado_en: Date | string }> =
        await manager.query(
          `INSERT INTO pacientes.antecedente (paciente_id, tipo, descripcion, registrado_por)
           VALUES ($1, $2, $3, $4)
           RETURNING id, tipo, descripcion, registrado_en`,
          [pacienteId, dto.tipo, descripcion, usuarioId],
        );

      await this.auditoria.registrar(
        {
          usuarioId,
          accion: 'ESCRITURA',
          recurso: 'pacientes.antecedente',
          recursoId: fila.id,
          pacienteId,
          detalle: { accion: 'REGISTRAR_ANTECEDENTE', tipo: dto.tipo },
        },
        manager,
      );

      return {
        id: fila.id,
        pacienteId,
        tipo: fila.tipo,
        descripcion: fila.descripcion,
        registradoEn:
          fila.registrado_en instanceof Date
            ? fila.registrado_en.toISOString()
            : String(fila.registrado_en),
      };
    });
  }

  /** Traduce errores de restricciones de PostgreSQL a respuestas HTTP. */
  private traducirErrorBd(err: unknown): unknown {
    const code = (err as { code?: string })?.code;
    if (code === '23505') {
      return new ConflictException('Ya existe un paciente con ese documento');
    }
    if (code === '23514' || code === '22007' || code === '22008' || code === '22P02') {
      return new BadRequestException(
        'Los datos no cumplen las reglas del paciente (documento, sexo, fecha o canal de recordatorio con su contacto)',
      );
    }
    return err;
  }

  async getFicha(id: string): Promise<PacienteFicha> {
    const pacientes = await this.dataSource.query(
      `SELECT id, tipo_documento, numero_documento, nombres, apellido_paterno,
              apellido_materno, fecha_nacimiento, sexo, telefono, email,
              direccion, canal_recordatorio
       FROM pacientes.paciente WHERE id = $1 LIMIT 1`,
      [id],
    );
    const p = pacientes[0];
    if (!p) {
      throw new NotFoundException(`Paciente ${id} no encontrado`);
    }

    const antecedentes = await this.dataSource.query(
      `SELECT id, tipo, descripcion FROM pacientes.antecedente
       WHERE paciente_id = $1 ORDER BY registrado_en DESC`,
      [id],
    );

    const citas = await this.dataSource.query(
      `SELECT c.id, c.inicio, c.fin, c.estado, c.motivo,
              (u.nombres || ' ' || u.apellidos) AS medico_nombre
       FROM agenda.cita c
       LEFT JOIN agenda.medico m ON m.id = c.medico_id
       LEFT JOIN seguridad.usuario u ON u.id = m.usuario_id
       WHERE c.paciente_id = $1
       ORDER BY c.inicio DESC
       LIMIT 5`,
      [id],
    );

    return {
      id: p.id,
      tipoDocumento: p.tipo_documento,
      numeroDocumento: p.numero_documento,
      nombres: p.nombres,
      apellidoPaterno: p.apellido_paterno,
      apellidoMaterno: p.apellido_materno,
      fechaNacimiento: p.fecha_nacimiento
        ? new Date(p.fecha_nacimiento).toISOString().slice(0, 10)
        : null,
      sexo: p.sexo,
      telefono: p.telefono,
      email: p.email,
      direccion: p.direccion,
      canalRecordatorio: p.canal_recordatorio,
      antecedentes: antecedentes.map((a: { id: string; tipo: string; descripcion: string }) => ({
        id: a.id,
        tipo: a.tipo,
        descripcion: a.descripcion,
      })),
      citasRecientes: citas.map(
        (c: {
          id: string;
          inicio: string | Date;
          fin: string | Date;
          estado: string;
          motivo: string | null;
          medico_nombre: string | null;
        }) => ({
          id: c.id,
          inicio: new Date(c.inicio).toISOString(),
          fin: new Date(c.fin).toISOString(),
          estado: c.estado,
          motivo: c.motivo,
          medicoNombre: c.medico_nombre ?? undefined,
        }),
      ),
    };
  }
}
