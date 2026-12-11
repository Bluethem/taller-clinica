import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, loginComo } from './helpers.js';

/**
 * Acciones que antes eran solo un alert(): glosa, anulación de comprobante
 * y rechazo de muestra. Cada una persiste y queda en la bitácora.
 */
describe('Glosas, anulación de comprobantes y rechazo de muestras', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let cookieCajero: string;
  let cookieAdmin: string;
  let cookieMedico: string;
  const MARIANA = '20000000-0000-7000-8000-000000000001';

  /** Emite un comprobante de prueba: S/ 100 de tarifa, S/ 20 de copago → S/ 80 al convenio. */
  async function emitir(): Promise<string> {
    const r = await request(app.getHttpServer())
      .post('/facturacion/comprobantes')
      .set('Cookie', cookieCajero)
      .send({
        pacienteId: MARIANA,
        convenioId: 2,
        tipo: 'boleta',
        serie: 'B003',
        metodoPago: 'efectivo',
        items: [{ conceptoId: 1, descripcion: 'Prueba e2e', cantidad: 1, precioUnitario: 100, copagoMonto: 20 }],
      })
      .expect(201);
    return r.body.comprobanteId;
  }

  beforeAll(async () => {
    app = await crearApp();
    dataSource = app.get(DataSource);
    [cookieCajero, cookieAdmin, cookieMedico] = await Promise.all([
      loginComo(app, 'evargas'),
      loginComo(app, 'scampos'),
      loginComo(app, 'lparedes'),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('registra una glosa, valida el monto contra lo cobrado al convenio y la audita', async () => {
    const id = await emitir();
    const ok = await request(app.getHttpServer())
      .post('/facturacion/glosas')
      .set('Cookie', cookieCajero)
      .send({ comprobanteId: id, motivo: 'Servicio no cubierto por el plan', monto: 50 })
      .expect(201);
    expect(ok.body).toMatchObject({ monto: 50, estado: 'abierta' });

    const lista = await request(app.getHttpServer())
      .get('/facturacion/comprobantes')
      .set('Cookie', cookieCajero)
      .expect(200);
    // El comprobante de prueba no tiene atención asociada: no aparece en la lista
    expect(lista.body.some((c: { comprobanteId: string }) => c.comprobanteId === id)).toBe(false);
    for (const c of lista.body) expect(c.citaId).toBeTruthy();

    const exceso = await request(app.getHttpServer())
      .post('/facturacion/glosas')
      .set('Cookie', cookieCajero)
      .send({ comprobanteId: id, motivo: 'Segunda observación del financiador', monto: 40 })
      .expect(400);
    expect(exceso.body.message).toMatch(/disponible: S\/ 30\.00/);

    await request(app.getHttpServer())
      .post('/facturacion/glosas')
      .set('Cookie', cookieCajero)
      .send({ comprobanteId: id, motivo: 'corto', monto: 5 })
      .expect(400);
    await request(app.getHttpServer())
      .post('/facturacion/glosas')
      .set('Cookie', cookieMedico)
      .send({ comprobanteId: id, motivo: 'Servicio no cubierto por el plan', monto: 5 })
      .expect(403);

    const [b] = await dataSource.query(
      `SELECT count(*)::int AS n FROM auditoria.bitacora
        WHERE recurso = 'facturacion.glosa' AND recurso_id = $1`,
      [ok.body.id],
    );
    expect(b.n).toBe(1);
  });

  it('no anula un comprobante con glosas abiertas', async () => {
    const id = await emitir();
    await request(app.getHttpServer())
      .post('/facturacion/glosas')
      .set('Cookie', cookieCajero)
      .send({ comprobanteId: id, motivo: 'Observación abierta del financiador', monto: 10 })
      .expect(201);
    const r = await request(app.getHttpServer())
      .post(`/facturacion/comprobantes/${id}/anular`)
      .set('Cookie', cookieCajero)
      .send({ motivo: 'Error en el convenio aplicado' })
      .expect(409);
    expect(r.body.message).toMatch(/glosas abiertas/);

    // Al resolver la glosa ya se puede anular
    const [g] = await dataSource.query(
      `SELECT id FROM facturacion.glosa WHERE comprobante_id = $1`,
      [id],
    );
    await request(app.getHttpServer())
      .post(`/facturacion/glosas/${g.id}/resolver`)
      .set('Cookie', cookieCajero)
      .send({ estado: 'otra' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/facturacion/glosas/${g.id}/resolver`)
      .set('Cookie', cookieCajero)
      .send({ estado: 'aceptada' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/facturacion/glosas/${g.id}/resolver`)
      .set('Cookie', cookieCajero)
      .send({ estado: 'subsanada' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/facturacion/comprobantes/${id}/anular`)
      .set('Cookie', cookieCajero)
      .send({ motivo: 'Error en el convenio aplicado' })
      .expect(201);
  });

  it('anula con motivo, deja estado anulado + bitácora, y no permite anular dos veces', async () => {
    const id = await emitir();
    await request(app.getHttpServer())
      .post(`/facturacion/comprobantes/${id}/anular`)
      .set('Cookie', cookieCajero)
      .send({ motivo: 'corto' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/facturacion/comprobantes/${id}/anular`)
      .set('Cookie', cookieCajero)
      .send({ motivo: 'Error en el convenio aplicado al paciente' })
      .expect(201);
    const [c] = await dataSource.query(`SELECT estado FROM facturacion.comprobante WHERE id = $1`, [id]);
    expect(c.estado).toBe('anulado');
    const [b] = await dataSource.query(
      `SELECT accion, detalle->>'motivo' AS motivo FROM auditoria.bitacora
        WHERE recurso = 'facturacion.comprobante' AND recurso_id = $1 AND accion = 'ANULACION'`,
      [id],
    );
    expect(b.motivo).toMatch(/convenio aplicado/);
    await request(app.getHttpServer())
      .post(`/facturacion/comprobantes/${id}/anular`)
      .set('Cookie', cookieCajero)
      .send({ motivo: 'Error en el convenio aplicado al paciente' })
      .expect(409);
    await request(app.getHttpServer())
      .post('/facturacion/glosas')
      .set('Cookie', cookieCajero)
      .send({ comprobanteId: id, motivo: 'Glosa sobre comprobante anulado', monto: 5 })
      .expect(409);
  });

  it('rechaza la muestra de un ítem pendiente y la cola lo marca para nueva toma', async () => {
    const [item] = await dataSource.query(
      `SELECT oi.id FROM laboratorio.orden_item oi
         LEFT JOIN laboratorio.resultado r ON r.orden_item_id = oi.id
        WHERE r.id IS NULL LIMIT 1`,
    );
    await request(app.getHttpServer())
      .post(`/laboratorio/ordenes/${item.id}/rechazo`)
      .set('Cookie', cookieAdmin)
      .send({ motivo: '' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/laboratorio/ordenes/${item.id}/rechazo`)
      .set('Cookie', cookieAdmin)
      .send({ motivo: 'Muestra hemolizada' })
      .expect(201);
    const cola = await request(app.getHttpServer())
      .get('/laboratorio/ordenes')
      .set('Cookie', cookieAdmin)
      .expect(200);
    const fila = cola.body.find((o: { ordenItemId: string }) => o.ordenItemId === item.id);
    expect(fila.rechazo).toMatchObject({ motivo: 'Muestra hemolizada' });
    expect(fila.estado).not.toBe('validado');
  });

  it('no rechaza la muestra de un examen que ya tiene resultado', async () => {
    const [item] = await dataSource.query(
      `SELECT orden_item_id AS id FROM laboratorio.resultado LIMIT 1`,
    );
    await request(app.getHttpServer())
      .post(`/laboratorio/ordenes/${item.id}/rechazo`)
      .set('Cookie', cookieAdmin)
      .send({ motivo: 'Muestra hemolizada' })
      .expect(409);
  });
});
