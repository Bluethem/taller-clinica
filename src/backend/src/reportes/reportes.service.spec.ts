import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ReportesService, resolverPeriodo } from './reportes.service.js';

describe('resolverPeriodo (HU12)', () => {
  const hoy = new Date(2026, 11, 3); // 3 dic 2026

  it('sin parámetros usa el mes actual', () => {
    expect(resolverPeriodo(undefined, undefined, hoy)).toEqual({
      desde: '2026-12-01',
      hasta: '2027-01-01',
      mesDesde: '2026-12',
      mesHasta: '2026-12',
    });
  });

  it('el fin es exclusivo: el mes siguiente al último', () => {
    expect(resolverPeriodo('2026-09', '2026-11', hoy).hasta).toBe('2026-12-01');
  });

  it.each([
    ['2026-13', '2026-13'],
    ['2026-1', '2026-02'],
    ['abc', undefined],
  ])('rechaza un formato inválido (%s → %s)', (d, h) => {
    expect(() => resolverPeriodo(d, h, hoy)).toThrow(BadRequestException);
  });

  it('rechaza un inicio posterior al fin', () => {
    expect(() => resolverPeriodo('2026-11', '2026-09', hoy)).toThrow(/posterior/);
  });

  it('rechaza rangos de más de 24 meses', () => {
    expect(() => resolverPeriodo('2024-01', '2026-01', hoy)).toThrow(/24 meses/);
    expect(() => resolverPeriodo('2024-02', '2026-01', hoy)).not.toThrow();
  });
});

describe('ReportesService.resumen', () => {
  it('calcula los KPI con promedio de espera ponderado por atenciones', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('v_inasistencia_mensual'))
        return [
          { mes: '2026-09', citas_programadas: '4', inasistencias: '0', pct_inasistencia: '0.0' },
          { mes: '2026-10', citas_programadas: '6', inasistencias: '1', pct_inasistencia: '16.7' },
        ];
      if (sql.includes('v_tiempo_espera'))
        return [
          { mes: '2026-09', especialidad: 'Cardiología', atenciones: '1', espera_prom_min: '10.0' },
          { mes: '2026-09', especialidad: 'Pediatría', atenciones: '3', espera_prom_min: '20.0' },
        ];
      if (sql.includes('v_ocupacion_consultorio'))
        return [{ consultorio: 'C-101', dias: 2, citas: 3, minutos: 90 }];
      return [{ mes: '2026-09', convenio: 'Particular', facturado: '120.00', copagos: '120.00' }];
    });

    const r = await new ReportesService({ query } as never).resumen('2026-09', '2026-10');

    expect(r.periodo).toEqual({ desde: '2026-09', hasta: '2026-10' });
    expect(r.kpis).toEqual({
      citasProgramadas: 10,
      inasistencias: 1,
      pctInasistencia: 10,
      esperaPromedioMin: 17.5, // (10·1 + 20·3) / 4
      totalFacturado: 120,
      totalCopagos: 120,
    });
    expect(r.ocupacion[0]).toEqual({ consultorio: 'C-101', dias: 2, citas: 3, horasReservadas: 1.5 });
    expect(r.inasistencia[1].mes).toBe('2026-10');
    // Todas las consultas leen solo del esquema reportes y filtran por el rango.
    for (const [sql, params] of query.mock.calls as unknown as Array<[string, unknown[]]>) {
      expect(sql).toMatch(/FROM reportes\./);
      expect(params).toEqual(['2026-09-01', '2026-11-01']);
      // El mes sale como texto desde la BD (to_char): ningún Date pasa por la zona horaria.
      if (!sql.includes('v_ocupacion_consultorio')) {
        expect(sql).toContain("to_char(mes, 'YYYY-MM') AS mes");
      }
    }
  });

  it('sin datos devuelve KPI nulos en lugar de dividir por cero', async () => {
    const r = await new ReportesService({ query: vi.fn().mockResolvedValue([]) } as never).resumen(
      '2020-01',
      '2020-01',
    );
    expect(r.kpis.pctInasistencia).toBeNull();
    expect(r.kpis.esperaPromedioMin).toBeNull();
    expect(r.kpis.totalFacturado).toBe(0);
  });
});
