import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, loginComo } from './helpers.js';

/**
 * Facturación sin datos inventados: liquidación de una atención real,
 * atenciones pendientes y validación de parámetros (antes daba 500).
 */
describe('Facturación: liquidación real y atenciones pendientes', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let cookieCajero: string;
  let cookieMedico: string;

  beforeAll(async () => {
    app = await crearApp();
    dataSource = app.get(DataSource);
    [cookieCajero, cookieMedico] = await Promise.all([
      loginComo(app, 'evargas'),
      loginComo(app, 'lparedes'),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('pacienteId inválido → 400 (antes 500); inexistente → 404', async () => {
    await request(app.getHttpServer())
      .get('/facturacion/liquidacion?pacienteId=x')
      .set('Cookie', cookieCajero)
      .expect(400);
    await request(app.getHttpServer())
      .get('/facturacion/liquidacion')
      .set('Cookie', cookieCajero)
      .expect(400);
    await request(app.getHttpServer())
      .get('/facturacion/liquidacion?pacienteId=00000000-0000-7000-8000-000000000999')
      .set('Cookie', cookieCajero)
      .expect(404);
  });

  it('la liquidación usa la atención, el correo y los conceptos reales del paciente', async () => {
    const [cita] = await dataSource.query(
      `SELECT c.id, c.paciente_id, p.email, e.nombre AS especialidad
         FROM agenda.cita c
         JOIN pacientes.paciente p  ON p.id = c.paciente_id
         JOIN agenda.medico m       ON m.id = c.medico_id
         JOIN agenda.especialidad e ON e.id = m.especialidad_id
        WHERE c.estado = 'atendida' ORDER BY c.inicio DESC LIMIT 1`,
    );
    const r = await request(app.getHttpServer())
      .get(`/facturacion/liquidacion?pacienteId=${cita.paciente_id}&citaId=${cita.id}`)
      .set('Cookie', cookieCajero)
      .expect(200);

    expect(r.body.citaId).toBe(cita.id);
    expect(r.body.email).toBe(cita.email ?? null);
    expect(r.body.especialidad).toBe(cita.especialidad);
    const codigos = [...r.body.items.map((i: { codigo: string }) => i.codigo), ...r.body.sinTarifa];
    expect(codigos).toContain(/medicina general/i.test(cita.especialidad) ? 'CONS_MG' : 'CONS_ESP');
    const suma = r.body.items.reduce((s: number, i: { copagoPaciente: number }) => s + i.copagoPaciente, 0);
    expect(r.body.totalCopago).toBeCloseTo(suma, 2);
  });

  it('cambiar de convenio recalcula con la tarifa de ese convenio', async () => {
    const [cita] = await dataSource.query(
      `SELECT id, paciente_id FROM agenda.cita WHERE estado = 'atendida' ORDER BY inicio DESC LIMIT 1`,
    );
    const base = `/facturacion/liquidacion?pacienteId=${cita.paciente_id}&citaId=${cita.id}`;
    const particular = await request(app.getHttpServer()).get(`${base}&convenioId=1`).set('Cookie', cookieCajero).expect(200);
    expect(particular.body.convenio.convenioId).toBe(1);
    for (const item of particular.body.items) expect(item.copagoPct).toBe(100);
    await request(app.getHttpServer()).get(`${base}&convenioId=999`).set('Cookie', cookieCajero).expect(400);
  });

  it('pendientes: solo atendidas sin comprobante; el médico no tiene acceso', async () => {
    const r = await request(app.getHttpServer())
      .get('/facturacion/pendientes')
      .set('Cookie', cookieCajero)
      .expect(200);
    for (const p of r.body as Array<{ citaId: string }>) {
      const [fila] = await dataSource.query(
        `SELECT c.estado, EXISTS (SELECT 1 FROM facturacion.comprobante f
                                   WHERE f.cita_id = c.id AND f.estado = 'emitido') AS facturada
           FROM agenda.cita c WHERE c.id = $1`,
        [p.citaId],
      );
      expect(fila).toEqual({ estado: 'atendida', facturada: false });
    }
    await request(app.getHttpServer()).get('/facturacion/pendientes').set('Cookie', cookieMedico).expect(403);
  });

  it('el mensaje de emisión ya no dice que se sincronizó con SUNAT', async () => {
    const r = await request(app.getHttpServer())
      .post('/facturacion/comprobantes')
      .set('Cookie', cookieCajero)
      .send({
        pacienteId: '20000000-0000-7000-8000-000000000001',
        convenioId: 1,
        tipo: 'boleta',
        serie: 'B003',
        metodoPago: 'efectivo',
        items: [{ conceptoId: 1, descripcion: 'Prueba e2e', cantidad: 1, precioUnitario: 1, copagoMonto: 1 }],
      })
      .expect(201);
    expect(r.body.mensaje).not.toMatch(/SUNAT/);
  });
});
