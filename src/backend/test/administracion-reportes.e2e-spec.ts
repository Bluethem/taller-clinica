import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, loginComo } from './helpers.js';

/**
 * Pantallas de administrador (usuarios + bitácora) y de gerencia
 * (HU12 reportes) contra PostgreSQL real. Solo datos ficticios.
 */
describe('Administración de usuarios y reportes gerenciales', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let cookieAdmin: string;
  let cookieGerencia: string;
  let cookieCajero: string;
  const sufijo = String(Date.now()).slice(-6);
  const username = `e2e.u${sufijo}`;

  beforeAll(async () => {
    app = await crearApp();
    dataSource = app.get(DataSource);
    [cookieAdmin, cookieGerencia, cookieCajero] = await Promise.all([
      loginComo(app, 'scampos'),
      loginComo(app, 'rluna'),
      loginComo(app, 'evargas'),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /reportes/resumen', () => {
    it('gerencia ve los indicadores del periodo', async () => {
      const r = await request(app.getHttpServer())
        .get('/reportes/resumen?desde=2026-09&hasta=2026-12')
        .set('Cookie', cookieGerencia)
        .expect(200);
      expect(r.body.periodo).toEqual({ desde: '2026-09', hasta: '2026-12' });
      expect(r.body.kpis.citasProgramadas).toBeGreaterThan(0);
      expect(r.body.kpis.totalFacturado).toBeGreaterThan(0);
      expect(Array.isArray(r.body.ocupacion)).toBe(true);
      // Regresión: con TZ al este de UTC los meses salían corridos (2026-09 → 2026-08).
      const meses: string[] = [...r.body.inasistencia, ...r.body.tiempoEspera, ...r.body.ingresos].map(
        (f: { mes: string }) => f.mes,
      );
      expect(meses.length).toBeGreaterThan(0);
      for (const mes of meses) {
        expect(mes).toMatch(/^\d{4}-\d{2}$/);
        expect(mes >= '2026-09' && mes <= '2026-12').toBe(true);
      }
    });

    it('administrador también puede verlos', async () => {
      await request(app.getHttpServer())
        .get('/reportes/resumen?desde=2026-10&hasta=2026-10')
        .set('Cookie', cookieAdmin)
        .expect(200);
    });

    it('cajero → 403; periodo inválido → 400; sin sesión → 401', async () => {
      await request(app.getHttpServer()).get('/reportes/resumen').set('Cookie', cookieCajero).expect(403);
      await request(app.getHttpServer())
        .get('/reportes/resumen?desde=2026-13')
        .set('Cookie', cookieGerencia)
        .expect(400);
      await request(app.getHttpServer()).get('/reportes/resumen').expect(401);
    });
  });

  describe('/usuarios', () => {
    let nuevoId: string;

    it('gerencia no puede gestionar usuarios', async () => {
      await request(app.getHttpServer()).get('/usuarios').set('Cookie', cookieGerencia).expect(403);
    });

    it('el administrador lista usuarios y roles', async () => {
      const usuarios = await request(app.getHttpServer()).get('/usuarios').set('Cookie', cookieAdmin).expect(200);
      expect(usuarios.body.some((u: { username: string }) => u.username === 'scampos')).toBe(true);
      expect(JSON.stringify(usuarios.body)).not.toMatch(/argon2/);
      const roles = await request(app.getHttpServer()).get('/usuarios/roles').set('Cookie', cookieAdmin).expect(200);
      expect(roles.body.map((r: { nombre: string }) => r.nombre)).toContain('gerencia');
    });

    it('crea un usuario que luego puede iniciar sesión; repetirlo da 409', async () => {
      const alta = {
        username,
        nombres: 'Prueba',
        apellidos: 'E2E Ficticia',
        email: `${username}@example.pe`,
        rol: 'cajero',
        password: 'password1234',
      };
      const r = await request(app.getHttpServer()).post('/usuarios').set('Cookie', cookieAdmin).send(alta).expect(201);
      nuevoId = r.body.id;
      expect(r.body).toMatchObject({ username, rol: 'cajero', activo: true });
      await loginComo(app, username);
      await request(app.getHttpServer()).post('/usuarios').set('Cookie', cookieAdmin).send(alta).expect(409);

      const [bitacora] = await dataSource.query(
        `SELECT u.username FROM auditoria.bitacora b JOIN seguridad.usuario u ON u.id = b.usuario_id
          WHERE b.recurso = 'seguridad.usuario' AND b.recurso_id = $1 ORDER BY b.id DESC LIMIT 1`,
        [nuevoId],
      );
      expect(bitacora.username).toBe('scampos');
    });

    it('cambiar el rol y desactivar; un usuario inactivo ya no inicia sesión', async () => {
      const r = await request(app.getHttpServer())
        .patch(`/usuarios/${nuevoId}`)
        .set('Cookie', cookieAdmin)
        .send({ rol: 'gerencia', activo: false })
        .expect(200);
      expect(r.body).toMatchObject({ rol: 'gerencia', activo: false });
      await request(app.getHttpServer())
        .post('/seguridad/login')
        .send({ username, password: 'password1234' })
        .expect(401);
    });

    it('el administrador no puede desactivarse a sí mismo', async () => {
      const [{ id }] = await dataSource.query(`SELECT id FROM seguridad.usuario WHERE username = 'scampos'`);
      await request(app.getHttpServer())
        .patch(`/usuarios/${id}`)
        .set('Cookie', cookieAdmin)
        .send({ activo: false })
        .expect(403);
    });
  });

  describe('GET /auditoria/recientes', () => {
    it('el administrador ve la bitácora general filtrada por acción', async () => {
      const r = await request(app.getHttpServer())
        .get('/auditoria/recientes?accion=LOGIN&limite=5')
        .set('Cookie', cookieAdmin)
        .expect(200);
      expect(r.body.length).toBeGreaterThan(0);
      expect(r.body.length).toBeLessThanOrEqual(5);
      expect(r.body.every((e: { accion: string }) => e.accion === 'LOGIN')).toBe(true);
    });

    it('acción inválida → 400; gerencia → 403', async () => {
      await request(app.getHttpServer()).get('/auditoria/recientes?accion=BORRAR').set('Cookie', cookieAdmin).expect(400);
      await request(app.getHttpServer()).get('/auditoria/recientes').set('Cookie', cookieGerencia).expect(403);
    });
  });
});
