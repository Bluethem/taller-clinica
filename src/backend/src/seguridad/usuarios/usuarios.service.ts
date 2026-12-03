import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { DataSource } from 'typeorm';
import { AuditoriaService } from '../../auditoria/auditoria.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME = /^[a-z][a-z0-9._]{2,39}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface UsuarioAdmin {
  id: string;
  username: string;
  nombres: string;
  apellidos: string;
  email: string;
  rol: string;
  activo: boolean;
  creadoEn: string;
}

export interface CrearUsuarioDto {
  username: string;
  nombres: string;
  apellidos: string;
  email: string;
  rol: string;
  password: string;
}

export interface ActualizarUsuarioDto {
  rol?: string;
  activo?: boolean;
  password?: string;
}

function texto(valor: unknown, campo: string, max: number): string {
  if (typeof valor !== 'string' || !valor.trim()) {
    throw new BadRequestException(`${campo} es obligatorio.`);
  }
  const limpio = valor.trim();
  if (limpio.length > max) {
    throw new BadRequestException(`${campo} admite como máximo ${max} caracteres.`);
  }
  return limpio;
}

function validarPassword(valor: unknown): string {
  if (typeof valor !== 'string' || valor.length < 8 || valor.length > 128) {
    throw new BadRequestException('La contraseña debe tener entre 8 y 128 caracteres.');
  }
  return valor;
}

function mapear(r: Record<string, unknown>): UsuarioAdmin {
  return {
    id: String(r.id),
    username: String(r.username),
    nombres: String(r.nombres),
    apellidos: String(r.apellidos),
    email: String(r.email),
    rol: String(r.rol),
    activo: Boolean(r.activo),
    creadoEn: r.creado_en instanceof Date ? r.creado_en.toISOString() : String(r.creado_en),
  };
}

const SELECT_USUARIO = `
  SELECT u.id, u.username, u.nombres, u.apellidos, u.email, r.nombre AS rol, u.activo, u.creado_en
    FROM seguridad.usuario u
    JOIN seguridad.rol r ON r.id = u.rol_id`;

/**
 * Gestión de usuarios y roles (rol administrador: "Gestiona usuarios,
 * roles y configuración"). Cada escritura queda en la bitácora dentro
 * de la misma transacción (HU11).
 */
