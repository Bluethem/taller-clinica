import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PacientesService } from './pacientes.service.js';

describe('PacientesService.crearPaciente (HU06)', () => {
  let service: PacientesService;
  let query: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    query = vi.fn();
    service = new PacientesService({ query } as never, { registrar: vi.fn() } as never);
  });

  it('rechaza un DNI que no tiene 8 dígitos y no inserta', async () => {
    const err = await service
      .crearPaciente({
        tipoDocumento: 'DNI',
        numeroDocumento: '1234567',
        nombres: 'Ana',
        apellidoPaterno: 'Pérez',
        apellidoMaterno: 'López',
        fechaNacimiento: '1990-01-01',
        sexo: 'F',
      }, '10000000-0000-7000-8000-000000000002')
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).message).toMatch(/8 dígitos/i);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('PacientesService.crearPaciente sin datos inventados', () => {
  const USUARIO = '10000000-0000-7000-8000-000000000002';
  const base = {
    tipoDocumento: 'DNI' as const,
    numeroDocumento: '70001234',
    nombres: 'Ana',
    apellidoPaterno: 'Pérez',
    apellidoMaterno: 'López',
    fechaNacimiento: '1990-01-01',
    sexo: 'F' as const,
  };
  let query: ReturnType<typeof vi.fn>;
  let service: PacientesService;

  beforeEach(() => {
    query = vi.fn(async (sql: string) => (sql.includes('INSERT INTO pacientes.paciente') ? [{ id: 'p1' }] : []));
    const transaction = (fn: (m: unknown) => unknown) => fn({ query });
    service = new PacientesService({ query, transaction } as never, { registrar: vi.fn() } as never);
  });

  it('sin correo ni teléfono → 400 (antes inventaba un correo @ejemplo.pe)', async () => {
    await expect(service.crearPaciente(base, USUARIO)).rejects.toThrow(/correo o un teléfono/);
    expect(query).not.toHaveBeenCalled();
  });

  it('solo con teléfono usa el canal sms y guarda el correo vacío', async () => {
    await service.crearPaciente({ ...base, telefono: '900111222' }, USUARIO);
    const params = query.mock.calls[0][1] as unknown[];
    expect(params[7]).toBe('900111222');
    expect(params[8]).toBeNull();
    expect(params[10]).toBe('sms');
  });

  it('exige fecha de nacimiento y sexo (sin valores por defecto)', async () => {
    await expect(
      service.crearPaciente({ ...base, email: 'a@b.pe', fechaNacimiento: '' }, USUARIO),
    ).rejects.toThrow(/fecha de nacimiento/);
    await expect(
      service.crearPaciente({ ...base, email: 'a@b.pe', sexo: undefined as never }, USUARIO),
    ).rejects.toThrow(/sexo/);
  });

  it('si falla el registro de la alergia, falla el alta completa', async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO pacientes.paciente')) return [{ id: 'p1' }];
      if (sql.includes('pacientes.antecedente')) throw new Error('fallo de BD');
      return [];
    });
    await expect(
      service.crearPaciente({ ...base, email: 'a@b.pe', alergias: 'Penicilina' }, USUARIO),
    ).rejects.toThrow('fallo de BD');
  });

  it('documento repetido → 409', async () => {
    query.mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(service.crearPaciente({ ...base, email: 'a@b.pe' }, USUARIO)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('PacientesService.getFicha', () => {
  let service: PacientesService;
  let query: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    query = vi.fn();
    service = new PacientesService({ query } as never, { registrar: vi.fn() } as never);
  });

  it('lanza NotFoundException si el paciente no existe', async () => {
    query.mockResolvedValueOnce([]);
    await expect(
      service.getFicha('20000000-0000-7000-8000-000000000099'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('devuelve demografía, antecedentes y citas recientes', async () => {
    const id = '20000000-0000-7000-8000-000000000001';
    query
      .mockResolvedValueOnce([
        {
          id,
          tipo_documento: 'DNI',
          numero_documento: '70000001',
          nombres: 'Mariana',
          apellido_paterno: 'Torres',
          apellido_materno: 'Quispe',
          fecha_nacimiento: '1988-03-14',
          sexo: 'F',
          telefono: '900000001',
          email: 'mariana.torres@example.pe',
          direccion: 'Av. Ficticia 101, San Borja',
          canal_recordatorio: 'email',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'a1',
          tipo: 'alergia',
          descripcion: 'Alergia a penicilina',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'c1',
          inicio: '2026-10-14T15:00:00.000Z',
          fin: '2026-10-14T15:30:00.000Z',
          estado: 'programada',
          motivo: 'Control',
          medico_nombre: 'Andrés Huamán Torres',
        },
      ]);

    const ficha = await service.getFicha(id);

    expect(ficha.id).toBe(id);
    expect(ficha.numeroDocumento).toBe('70000001');
    expect(ficha.antecedentes).toHaveLength(1);
    expect(ficha.citasRecientes[0].estado).toBe('programada');
    expect(query).toHaveBeenCalledTimes(3);
  });
});
