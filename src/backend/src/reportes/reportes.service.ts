import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Periodo AAAA-MM (mes calendario). */
const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Tope para que un rango absurdo no recorra años de datos. */
const MAX_MESES = 24;

export interface Periodo {
  desde: string; // primer día del mes inicial (AAAA-MM-01)
  hasta: string; // primer día del mes siguiente al final (exclusivo)
  mesDesde: string; // AAAA-MM
  mesHasta: string; // AAAA-MM (inclusive)
}

export interface ResumenGerencial {
  periodo: { desde: string; hasta: string };
  kpis: {
    citasProgramadas: number;
    inasistencias: number;
    pctInasistencia: number | null;
    esperaPromedioMin: number | null;
    totalFacturado: number;
    totalCopagos: number;
  };
  inasistencia: Array<{
    mes: string;
    citasProgramadas: number;
    inasistencias: number;
    pctInasistencia: number;
  }>;
  tiempoEspera: Array<{
    mes: string;
    especialidad: string;
    atenciones: number;
    esperaPromMin: number;
  }>;
  ocupacion: Array<{
    consultorio: string;
    dias: number;
    citas: number;
    horasReservadas: number;
  }>;
  ingresos: Array<{
    mes: string;
    convenio: string;
    facturado: number;
    copagos: number;
  }>;
}

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
/**
 * El SQL ya devuelve el mes como texto 'AAAA-MM' (to_char). No se usa un Date:
 * el driver `pg` convierte una columna `date` a medianoche LOCAL y pasarla por
 * toISOString() (UTC) corría el mes hacia atrás en servidores al este de UTC.
 */
const mesIso = (v: unknown): string => String(v).slice(0, 7);

/** Convierte `desde`/`hasta` (AAAA-MM) en un rango semiabierto [desde, hasta). */
export function resolverPeriodo(
  desde?: string,
  hasta?: string,
  hoy: Date = new Date(),
): Periodo {
  const mesActual = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
  const d = desde?.trim() || mesActual;
  const h = hasta?.trim() || d;
  if (!PERIODO.test(d) || !PERIODO.test(h)) {
    throw new BadRequestException('El periodo debe tener el formato AAAA-MM.');
  }
  if (d > h) {
    throw new BadRequestException('El mes inicial no puede ser posterior al final.');
  }
  const [ya, ma] = d.split('-').map(Number);
  const [yb, mb] = h.split('-').map(Number);
  const meses = (yb - ya) * 12 + (mb - ma) + 1;
  if (meses > MAX_MESES) {
    throw new BadRequestException(`El periodo no puede superar ${MAX_MESES} meses.`);
  }
  const siguiente = mb === 12 ? `${yb + 1}-01` : `${yb}-${String(mb + 1).padStart(2, '0')}`;
  return { desde: `${d}-01`, hasta: `${siguiente}-01`, mesDesde: d, mesHasta: h };
}

/**
 * HU12 (RF10) · Reportes gerenciales de solo lectura sobre las vistas
 * `reportes.*` (ADR-02: el único módulo que lee de otros esquemas).
 */
@Injectable()
export class ReportesService {
  constructor(private readonly dataSource: DataSource) {}

  async resumen(desde?: string, hasta?: string): Promise<ResumenGerencial> {
    const p = resolverPeriodo(desde, hasta);
    const rango = [p.desde, p.hasta];

    const [inasistencia, espera, ocupacion, ingresos] = await Promise.all([
      this.dataSource.query(
        `SELECT to_char(mes, 'YYYY-MM') AS mes, citas_programadas, inasistencias, pct_inasistencia
           FROM reportes.v_inasistencia_mensual
          WHERE mes >= $1::date AND mes < $2::date
          ORDER BY mes`,
        rango,
      ),
      this.dataSource.query(
        `SELECT to_char(mes, 'YYYY-MM') AS mes, especialidad, atenciones, espera_prom_min
           FROM reportes.v_tiempo_espera
          WHERE mes >= $1::date AND mes < $2::date
          ORDER BY mes, especialidad`,
        rango,
      ),
      this.dataSource.query(
        `SELECT consultorio,
                count(DISTINCT dia)::int    AS dias,
                sum(citas)::int             AS citas,
                sum(minutos_reservados)::int AS minutos
           FROM reportes.v_ocupacion_consultorio
          WHERE dia >= $1::date AND dia < $2::date
          GROUP BY consultorio
          ORDER BY consultorio`,
        rango,
      ),
      this.dataSource.query(
        `SELECT to_char(mes, 'YYYY-MM') AS mes, convenio, facturado, copagos
           FROM reportes.v_ingresos_mensual
          WHERE mes >= $1::date AND mes < $2::date
          ORDER BY mes, convenio`,
        rango,
      ),
    ]);

    const filasInasistencia = (inasistencia as Record<string, unknown>[]).map((r) => ({
      mes: mesIso(r.mes),
      citasProgramadas: num(r.citas_programadas),
      inasistencias: num(r.inasistencias),
      pctInasistencia: num(r.pct_inasistencia),
    }));
    const filasEspera = (espera as Record<string, unknown>[]).map((r) => ({
      mes: mesIso(r.mes),
      especialidad: String(r.especialidad),
      atenciones: num(r.atenciones),
      esperaPromMin: num(r.espera_prom_min),
    }));
    const filasOcupacion = (ocupacion as Record<string, unknown>[]).map((r) => ({
      consultorio: String(r.consultorio),
      dias: num(r.dias),
      citas: num(r.citas),
      horasReservadas: Math.round((num(r.minutos) / 60) * 10) / 10,
    }));
    const filasIngresos = (ingresos as Record<string, unknown>[]).map((r) => ({
      mes: mesIso(r.mes),
      convenio: String(r.convenio),
      facturado: num(r.facturado),
      copagos: num(r.copagos),
    }));

    const citasProgramadas = filasInasistencia.reduce((s, r) => s + r.citasProgramadas, 0);
    const inasistencias = filasInasistencia.reduce((s, r) => s + r.inasistencias, 0);
    const atenciones = filasEspera.reduce((s, r) => s + r.atenciones, 0);
    // Promedio ponderado por número de atenciones, no promedio de promedios.
    const esperaPonderada = filasEspera.reduce((s, r) => s + r.esperaPromMin * r.atenciones, 0);
    const redondear2 = (n: number) => Math.round(n * 100) / 100;

    return {
      periodo: { desde: p.mesDesde, hasta: p.mesHasta },
      kpis: {
        citasProgramadas,
        inasistencias,
        pctInasistencia:
          citasProgramadas > 0 ? Math.round((1000 * inasistencias) / citasProgramadas) / 10 : null,
        esperaPromedioMin: atenciones > 0 ? Math.round((10 * esperaPonderada) / atenciones) / 10 : null,
        totalFacturado: redondear2(filasIngresos.reduce((s, r) => s + r.facturado, 0)),
        totalCopagos: redondear2(filasIngresos.reduce((s, r) => s + r.copagos, 0)),
      },
      inasistencia: filasInasistencia,
      tiempoEspera: filasEspera,
      ocupacion: filasOcupacion,
      ingresos: filasIngresos,
    };
  }
}