@Injectable()
export class UsuariosService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listarRoles(): Promise<Array<{ nombre: string; descripcion: string | null }>> {
    const rows = await this.dataSource.query(
      `SELECT nombre, descripcion FROM seguridad.rol ORDER BY id`,
    );
    return rows.map((r: Record<string, unknown>) => ({
      nombre: String(r.nombre),
      descripcion: (r.descripcion as string | null) ?? null,
    }));
  }

  async listar(): Promise<UsuarioAdmin[]> {
    const rows = await this.dataSource.query(
      `${SELECT_USUARIO} ORDER BY u.activo DESC, r.id, u.apellidos, u.nombres`,
    );
    return rows.map(mapear);
  }

  async crear(dto: CrearUsuarioDto, adminId: string): Promise<UsuarioAdmin> {
    const username = texto(dto?.username, 'El usuario', 40).toLowerCase();
    if (!USERNAME.test(username)) {
      throw new BadRequestException(
        'El usuario debe empezar con una letra y usar solo minúsculas, números, punto o guion bajo (3 a 40).',
      );
    }
    const nombres = texto(dto.nombres, 'Los nombres', 80);
    const apellidos = texto(dto.apellidos, 'Los apellidos', 80);
    const email = texto(dto.email, 'El correo', 120).toLowerCase();
    if (!EMAIL.test(email)) {
      throw new BadRequestException('El correo no tiene un formato válido.');
    }
    const password = validarPassword(dto.password);
    const hash = await argon2.hash(password, { type: argon2.argon2id });

    return this.dataSource.transaction(async (m) => {
      const rolId = await this.rolId(m, dto.rol);
      let filas: Array<{ id: string }>;
      try {
        filas = await m.query(
          `INSERT INTO seguridad.usuario (username, nombres, apellidos, email, password_hash, rol_id)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [username, nombres, apellidos, email, hash, rolId],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException('Ya existe un usuario con ese nombre de usuario o correo.');
        }
        throw error;
      }
      const id = filas[0].id;
      await this.auditoria.registrar(
        {
          usuarioId: adminId,
          accion: 'ESCRITURA',
          recurso: 'seguridad.usuario',
          recursoId: id,
          detalle: { operacion: 'alta', username, rol: dto.rol },
        },
        m,
      );
      const [creado] = await m.query(`${SELECT_USUARIO} WHERE u.id = $1`, [id]);
      return mapear(creado);
    });
  }

  async actualizar(id: string, dto: ActualizarUsuarioDto, adminId: string): Promise<UsuarioAdmin> {
    if (!UUID.test(id ?? '')) {
      throw new BadRequestException('El id de usuario no es válido.');
    }
    const cambios = {
      rol: dto?.rol !== undefined,
      activo: dto?.activo !== undefined,
      password: dto?.password !== undefined,
    };
    if (!cambios.rol && !cambios.activo && !cambios.password) {
      throw new BadRequestException('No se envió ningún cambio.');
    }
    if (id === adminId && (cambios.rol || cambios.activo)) {
      throw new ForbiddenException(
        'No puede cambiar su propio rol ni desactivar su propia cuenta.',
      );
    }
    if (cambios.activo && typeof dto.activo !== 'boolean') {
      throw new BadRequestException('activo debe ser verdadero o falso.');
    }
    const hash = cambios.password
      ? await argon2.hash(validarPassword(dto.password), { type: argon2.argon2id })
      : null;

    return this.dataSource.transaction(async (m) => {
      const [antes] = await m.query(`${SELECT_USUARIO} WHERE u.id = $1 FOR UPDATE OF u`, [id]);
      if (!antes) {
        throw new NotFoundException('Usuario no encontrado.');
      }
      const rolId = cambios.rol ? await this.rolId(m, dto.rol) : null;

      await m.query(
        `UPDATE seguridad.usuario
            SET rol_id        = COALESCE($2, rol_id),
                activo        = COALESCE($3, activo),
                password_hash = COALESCE($4, password_hash)
          WHERE id = $1`,
        [id, rolId, cambios.activo ? dto.activo : null, hash],
      );

      // Si cambia el rol, se desactiva o se restablece la clave, la sesión
      // abierta guarda el usuario anterior: se cierra para que vuelva a ingresar.
      if (id !== adminId) {
        await m.query(
          `DELETE FROM seguridad.sesion WHERE sess -> 'passport' -> 'user' ->> 'id' = $1`,
          [id],
        );
      }

      const detalle: Record<string, unknown> = { operacion: 'actualizacion', username: antes.username };
      if (cambios.rol) detalle.rol = { antes: antes.rol, despues: dto.rol };
      if (cambios.activo) detalle.activo = { antes: antes.activo, despues: dto.activo };
      if (cambios.password) detalle.password = 'restablecida';
      await this.auditoria.registrar(
        {
          usuarioId: adminId,
          accion: 'ESCRITURA',
          recurso: 'seguridad.usuario',
          recursoId: id,
          detalle,
        },
        m,
      );

      const [despues] = await m.query(`${SELECT_USUARIO} WHERE u.id = $1`, [id]);
      return mapear(despues);
    });
  }

  private async rolId(m: Pick<DataSource, 'query'>, rol: unknown): Promise<number> {
    if (typeof rol !== 'string' || !rol.trim()) {
      throw new BadRequestException('El rol es obligatorio.');
    }
    const [fila] = await m.query(`SELECT id FROM seguridad.rol WHERE nombre = $1`, [rol.trim()]);
    if (!fila) {
      throw new BadRequestException(`El rol "${rol}" no existe.`);
    }
    return Number(fila.id);
  }
}
