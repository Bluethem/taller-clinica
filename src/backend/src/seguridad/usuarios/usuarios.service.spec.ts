import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UsuariosService } from './usuarios.service.js';

const ADMIN = '00000000-0000-7000-8000-00000000000a';
const OTRO = '00000000-0000-7000-8000-00000000000b';

const fila = (extra: Record<string, unknown> = {}) => ({
  id: OTRO,
  username: 'ptest',
  nombres: 'Prueba',
  apellidos: 'Ficticia',
  email: 'ptest@example.pe',
  rol: 'cajero',
  activo: true,
  creado_en: new Date('2026-12-01T00:00:00Z'),
  ...extra,
});

describe('UsuariosService', () => {
  let query: ReturnType<typeof vi.fn>;
  let registrar: ReturnType<typeof vi.fn>;
  let service: UsuariosService;

  beforeEach(() => {
    query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM seguridad.rol WHERE nombre')) return [{ id: 6 }];
      if (sql.includes('INSERT INTO seguridad.usuario')) return [{ id: OTRO }];
      if (sql.includes('JOIN seguridad.rol')) return [fila()];
      return [];
    });
    registrar = vi.fn();
    const dataSource = {
      query,
      transaction: (fn: (m: unknown) => unknown) => fn({ query }),
    };
    service = new UsuariosService(dataSource as never, { registrar } as never);
  });

  const alta = {
    username: 'ptest',
    nombres: 'Prueba',
    apellidos: 'Ficticia',
    email: 'PTest@Example.pe',
    rol: 'cajero',
    password: 'clave-segura-1',
  };

  it('crea el usuario con hash Argon2id y lo audita en la misma transacción', async () => {
    const creado = await service.crear(alta, ADMIN);
    const insert = query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO seguridad.usuario'));
    const params = insert?.[1] as unknown[];
    expect(params[3]).toBe('ptest@example.pe');
    expect(String(params[4])).toMatch(/^\$argon2id\$/);
    expect(params).not.toContain('clave-segura-1');
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ usuarioId: ADMIN, accion: 'ESCRITURA', recurso: 'seguridad.usuario' }),
      expect.anything(),
    );
    expect(creado.username).toBe('ptest');
  });

  it.each([
    [{ username: '1abc' }, /usuario/],
    [{ email: 'sin-arroba' }, /correo/],
    [{ password: 'corta' }, /contraseña/],
    [{ nombres: '   ' }, /nombres/],
  ])('valida los datos del alta (%o)', async (cambio, mensaje) => {
    await expect(service.crear({ ...alta, ...cambio }, ADMIN)).rejects.toThrow(mensaje);
  });

  it('rechaza un rol inexistente', async () => {
    query.mockImplementation(async (sql: string) =>
      sql.includes('FROM seguridad.rol WHERE nombre') ? [] : [],
    );
    await expect(service.crear({ ...alta, rol: 'superusuario' }, ADMIN)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('usuario o correo repetido → 409', async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM seguridad.rol WHERE nombre')) return [{ id: 6 }];
      if (sql.includes('INSERT')) throw Object.assign(new Error('dup'), { code: '23505' });
      return [];
    });
    await expect(service.crear(alta, ADMIN)).rejects.toThrow(ConflictException);
  });

  it('el administrador no puede cambiar su propio rol ni desactivarse', async () => {
    await expect(service.actualizar(ADMIN, { activo: false }, ADMIN)).rejects.toThrow(ForbiddenException);
    await expect(service.actualizar(ADMIN, { rol: 'cajero' }, ADMIN)).rejects.toThrow(ForbiddenException);
  });

  it('desactivar cierra las sesiones abiertas del usuario y audita antes/después', async () => {
    await service.actualizar(OTRO, { activo: false }, ADMIN);
    const borrado = query.mock.calls.find(([sql]) => String(sql).includes('DELETE FROM seguridad.sesion'));
    expect(borrado?.[1]).toEqual([OTRO]);
    expect(registrar.mock.calls[0][0].detalle.activo).toEqual({ antes: true, despues: false });
  });

  it('body vacío o id inválido → 400; id inexistente → 404', async () => {
    await expect(service.actualizar(OTRO, {}, ADMIN)).rejects.toThrow(BadRequestException);
    await expect(service.actualizar('x', { activo: true }, ADMIN)).rejects.toThrow(BadRequestException);
    query.mockResolvedValue([]);
    await expect(service.actualizar(OTRO, { activo: true }, ADMIN)).rejects.toThrow(NotFoundException);
  });
});
