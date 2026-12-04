import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, loginComo } from './helpers.js';

/**
 * Agenda contra PostgreSQL real: un horario reservado aparece bloqueado, los
 * "próximos libres" parten de hoy y no se puede reservar en el pasado.
 * Solo datos ficticios.
 */
describe('Agenda: horarios ocupados, pasados y próximos libres', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let cookie: string;
  let medicoId: string;
  const pacienteId = '20000000-0000-7000-8000-000000000001';

  beforeAll(async () => {
    app = await crearApp();
    dataSource = app.get(DataSource);
    cookie = await loginComo(app, 'dramos');
    // Un médico con agenda poco usada para no chocar con otras pruebas.
    const [m] = await dataSource.query(
      `SELECT m.id FROM agenda.medico m
         LEFT JOIN agenda.cita c ON c.medico_id = m.id AND c.inicio > now()
        GROUP BY m.id ORDER BY count(c.id), m.id LIMIT 1`,
    );
    medicoId = m.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('los próximos libres empiezan después de ahora y no incluyen fines de semana', async () => {
    const r = await request(app.getHttpServer())
      .get(`/agenda/slots/${medicoId}/proximos?n=5`)
      .set('Cookie', cookie)
      .expect(200);
    expect(r.body).toHaveLength(5);
    for (const s of r.body as Array<{ inicio: string; fecha: string; estado: string }>) {
      expect(new Date(s.inicio).getTime()).toBeGreaterThan(Date.now());
      expect(s.estado).toBe('libre');
      const dia = new Date(`${s.fecha}T12:00:00Z`).getUTCDay();
      expect(dia).not.toBe(0);
      expect(dia).not.toBe(6);
    }
  });

  it('reservar un horario libre lo deja "ocupado" y repetirlo responde 409', async () => {
    const proximos = await request(app.getHttpServer())
      .get(`/agenda/slots/${medicoId}/proximos?n=1`)
      .set('Cookie', cookie)
      .expect(200);
    const libre = proximos.body[0] as { inicio: string; fin: string; fecha: string; hora: string };

    const body = { pacienteId, medicoId, inicio: libre.inicio, motivo: 'Control (dato ficticio)', enviarRecordatorio: false };
    await request(app.getHttpServer()).post('/agenda/citas').set('Cookie', cookie).send(body).expect(201);

    const desde = new Date(`${libre.fecha}T00:00:00-05:00`).toISOString();
    const hasta = new Date(new Date(desde).getTime() + 24 * 60 * 60 * 1000).toISOString();
    const dia = await request(app.getHttpServer())
      .get(`/agenda/slots/${medicoId}?desde=${desde}&hasta=${hasta}`)
      .set('Cookie', cookie)
      .expect(200);
    const franja = (dia.body as Array<{ hora: string; estado: string; disponible: boolean }>).find(
      (s) => s.hora === libre.hora,
    );
    expect(franja).toMatchObject({ estado: 'ocupado', disponible: false });

    const despues = await request(app.getHttpServer())
      .get(`/agenda/slots/${medicoId}/proximos?n=5`)
      .set('Cookie', cookie)
      .expect(200);
    expect((despues.body as Array<{ inicio: string }>).map((s) => s.inicio)).not.toContain(libre.inicio);

    const repetida = await request(app.getHttpServer()).post('/agenda/citas').set('Cookie', cookie).send(body).expect(409);
    expect(repetida.body.message).toMatch(/horario no disponible/i);
  });

  it('dos médicos distintos pueden atender a la misma hora (cada uno en su consultorio)', async () => {
    // Antes se usaba siempre el primer consultorio y la segunda reserva daba 409.
    const medicos: Array<{ id: string }> = await dataSource.query(
      `SELECT id FROM agenda.medico WHERE id <> $1 ORDER BY id LIMIT 2`,
      [medicoId],
    );
    const [a, b] = medicos.map((m) => m.id);
    // Primer horario libre para ambos médicos.
    const [pa, pb] = await Promise.all(
      [a, b].map((m) =>
        request(app.getHttpServer()).get(`/agenda/slots/${m}/proximos?n=20`).set('Cookie', cookie).expect(200),
      ),
    );
    const libresB = new Set((pb.body as Array<{ inicio: string }>).map((s) => s.inicio));
    const comun = (pa.body as Array<{ inicio: string }>).find((s) => libresB.has(s.inicio));
    expect(comun).toBeDefined();

    const reservar = (m: string) =>
      request(app.getHttpServer())
        .post('/agenda/citas')
        .set('Cookie', cookie)
        .send({ pacienteId, medicoId: m, inicio: comun!.inicio, motivo: 'Control (dato ficticio)', enviarRecordatorio: false });
    const ra = await reservar(a).expect(201);
    const rb = await reservar(b).expect(201);

    const consultorios: Array<{ consultorio_id: number }> = await dataSource.query(
      `SELECT consultorio_id FROM agenda.cita WHERE id = ANY($1)`,
      [[ra.body.id, rb.body.id]],
    );
    expect(new Set(consultorios.map((c) => c.consultorio_id)).size).toBe(2);
    // La respuesta informa el consultorio realmente asignado.
    expect(ra.body.consultorio).toMatch(/^C-\d+/);
    expect(rb.body.consultorio).toMatch(/^C-\d+/);
    expect(ra.body.consultorio).not.toBe(rb.body.consultorio);
  });

  it('no se puede reservar en un horario que ya pasó (400)', async () => {
    const ayer = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const r = await request(app.getHttpServer())
      .post('/agenda/citas')
      .set('Cookie', cookie)
      .send({ pacienteId, medicoId, inicio: ayer, motivo: 'Control (dato ficticio)', enviarRecordatorio: false })
      .expect(400);
    expect(r.body.message).toMatch(/ya pasó/);
  });

  it('la semana actual marca como "pasado" lo que ya empezó', async () => {
    const hoy = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10); // fecha en Lima
    const desde = new Date(`${hoy}T00:00:00-05:00`);
    const hasta = new Date(desde.getTime() + 24 * 60 * 60 * 1000);
    const r = await request(app.getHttpServer())
      .get(`/agenda/slots/${medicoId}?desde=${desde.toISOString()}&hasta=${hasta.toISOString()}`)
      .set('Cookie', cookie)
      .expect(200);
    for (const s of r.body as Array<{ inicio: string; estado: string; disponible: boolean }>) {
      if (new Date(s.inicio).getTime() <= Date.now()) {
        expect(s.estado === 'pasado' || s.estado === 'ocupado').toBe(true);
        expect(s.disponible).toBe(false);
      }
    }
  });
});
