import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, loginComo } from './helpers.js';

/**
 * Pacientes, historia y laboratorio sin datos inventados:
 * KPIs calculados en la BD, alta sin contactos falsos, historia
 * leída de la BD para todos los pacientes y resultados obligatorios.
 */
describe('Datos reales en pacientes, historia y laboratorio', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let cookieAdmision: string;
  let cookieMedico: string;
  let cookieAdmin: string;
  const MARIANA = '20000000-0000-7000-8000-000000000001';

  beforeAll(async () => {
    app = await crearApp();
    dataSource = app.get(DataSource);
    [cookieAdmision, cookieMedico, cookieAdmin] = await Promise.all([
      loginComo(app, 'dramos'),
      loginComo(app, 'lparedes'),
      loginComo(app, 'scampos'),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /pacientes/resumen devuelve los KPIs calculados en la BD', async () => {
    const res = await request(app.getHttpServer())
      .get('/pacientes/resumen')
      .set('Cookie', cookieAdmision)
      .expect(200);
    const [{ total }] = await dataSource.query(
      'SELECT count(*)::int AS total FROM pacientes.paciente',
    );
    expect(res.body.totalPacientes).toBe(total);
    for (const k of ['nuevosMes', 'citasHoy', 'atendidosMes']) {
      expect(Number.isInteger(res.body[k])).toBe(true);
    }
  });

  it('el directorio lista a todos los pacientes, también homónimos con distinto DNI', async () => {
    const res = await request(app.getHttpServer())
      .get('/pacientes')
      .set('Cookie', cookieAdmision)
      .expect(200);
    const [{ total }] = await dataSource.query(
      'SELECT count(*)::int AS total FROM pacientes.paciente',
    );
    expect(res.body).toHaveLength(total);
    expect(new Set(res.body.map((p: { id: string }) => p.id)).size).toBe(total);
  });

  it('alta sin correo ni teléfono → 400 y no se inventa un correo', async () => {
    const dni = String(80000000 + Math.floor(Math.random() * 9999999));
    const res = await request(app.getHttpServer())
      .post('/pacientes')
      .set('Cookie', cookieAdmision)
      .send({
        tipoDocumento: 'DNI',
        numeroDocumento: dni,
        nombres: 'Prueba',
        apellidoPaterno: 'Sincontacto',
        apellidoMaterno: 'Ficticia',
        fechaNacimiento: '1990-01-01',
        sexo: 'F',
      })
      .expect(400);
    expect(res.body.message).toMatch(/correo o un teléfono/);
    const filas = await dataSource.query(
      'SELECT 1 FROM pacientes.paciente WHERE numero_documento = $1',
      [dni],
    );
    expect(filas).toHaveLength(0);
  });

  it('alta con documento repetido → 409', async () => {
    await request(app.getHttpServer())
      .post('/pacientes')
      .set('Cookie', cookieAdmision)
      .send({
        tipoDocumento: 'DNI',
        numeroDocumento: '70000001',
        nombres: 'Duplicado',
        apellidoPaterno: 'Ficticio',
        apellidoMaterno: 'Ficticio',
        fechaNacimiento: '1990-01-01',
        sexo: 'F',
        email: 'duplicado@example.pe',
      })
      .expect(409);
  });

  it('la historia de cualquier paciente sale de la BD (sin entradas fijas en el código)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/historia/${MARIANA}`)
      .set('Cookie', cookieMedico)
      .expect(200);
    const [{ n }] = await dataSource.query(
      'SELECT count(*)::int AS n FROM hce.entrada WHERE paciente_id = $1',
      [MARIANA],
    );
    expect(res.body.entradas).toHaveLength(n);
    expect(res.body.grupoSanguineo).toBe('No registrado');
    for (const e of res.body.entradas) {
      expect(e.signosVitales).toBeUndefined();
    }
  });

  it('publicar un resultado de laboratorio vacío → 400 (no se completa con texto por defecto)', async () => {
    const [item] = await dataSource.query(
      `SELECT oi.id, o.paciente_id FROM laboratorio.orden_item oi
       JOIN laboratorio.orden o ON o.id = oi.orden_id LIMIT 1`,
    );
    await request(app.getHttpServer())
      .post('/laboratorio/resultados')
      .set('Cookie', cookieAdmin)
      .send({ ordenItemId: item.id, pacienteId: item.paciente_id, observaciones: '' })
      .expect(400);
  });
});
