import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../seguridad/decorators/roles.decorator.js';
import type { UserSession } from '../seguridad/seguridad.service.js';
import { PacientesController } from './pacientes.controller.js';
import { PacientesService } from './pacientes.service.js';

/**
 * HU06 (Sprint 1, Semana 7): PUT /pacientes/{id} y
 * POST /pacientes/{id}/antecedentes con validación de DNI.
 * Solo datos ficticios del seed de desarrollo.
 */
const PACIENTE_ID = '20000000-0000-7000-8000-000000000002';
const USUARIO_ID = '10000000-0000-7000-8000-000000000002'; // dramos (admisión)

describe('PacientesService.actualizarPaciente (PUT /pacientes/:id)', () => {
  let query: ReturnType<typeof vi.fn>;
  let registrar: ReturnType<typeof vi.fn>;
  let service: PacientesService;

  beforeEach(() => {
    query = vi.fn().mockResolvedValue([{ id: PACIENTE_ID }]);
    registrar = vi.fn().mockResolvedValue(undefined);
    const transaction = vi.fn(async (cb: (m: unknown) => unknown) => cb({ query }));
    service = new PacientesService({ query, transaction } as never, { registrar } as never);
  });

  it('actualiza solo los campos enviados y audita ESCRITURA con el usuario de sesión', async () => {
    const res = await service.actualizarPaciente(
      PACIENTE_ID,
      { telefono: '900000123', direccion: 'Av. Ficticia 202' },
      USUARIO_ID,
    );

    expect(res).toEqual(expect.objectContaining({ success: true, id: PACIENTE_ID }));
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/UPDATE pacientes\.paciente/);
    expect(sql).toMatch(/telefono = \$1/);
    expect(sql).toMatch(/direccion = \$2/);
    expect(sql).not.toMatch(/nombres =/);
    expect(params).toEqual(['900000123', 'Av. Ficticia 202', PACIENTE_ID]);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: USUARIO_ID,
        accion: 'ESCRITURA',
        recurso: 'pacientes.paciente',
        recursoId: PACIENTE_ID,
        pacienteId: PACIENTE_ID,
        detalle: expect.objectContaining({ campos: ['telefono', 'direccion'] }),
      }),
      expect.anything(),
    );
  });

  it.each([
    ['DNI con 7 dígitos', { numeroDocumento: '1234567' }],
    ['DNI con letras', { tipoDocumento: 'DNI' as const, numeroDocumento: '7000000A' }],
  ])('rechaza %s con 400 y no toca la BD', async (_caso, dto) => {
    const err = await service.actualizarPaciente(PACIENTE_ID, dto, USUARIO_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as Error).message).toMatch(/8 dígitos/);
    expect(query).not.toHaveBeenCalled();
  });

  it('acepta un documento no-DNI (CE) con letras', async () => {
    await service.actualizarPaciente(
      PACIENTE_ID,
      { tipoDocumento: 'CE', numeroDocumento: 'X1234567' },
      USUARIO_ID,
    );
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('rechaza con 400 un id que no es UUID', async () => {
    await expect(
      service.actualizarPaciente('no-es-uuid', { telefono: '900000123' }, USUARIO_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('rechaza con 400 un cuerpo sin campos editables', async () => {
    await expect(
      service.actualizarPaciente(PACIENTE_ID, { creadoPor: USUARIO_ID } as never, USUARIO_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('responde 404 si el paciente no existe y no audita', async () => {
    query.mockResolvedValueOnce([]);
    await expect(
      service.actualizarPaciente(PACIENTE_ID, { telefono: '900000123' }, USUARIO_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(registrar).not.toHaveBeenCalled();
  });

  it('responde 409 si el documento ya pertenece a otro paciente', async () => {
    query.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: '23505' }));
    await expect(
      service.actualizarPaciente(PACIENTE_ID, { numeroDocumento: '70000001' }, USUARIO_ID),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(registrar).not.toHaveBeenCalled();
  });

  it('responde 400 si la BD rechaza los datos por una regla CHECK', async () => {
    query.mockRejectedValueOnce(Object.assign(new Error('check'), { code: '23514' }));
    await expect(
      service.actualizarPaciente(PACIENTE_ID, { canalRecordatorio: 'sms' }, USUARIO_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('PacientesService.registrarAntecedente (POST /pacientes/:id/antecedentes)', () => {
  let query: ReturnType<typeof vi.fn>;
  let registrar: ReturnType<typeof vi.fn>;
  let service: PacientesService;

  beforeEach(() => {
    query = vi.fn(async (sql: string) =>
      sql.includes('INSERT INTO pacientes.antecedente')
        ? [{ id: 'antecedente-id', tipo: 'familiar', descripcion: 'Madre con diabetes tipo 2', registrado_en: '2026-12-03T10:00:00.000Z' }]
        : [{ id: PACIENTE_ID }],
    );
    registrar = vi.fn().mockResolvedValue(undefined);
    const transaction = vi.fn(async (cb: (m: unknown) => unknown) => cb({ query }));
    service = new PacientesService({ query, transaction } as never, { registrar } as never);
  });

  it('registra el antecedente con registrado_por = usuario de sesión y lo audita', async () => {
    const res = await service.registrarAntecedente(
      PACIENTE_ID,
      { tipo: 'familiar', descripcion: '  Madre con diabetes tipo 2  ' },
      USUARIO_ID,
    );

    expect(res).toEqual(expect.objectContaining({ id: 'antecedente-id', tipo: 'familiar' }));
    const insert = query.mock.calls.find((c) => String(c[0]).includes('INSERT INTO pacientes.antecedente'));
    expect(insert?.[1]).toEqual([PACIENTE_ID, 'familiar', 'Madre con diabetes tipo 2', USUARIO_ID]);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: USUARIO_ID,
        accion: 'ESCRITURA',
        recurso: 'pacientes.antecedente',
        recursoId: 'antecedente-id',
        pacienteId: PACIENTE_ID,
      }),
      expect.anything(),
    );
  });

  it.each([
    ['tipo fuera del catálogo', { tipo: 'otro', descripcion: 'Dato ficticio' }],
    ['descripción vacía', { tipo: 'alergia', descripcion: '   ' }],
    ['descripción de más de 300 caracteres', { tipo: 'habito', descripcion: 'x'.repeat(301) }],
  ])('rechaza %s con 400 y no toca la BD', async (_caso, dto) => {
    await expect(
      service.registrarAntecedente(PACIENTE_ID, dto as never, USUARIO_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('responde 404 si el paciente no existe y no inserta', async () => {
    query.mockResolvedValueOnce([]);
    await expect(
      service.registrarAntecedente(PACIENTE_ID, { tipo: 'alergia', descripcion: 'Látex' }, USUARIO_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      query.mock.calls.some((c) => String(c[0]).includes('INSERT INTO pacientes.antecedente')),
    ).toBe(false);
    expect(registrar).not.toHaveBeenCalled();
  });
});

describe('PacientesController: rutas nuevas de HU06', () => {
  const usuario = { id: USUARIO_ID } as UserSession;

  function roles(metodo: keyof PacientesController): string[] {
    const handler = Object.getOwnPropertyDescriptor(PacientesController.prototype, metodo)?.value as object;
    return Reflect.getMetadata(ROLES_KEY, handler) as string[];
  }

  it('PUT /pacientes/:id es solo para admisión y administrador', () => {
    expect(roles('actualizarPaciente')).toEqual(['admision', 'administrador']);
  });

  it('POST /pacientes/:id/antecedentes es para personal asistencial y admisión', () => {
    expect(roles('registrarAntecedente')).toEqual(['medico', 'enfermera', 'admision', 'administrador']);
  });

  it('pasan el id de la ruta, el body y el usuario de la sesión al servicio', async () => {
    const actualizarPaciente = vi.fn().mockResolvedValue({ success: true });
    const registrarAntecedente = vi.fn().mockResolvedValue({ id: 'a' });
    const controller = new PacientesController({ actualizarPaciente, registrarAntecedente } as never);

    await controller.actualizarPaciente(PACIENTE_ID, { telefono: '900000123' }, { user: usuario });
    await controller.registrarAntecedente(PACIENTE_ID, { tipo: 'alergia', descripcion: 'Látex' }, { user: usuario });

    expect(actualizarPaciente).toHaveBeenCalledWith(PACIENTE_ID, { telefono: '900000123' }, USUARIO_ID);
    expect(registrarAntecedente).toHaveBeenCalledWith(PACIENTE_ID, { tipo: 'alergia', descripcion: 'Látex' }, USUARIO_ID);
  });
});
