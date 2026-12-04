import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgendaService, type SlotDisponible } from './agenda.service.js';

describe('AgendaService.crearCita (HU01)', () => {
  let service: AgendaService;
  let query: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    query = vi.fn();
    service = new AgendaService({ query } as never);
  });

  it('responde 409 cuando el horario del médico ya está ocupado', async () => {
    // El INSERT (que ya elige consultorio libre) choca con el EXCLUDE del médico.
    query.mockRejectedValueOnce(
      Object.assign(new Error('exclusion violation'), { code: '23P01' }),
    );

    const err = await service
      .crearCita({
        pacienteId: '20000000-0000-7000-8000-000000000001',
        medicoId: '30000000-0000-7000-8000-000000000004',
        inicio: '2027-06-01T14:00:00.000Z',
        motivo: 'Control (dato ficticio)',
        enviarRecordatorio: true,
      }, '10000000-0000-7000-8000-000000000001')
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).message).toMatch(/horario no disponible/i);
  });

  it('asigna un consultorio LIBRE a esa hora (no siempre el primero) y responde 409 si no queda ninguno', async () => {
    const dto = {
      pacienteId: '20000000-0000-7000-8000-000000000001',
      medicoId: '30000000-0000-7000-8000-000000000004',
      inicio: '2027-06-01T14:00:00.000Z',
      motivo: 'Control (dato ficticio)',
      enviarRecordatorio: false,
    };
    query.mockResolvedValueOnce([{ id: 'cita-1' }]).mockResolvedValue([]);
    await service.crearCita(dto, '10000000-0000-7000-8000-000000000001');
    const [sql] = query.mock.calls[0] as [string];
    expect(sql).toMatch(/NOT EXISTS/);
    expect(sql).toMatch(/c\.consultorio_id = k\.id/);
    expect(sql).not.toMatch(/ORDER BY id LIMIT 1/);

    query.mockReset();
    query.mockResolvedValueOnce([]); // ningún consultorio libre
    const err = await service.crearCita(dto, '10000000-0000-7000-8000-000000000001').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).message).toMatch(/no hay consultorios libres/);
  });

  it('lista mis citas del día para el médico de la sesión', async () => {
    query.mockResolvedValueOnce([
      {
        id: 'c1',
        inicio: '2026-11-12T15:00:00.000Z',
        fin: '2026-11-12T15:30:00.000Z',
        estado: 'programada',
        motivo: 'Control',
        pacienteId: '20000000-0000-7000-8000-000000000001',
        pacienteNombres: 'Mariana',
        pacienteApellidos: 'Torres Quispe',
        numeroDocumento: '70000001',
      },
    ]);

    const citas = await service.getMisCitas(
      '10000000-0000-7000-8000-000000000004',
      '2026-11-12',
    );

    expect(query).toHaveBeenCalledOnce();
    expect(citas).toHaveLength(1);
    expect(citas[0]?.pacienteId).toBe('20000000-0000-7000-8000-000000000001');
    expect(citas[0]?.inicio).toBe('2026-11-12T15:00:00.000Z');
  });

  it('sin día lista las citas del médico (incluye semana demo)', async () => {
    query.mockResolvedValueOnce([
      {
        id: 'c2',
        inicio: '2026-10-14T19:00:00.000Z',
        fin: '2026-10-14T19:30:00.000Z',
        estado: 'programada',
        motivo: 'Control demo',
        pacienteId: '20000000-0000-7000-8000-000000000001',
        pacienteNombres: 'Mariana',
        pacienteApellidos: 'Torres Quispe',
        numeroDocumento: '70000001',
      },
    ]);

    const citas = await service.getMisCitas('10000000-0000-7000-8000-000000000004');
    expect(query.mock.calls[0]?.[1]).toEqual(['10000000-0000-7000-8000-000000000004']);
    expect(citas[0]?.motivo).toBe('Control demo');
  });
});

