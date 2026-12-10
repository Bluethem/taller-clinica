import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, loginComo } from './helpers.js';

/**
 * Validación de los datos del paciente contra la API real:
 * un dato inválido responde 400 con el campo que falla, nunca 500,
 * y no deja ninguna fila en la BD.
 */
describe('Validación de datos del paciente (alta y edición)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let cookie: string;
  let pacienteId: string;

  const nuevoDni = () => String(81000000 + Math.floor(Math.random() * 8999999));
  const base = () => ({
    tipoDocumento: 'DNI',
    numeroDocumento: nuevoDni(),
    nombres: 'Prueba',
    apellidoPaterno: 'Validacion',
    apellidoMaterno: 'Ficticia',
    fechaNacimiento: '1990-01-01',
    sexo: 'F',
    telefono: '900111222',
  });

  beforeAll(async () => {
    app = await crearApp();
    dataSource = app.get(DataSource);
    cookie = await loginComo(app, 'dramos');
    const res = await request(app.getHttpServer())
      .post('/pacientes')
      .set('Cookie', cookie)
      .send(base())
      .expect(201);
    pacienteId = res.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it.each([
    ['correo inválido', { email: 'noesuncorreo' }, /correo/],
    ['teléfono con letras', { telefono: 'abc' }, /teléfono/],
    ['nombre con números', { nombres: '123 $%' }, /letras/],
    ['nombres solo espacios', { nombres: '   ' }, /obligatorios/],
    ['apellido materno vacío', { apellidoMaterno: '' }, /materno/],
    ['fecha futura', { fechaNacimiento: '2099-01-01' }, /futura/],
    ['fecha imposible', { fechaNacimiento: '2024-02-31' }, /no existe/],
    ['fecha de 1800', { fechaNacimiento: '1800-01-01' }, /120 años/],
    ['nombre de 200 caracteres', { nombres: 'A'.repeat(200) }, /80 caracteres/],
    ['tipo de documento XX', { tipoDocumento: 'XX', numeroDocumento: 'ABC123' }, /DNI, CE o PASAPORTE/],
    ['CE de 1 carácter', { tipoDocumento: 'CE', numeroDocumento: '1' }, /extranjería/],
  ])('alta con %s → 400 y no se guarda', async (_caso, cambio, mensaje) => {
    const datos = { ...base(), ...cambio };
    const contar = async () =>
      (await dataSource.query('SELECT count(*)::int AS n FROM pacientes.paciente'))[0].n as number;
    const antes = await contar();
    const res = await request(app.getHttpServer())
      .post('/pacientes')
      .set('Cookie', cookie)
      .send(datos)
      .expect(400);
    expect(res.body.message).toMatch(mensaje);
    expect(await contar()).toBe(antes);
  });

  it.each([
    ['correo inválido', { email: 'otro-mal' }, /correo/],
    ['fecha futura', { fechaNacimiento: '2099-05-05' }, /futura/],
    ['teléfono de 3 dígitos', { telefono: '123' }, /teléfono/],
  ])('edición con %s → 400', async (_caso, cambio, mensaje) => {
    const res = await request(app.getHttpServer())
      .put(`/pacientes/${pacienteId}`)
      .set('Cookie', cookie)
      .send(cambio)
      .expect(400);
    expect(res.body.message).toMatch(mensaje);
  });

  it('edición que deja el canal sin su contacto → 400 con mensaje claro', async () => {
    const res = await request(app.getHttpServer())
      .put(`/pacientes/${pacienteId}`)
      .set('Cookie', cookie)
      .send({ canalRecordatorio: 'email' })
      .expect(400);
    expect(res.body.message).toMatch(/correo para email/);
  });

  it('acepta nombres con tildes, ñ, apóstrofo y guion', async () => {
    await request(app.getHttpServer())
      .post('/pacientes')
      .set('Cookie', cookie)
      .send({ ...base(), nombres: 'María José', apellidoPaterno: "D'Ávila", apellidoMaterno: 'Núñez-Peña' })
      .expect(201);
  });
});
