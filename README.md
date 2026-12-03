# SIGC – Clínica San Rafael S.A.C.

![CI](https://github.com/Bluethem/taller-clinica/actions/workflows/ci.yml/badge.svg)


Sistema de Información Clínico-Administrativo para la Clínica San Rafael (San Borja, Lima). Centraliza historias clínicas, agenda y citas, laboratorio, facturación por convenio y reportes gerenciales, reemplazando el manejo actual en papel/Excel y la agenda telefónica.

> **Curso:** SW705 · Taller de Ingeniería de Software I · Universidad Nacional de Ingeniería (FIIS-UNI)
> **Equipo C:** David Luza Ccorimanya · Romel Rodrigo Chumpitaz Flores · Henry Javier Medina Malpartida
> **Docente:** Mg. Ing. José Carlos García La Riva

---

## Problema que resuelve

- Historias clínicas en papel/Excel separadas por especialidad (riesgo de errores de medicación).
- Agenda telefónica saturada con ~18 % de inasistencia y citas duplicadas.
- Resultados de laboratorio en papel, con hasta 48 h de demora.
- Reconciliación manual con 5 EPS/aseguradoras y glosas por errores de tarifa.
- Sin reportes consolidados de ocupación, tiempos de espera e inasistencia.

## Módulos

| Módulo | Descripción | Sprint |
| --- | --- | --- |
| Seguridad y Auditoría | Login, sesión (cierre a los 10 min), RBAC y bitácora de solo anexado (Ley N.° 29733) | 1 |
| M1 · Historia clínica electrónica | Pacientes, antecedentes, consultas con CIE-10, indicaciones, recetas y anulación con motivo | 1–2 |
| M2 · Agenda y citas | Citas sin doble reserva, reprogramación, recordatorios por correo/SMS | 1 |
| M3 · Laboratorio e imágenes | Órdenes y resultados digitales | 2 |
| M4 · Facturación y convenios | Tarifario por convenio, comprobantes, copagos y glosas | 2 |
| M5 · Reportes gerenciales | Ocupación, tiempos de espera, inasistencia e ingresos | 2 |
| M6 · Portal del paciente | Deseable, sujeto a avance | – |

## Arquitectura

**Monolito modular**: un solo despliegue, un módulo por contexto de negocio y un esquema de PostgreSQL por módulo.

- **Integridad:** restricción `EXCLUDE` en la BD para evitar citas solapadas; HCE y bitácora de solo anexado (sin `DELETE`/`UPDATE`).
- **Comunicación entre módulos:** API pública en proceso + eventos con patrón *transactional outbox*.
- **Frontend:** Next.js solo como capa de presentación; toda la lógica vive en la API.

| Capa | Tecnología |
| --- | --- |
| Backend | Node.js LTS, NestJS, TypeScript, TypeORM |
| Frontend | Next.js (App Router), TypeScript |
| Base de datos | PostgreSQL 18 (`btree_gist`) |
| Seguridad | Passport, `express-session`, `connect-pg-simple`, Argon2id |
| Despliegue | Docker Compose, Caddy (TLS), VPS + respaldos externos |
| CI/CD | GitHub Actions |
| Pruebas | Jest, Supertest, Testcontainers, k6, Playwright |

## Estructura del repositorio

```
.
├── README.md          # Este archivo
└── src/
    ├── README.md      # Guía del código fuente
    ├── backend/       # API NestJS (monolito modular)
    └── frontend/      # Aplicación web Next.js
```

Ver [`src/README.md`](src/README.md) para el detalle del código.

## Requisitos previos

- Node.js LTS y pnpm
- Docker y Docker Compose
- PostgreSQL 18 (o el contenedor `postgres:18` del entorno de desarrollo)

## Puesta en marcha (desarrollo)

```bash
# 1. Clonar
git clone <url-del-repositorio>
cd <carpeta-del-repositorio>

# 2. Variables de entorno
cp .env.example .env
cp src/backend/.env.example src/backend/.env
cp src/frontend/.env.example src/frontend/.env

# 3. Base de datos, seed (schema + datos ficticios) y API
docker compose up --build

# 4. Frontend (fuera de Docker)
pnpm --dir src/frontend install
pnpm --dir src/frontend dev
```

- API: `http://localhost:3001`
- Frontend: `http://localhost:3000` (puerto del app Next.js)
- Si un PostgreSQL local ya ocupa el puerto 5432, define `POSTGRES_PORT` en `.env` (por defecto `5432`) para el puerto publicado en el host.

**Credenciales de demo:** usuario `dramos` / contraseña `password1234`. Todos los
usuarios creados por el seed comparten esta contraseña, exclusivamente para el
entorno de desarrollo.

Para que el frontend envíe la sesión correctamente, configura
`NEXT_PUBLIC_API_URL=http://localhost:3001` en el frontend y
`CORS_ORIGIN=http://localhost:3000` en la API. La sesión se transporta en la
cookie HTTP-only `sigc.sid` y expira tras 10 minutos de inactividad.

**Seed:** corre al levantar Compose. Si el schema `seguridad` ya existe, no reaplica datos (idempotente).

**Reset de BD de desarrollo:**

```bash
docker compose down -v
docker compose up --build
```

**Re-ejecutar el job de seed a mano** (no-op si ya migrado):

```bash
docker compose run --rm seed
```

### Linux, Windows y macOS

- **pnpm 12** (`packageManager` en cada `package.json`): `corepack enable` y luego `pnpm install` en `src/backend` y `src/frontend`. Con un corepack antiguo que no reconozca pnpm 12, usa `npm i -g pnpm@12`.
- `pnpm-workspace.yaml` declara `supportedArchitectures`, de modo que `pnpm install` descarga los binarios nativos (rolldown, oxlint, swc, lightningcss) de **Linux, Windows y macOS (x64/arm64)**. Un mismo `node_modules` funciona en cualquiera de ellos, por ejemplo en un disco compartido entre sistemas. Si algo falla con "Cannot find native binding", reinstala con `pnpm install`.
- `.gitattributes` fija los fines de línea en **LF** para todo el repositorio, sin importar `core.autocrlf`. Editar desde Windows ya no genera diffs de miles de líneas.
- Las pruebas del backend: `pnpm --dir src/backend test` (unitarias) y, con la BD levantada, `pnpm --dir src/backend test:e2e` (requiere `DATABASE_URL` y `SESSION_SECRET` en `src/backend/.env`).

## Reglas del proyecto

- **Datos ficticios:** pruebas y demos nunca usan datos reales de pacientes.
- **Fronteras entre módulos:** un módulo no importa el interior de otro; se verifica con `dependency-cruiser` en CI.
- **Definición de Hecho:** PR aprobado, pruebas en verde (≥ 70 % de cobertura del código nuevo), endpoints en OpenAPI, migraciones versionadas y operaciones sobre datos del paciente auditadas.

## Planificación

Scrum con Sprints de 3 semanas. **Sprint 1 (26/10 – 13/11/2026):** HU10 inicio de sesión y roles, HU06 registro de pacientes, HU01 citas sin duplicados y HU11 bitácora de auditoría.

## Exclusiones del alcance

- Integración en tiempo real con EPS/aseguradoras (se usan archivos planos).
- Hospitalización y cirugía ambulatoria.
- Migración masiva de historias clínicas en papel.

## Licencia

Proyecto académico. Uso educativo.
