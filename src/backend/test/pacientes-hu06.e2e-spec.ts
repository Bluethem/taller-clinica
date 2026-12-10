import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, loginComo } from './helpers.js';

/**
 * HU06 contra PostgreSQL real: PUT /pacientes/:id y
 * POST /pacientes/:id/antecedentes. Solo datos ficticios.
 */
describe('Pacientes: actualizar datos y registrar antecedentes (HU06)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let cookieAdmision: string;
  let cookieMedico: string;
  let cookieCajero: string;
  let pacienteId: string;
  const dni = `7${String(Date.now()).slice(-7)}`; // DNI ficticio único por corrida

  const usuarioId = async (username: string): Promise<string> =>
    (
      await dataSource.query(`SELECT id FROM seguridad.usuario WHERE username = $1`, [username])
    )[0].id;

  beforeAll(async () => {
    app = await crearApp();
    dataSource = app.get(DataSource);
    [cookieAdmision, cookieMedico, cookieCajero] = await Promise.all([
      loginComo(app, 'dramos'),
      loginComo(app, 'lparedes'),
      loginComo(app, 'evargas'),
    ]);

    const alta = await request(app.getHttpServer())
      .post('/pacientes')
      .set('Cookie', cookieAdmision)
      .send({
        tipoDocumento: 'DNI',
        numeroDocumento: dni,
        nombres: 'Prueba',
        apellidoPaterno: 'Hachiseis',
        apellidoMaterno: 'Ficticia',
        fechaNacimiento: '1990-05-10',
        sexo: 'F',
        email: 'prueba.hu06@example.pe',
      })
      .expect(201);
    pacienteId = alta.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('admisión actualiza teléfono y dirección; la bitácora registra al usuario de sesión', async () => {
    await request(app.getHttpServer())
      .put(`/pacientes/${pacienteId}`)
      .set('Cookie', cookieAdmision)
      .send({ telefono: '900111222', direccion: 'Av. Ficticia 303' })
      .expect(200);

    const [fila] = await dataSource.query(
      `SELECT telefono, direccion FROM pacientes.paciente WHERE id = $1`,
      [pacienteId],
    );
    expect(fila).toEqual({ telefono: '900111222', direccion: 'Av. Ficticia 303' });

    const [auditoria] = await dataSource.query(
      `SELECT usuario_id, detalle FROM auditoria.bitacora
       WHERE recurso = 'pacientes.paciente' AND recurso_id = $1
         AND detalle->>'accion' = 'ACTUALIZAR_PACIENTE'
       ORDER BY ocurrio_en DESC LIMIT 1`,
      [pacienteId],
    );
    expect(auditoria.usuario_id).toBe(await usuarioId('dramos'));
    expect(auditoria.detalle.campos).toEqual(['telefono', 'direccion']);
  });

  it('rechaza con 400 un DNI que no tiene 8 dígitos', async () => {
    await request(app.getHttpServer())
      .put(`/pacientes/${pacienteId}`)
      .set('Cookie', cookieAdmision)
      .send({ numeroDocumento: '1234' })
      .expect(400);
  });

  it('responde 409 si el DNI ya pertenece a otro paciente', async () => {
    await request(app.getHttpServer())
      .put(`/pacientes/${pacienteId}`)
      .set('Cookie', cookieAdmision)
      .send({ numeroDocumento: '70000001' })
      .expect(409);
  });

  it('responde 400 si se elige SMS sin teléfono (CHECK de la BD)', async () => {
    await request(app.getHttpServer())
      .put(`/pacientes/${pacienteId}`)
      .set('Cookie', cookieAdmision)
      .send({ canalRecordatorio: 'sms', telefono: null })
      .expect(400);
  });

  it('responde 404 para un paciente inexistente', async () => {
    await request(app.getHttpServer())
      .put('/pacientes/20000000-0000-7000-8000-000000000999')
      .set('Cookie', cookieAdmision)
      .send({ telefono: '900000000' })
      .expect(404);
  });

  it('el cajero no puede actualizar pacientes (403)', async () => {
    await request(app.getHttpServer())
      .put(`/pacientes/${pacienteId}`)
      .set('Cookie', cookieCajero)
      .send({ telefono: '900000000' })
      .expect(403);
  });

  it('el médico registra un antecedente; registrado_por es el médico y aparece en la ficha', async () => {
    const res = await request(app.getHttpServer())
      .post(`/pacientes/${pacienteId}/antecedentes`)
      .set('Cookie', cookieMedico)
      .send({ tipo: 'familiar', descripcion: 'Madre con diabetes tipo 2 (dato ficticio)' })
      .expect(201);

    const [fila] = await dataSource.query(
      `SELECT registrado_por FROM pacientes.antecedente WHERE id = $1`,
      [res.body.id],
    );
    expect(fila.registrado_por).toBe(await usuarioId('lparedes'));

    const ficha = await request(app.getHttpServer())
      .get(`/pacientes/${pacienteId}`)
      .set('Cookie', cookieMedico)
      .expect(200);
    expect(ficha.body.antecedentes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tipo: 'familiar', descripcion: 'Madre con diabetes tipo 2 (dato ficticio)' }),
      ]),
    );
  });

  it('rechaza con 400 un tipo de antecedente fuera del catálogo', async () => {
    await request(app.getHttpServer())
      .post(`/pacientes/${pacienteId}/antecedentes`)
      .set('Cookie', cookieMedico)
      .send({ tipo: 'otro', descripcion: 'Dato ficticio' })
      .expect(400);
  });

  it('el cajero no puede registrar antecedentes (403)', async () => {
    await request(app.getHttpServer())
      .post(`/pacientes/${pacienteId}/antecedentes`)
      .set('Cookie', cookieCajero)
      .send({ tipo: 'alergia', descripcion: 'Látex (dato ficticio)' })
      .expect(403);
  });

  it('sin sesión se rechaza (401/403) y no inserta', async () => {
    const antes = await dataSource.query(
      `SELECT count(*)::int AS n FROM pacientes.antecedente WHERE paciente_id = $1`,
      [pacienteId],
    );
    await request(app.getHttpServer())
      .post(`/pacientes/${pacienteId}/antecedentes`)
      .send({ tipo: 'alergia', descripcion: 'Látex (dato ficticio)' })
      .expect((r) => expect([401, 403]).toContain(r.status));
    const despues = await dataSource.query(
      `SELECT count(*)::int AS n FROM pacientes.antecedente WHERE paciente_id = $1`,
      [pacienteId],
    );
    expect(despues[0].n).toBe(antes[0].n);
  });
});