describe('AgendaService.getSlotsDisponibles: franjas ocupadas, pasadas y fechas reales', () => {
  const MEDICO = '30000000-0000-7000-8000-000000000004';
  // Miércoles 2 dic 2026, 09:40 en Lima (14:40 UTC)
  const AHORA = new Date('2026-12-02T14:40:00Z');
  const LUNES = '2026-11-30T05:00:00.000Z'; // lunes 30 nov 00:00 Lima
  const SABADO = '2026-12-05T05:00:00.000Z';

  const servicio = (
    citas: Array<{ inicio: string; fin: string }>,
    usoConsultorios: Array<{ consultorio_id: number; inicio: string; fin: string }> = [],
    total = 5,
  ) => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('count(*)')) return [{ total }];
      if (sql.includes('consultorio_id, inicio, fin')) return usoConsultorios;
      return citas;
    });
    return { query, service: new AgendaService({ query } as never) };
  };
  const franja = (slots: SlotDisponible[], fecha: string, hora: string) =>
    slots.find((s) => s.fecha === fecha && s.hora === hora);

  it('una cita de 60 min que empieza a las 10:15 bloquea las franjas 10:00, 10:30 y 11:00', async () => {
    // jueves 3 dic, 10:15–11:15 Lima
    const { service } = servicio([{ inicio: '2026-12-03T15:15:00Z', fin: '2026-12-03T16:15:00Z' }]);
    const slots = await service.getSlotsDisponibles(MEDICO, LUNES, SABADO, AHORA);
    expect(franja(slots, '2026-12-03', '09:30')?.estado).toBe('libre');
    for (const h of ['10:00', '10:30', '11:00']) {
      expect(franja(slots, '2026-12-03', h)).toMatchObject({ estado: 'ocupado', disponible: false });
    }
    expect(franja(slots, '2026-12-03', '11:30')?.estado).toBe('libre');
  });

  it('si a esa hora todos los consultorios están ocupados por otros médicos, la franja sale ocupada', async () => {
    // jueves 3 dic, 15:00 a 15:30 Lima: los 2 consultorios en uso por otros médicos
    const uso = [1, 2].map((id) => ({ consultorio_id: id, inicio: '2026-12-03T20:00:00Z', fin: '2026-12-03T20:30:00Z' }));
    const { service } = servicio([], uso, 2);
    const slots = await service.getSlotsDisponibles(MEDICO, LUNES, SABADO, AHORA);
    expect(franja(slots, '2026-12-03', '15:00')).toMatchObject({ estado: 'ocupado', disponible: false });
    expect(franja(slots, '2026-12-03', '15:30')?.estado).toBe('libre');
  });

  it('las franjas que ya empezaron salen como "pasado" y no se pueden reservar', async () => {
    const { service } = servicio([]);
    const slots = await service.getSlotsDisponibles(MEDICO, LUNES, SABADO, AHORA);
    expect(franja(slots, '2026-11-30', '08:00')).toMatchObject({ estado: 'pasado', disponible: false });
    expect(franja(slots, '2026-12-02', '09:30')).toMatchObject({ estado: 'pasado', disponible: false });
    expect(franja(slots, '2026-12-02', '10:00')).toMatchObject({ estado: 'libre', disponible: true });
  });

  it('solo de lunes a viernes, con la fecha de Lima aunque el servidor esté en otra zona', async () => {
    const { service } = servicio([]);
    const slots = await service.getSlotsDisponibles(MEDICO, LUNES, SABADO, AHORA);
    expect([...new Set(slots.map((s) => s.fecha))]).toEqual([
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04',
    ]);
    expect(slots).toHaveLength(5 * 16);
    // La franja de las 08:00 del lunes en Lima es 13:00 UTC, en cualquier zona del servidor.
    expect(franja(slots, '2026-11-30', '08:00')?.inicio).toBe('2026-11-30T13:00:00.000Z');
  });

  it('consulta las citas que se cruzan con el rango, incluidas las que empezaron antes', async () => {
    const { query, service } = servicio([]);
    await service.getSlotsDisponibles(MEDICO, LUNES, SABADO, AHORA);
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/inicio < \$3::timestamptz/);
    expect(sql).toMatch(/fin > \$2::timestamptz/);
    expect(params).toEqual([MEDICO, LUNES, SABADO]);
  });

  it('rechaza con 400 un médico o un rango inválidos', async () => {
    const { service } = servicio([]);
    await expect(service.getSlotsDisponibles('x', LUNES, SABADO, AHORA)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.getSlotsDisponibles(MEDICO, 'no-es-fecha', SABADO, AHORA)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.getSlotsDisponibles(MEDICO, SABADO, LUNES, AHORA)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('próximos libres: desde ahora, saltando ocupadas y pasadas, aunque crucen de semana', async () => {
    // Viernes 4 dic 17:10 Lima: solo queda la de 17:30, que está ocupada → sigue el lunes 7.
    const ahora = new Date('2026-12-04T22:10:00Z');
    const { service } = servicio([{ inicio: '2026-12-04T22:30:00Z', fin: '2026-12-04T23:00:00Z' }]);
    const proximos = await service.getProximosLibres(MEDICO, 3, ahora);
    expect(proximos.map((s) => `${s.fecha} ${s.hora}`)).toEqual([
      '2026-12-07 08:00', '2026-12-07 08:30', '2026-12-07 09:00',
    ]);
    expect(proximos.every((s) => s.disponible)).toBe(true);
  });
});

describe('AgendaService.crearCita: no se agenda en el pasado', () => {
  it('rechaza con 400 un inicio que ya pasó y no toca la BD', async () => {
    const query = vi.fn();
    const err = await new AgendaService({ query } as never)
      .crearCita(
        {
          pacienteId: '20000000-0000-7000-8000-000000000001',
          medicoId: '30000000-0000-7000-8000-000000000004',
          inicio: '2026-12-02T13:00:00.000Z',
          motivo: 'Control (dato ficticio)',
          enviarRecordatorio: false,
        },
        '10000000-0000-7000-8000-000000000001',
        new Date('2026-12-02T14:40:00Z'),
      )
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });
});
