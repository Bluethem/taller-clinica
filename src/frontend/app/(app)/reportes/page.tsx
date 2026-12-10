"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/auth-context";
import { apiFetch, mensajeError } from "../../lib/api";
import { useAvisos } from "../../components/avisos";
import { exportarPdf, exportarSvg, fmtMes, soles, type ReporteExportable } from "./exportar";

type Resumen = ReporteExportable;

function mesRelativo(delta: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function Tile({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon: string }) {
  return (
    <div className="rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-space-md flex flex-col gap-1">
      <div className="flex items-center gap-space-xs text-on-surface-variant">
        <span className="material-symbols-outlined text-[18px]">{icon}</span>
        <span className="font-label-md text-label-md">{label}</span>
      </div>
      <span className="font-headline-md text-headline-md text-on-surface font-bold">{value}</span>
      {hint && <span className="font-caption text-caption text-on-surface-variant">{hint}</span>}
    </div>
  );
}

/** Barra de magnitud de una sola serie (un tono); el valor va siempre en texto al lado. */
function Barra({ valor, max, titulo }: { valor: number; max: number; titulo: string }) {
  const pct = max > 0 ? Math.max(2, (valor / max) * 100) : 0;
  return (
    <div className="h-2.5 w-full min-w-[80px] rounded bg-surface-container" title={titulo}>
      <div className="h-full rounded bg-primary" style={{ width: `${pct}%` }} />
    </div>
  );
}

function Panel({ titulo, icono, children }: { titulo: string; icono: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-space-md flex flex-col gap-space-sm">
      <h2 className="font-headline-sm text-headline-sm font-bold flex items-center gap-space-xs">
        <span className="material-symbols-outlined text-primary">{icono}</span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

const Vacio = () => (
  <p className="font-body-md text-body-md text-on-surface-variant py-space-sm">Sin datos en el periodo.</p>
);

const th = "text-left font-label-md text-label-md text-on-surface-variant py-2 pr-space-sm";
const td = "py-2 pr-space-sm font-body-md text-body-md text-on-surface";

export default function ReportesPage() {
  const { user } = useAuth();
  // app-shell mantiene montadas las páginas aunque estén ocultas: solo se
  // consulta si el rol tiene acceso (evita peticiones con 403).
  const puedeVer = user?.rol === "gerencia" || user?.rol === "administrador";
  const [desde, setDesde] = useState(mesRelativo(-3));
  const [hasta, setHasta] = useState(mesRelativo(0));
  const [datos, setDatos] = useState<Resumen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [exportando, setExportando] = useState<"pdf" | "svg" | null>(null);
  const { avisar } = useAvisos();

  const exportar = async (formato: "pdf" | "svg") => {
    if (!datos) return;
    setExportando(formato);
    try {
      if (formato === "pdf") await exportarPdf(datos);
      else exportarSvg(datos);
      avisar("exito", "Reporte exportado", `Se descargó el reporte en ${formato.toUpperCase()}.`);
    } catch (e) {
      avisar("error", "No se pudo exportar", e instanceof Error ? e.message : "Intente de nuevo.");
    } finally {
      setExportando(null);
    }
  };

  const consultar = useCallback(async (d: string, h: string) => {
    setCargando(true);
    setError(null);
    try {
      const qs = `?desde=${encodeURIComponent(d)}&hasta=${encodeURIComponent(h)}`;
      const r = await apiFetch(`/reportes-api/resumen${qs}`);
      if (!r.ok) {
        setDatos(null);
        setError(await mensajeError(r));
        return;
      }
      setDatos(await r.json());
    } catch {
      setDatos(null);
      setError("No se pudo conectar con el servidor.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (puedeVer) consultar(mesRelativo(-3), mesRelativo(0));
  }, [puedeVer, consultar]);

  const k = datos?.kpis;
  const maxOcup = Math.max(0, ...(datos?.ocupacion ?? []).map((o) => o.horasReservadas));
  const maxEspera = Math.max(0, ...(datos?.tiempoEspera ?? []).map((t) => t.esperaPromMin));
  const maxIngreso = Math.max(0, ...(datos?.ingresos ?? []).map((i) => i.facturado));

  return (
    <main className="w-full max-w-[1600px] mx-auto px-gutter-desktop py-space-md flex flex-col gap-space-lg">
      <section className="flex flex-wrap items-end justify-between gap-space-md">
        <div>
          <h1 className="font-headline-md text-headline-md text-on-surface">Reportes gerenciales</h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Ocupación de consultorios, inasistencia, tiempos de espera e ingresos por convenio (HU12 · solo lectura).
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-space-sm"
          onSubmit={(e) => {
            e.preventDefault();
            consultar(desde, hasta);
          }}
        >
          <label className="flex flex-col gap-1 font-label-md text-label-md text-on-surface-variant">
            Desde
            <input
              data-testid="reportes-desde"
              type="month"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
              className="min-h-[44px] px-space-sm rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface"
              required
            />
          </label>
          <label className="flex flex-col gap-1 font-label-md text-label-md text-on-surface-variant">
            Hasta
            <input
              data-testid="reportes-hasta"
              type="month"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
              className="min-h-[44px] px-space-sm rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface"
              required
            />
          </label>
          <button
            data-testid="reportes-consultar"
            type="submit"
            disabled={cargando}
            className="min-h-[44px] px-space-md rounded-lg bg-primary text-on-primary font-label-md text-label-md flex items-center gap-space-xs disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]">search</span>
            {cargando ? "Consultando…" : "Consultar"}
          </button>
          <div className="flex items-end gap-space-xs" role="group" aria-label="Exportar reporte">
            <button
              data-testid="reportes-exportar-pdf"
              type="button"
              onClick={() => exportar("pdf")}
              disabled={!datos || cargando || exportando !== null}
              title={datos ? "Descargar el reporte del periodo en PDF" : "Consulte un periodo para exportar"}
              className="min-h-[44px] px-space-md rounded-lg border border-primary text-primary bg-surface-container-lowest font-label-md text-label-md flex items-center gap-space-xs hover:bg-primary/5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
              {exportando === "pdf" ? "Generando…" : "Exportar PDF"}
            </button>
            <button
              data-testid="reportes-exportar-svg"
              type="button"
              onClick={() => exportar("svg")}
              disabled={!datos || cargando || exportando !== null}
              title={datos ? "Descargar el reporte del periodo en SVG" : "Consulte un periodo para exportar"}
              className="min-h-[44px] px-space-md rounded-lg border border-primary text-primary bg-surface-container-lowest font-label-md text-label-md flex items-center gap-space-xs hover:bg-primary/5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[18px]">image</span>
              {exportando === "svg" ? "Generando…" : "Exportar SVG"}
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div
          data-testid="reportes-error"
          role="alert"
          className="rounded-lg border border-error/40 bg-error-container/40 text-on-surface px-space-md py-space-sm flex items-center gap-space-xs"
        >
          <span className="material-symbols-outlined text-error">error</span>
          {error}
        </div>
      )}

      {k && datos && (
        <>
          <p className="font-caption text-caption text-on-surface-variant -mt-space-md">
            Periodo: {fmtMes(datos.periodo.desde)} – {fmtMes(datos.periodo.hasta)}
          </p>
          <section data-testid="reportes-kpis" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-space-md">
            <Tile icon="event" label="Citas programadas" value={String(k.citasProgramadas)} hint="Sin contar canceladas" />
            <Tile
              icon="event_busy"
              label="Inasistencia"
              value={k.pctInasistencia === null ? "—" : `${k.pctInasistencia.toFixed(1)} %`}
              hint={`${k.inasistencias} ${k.inasistencias === 1 ? "inasistencia" : "inasistencias"}`}
            />
            <Tile
              icon="hourglass_top"
              label="Espera promedio"
              value={k.esperaPromedioMin === null ? "—" : `${k.esperaPromedioMin.toFixed(1)} min`}
              hint="De la llegada al inicio de la atención"
            />
            <Tile icon="payments" label="Facturado" value={soles(k.totalFacturado)} hint={`Copagos ${soles(k.totalCopagos)}`} />
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-space-md">
            <Panel titulo="Ocupación de consultorios" icono="meeting_room">
              {datos.ocupacion.length === 0 ? (
                <Vacio />
              ) : (
                <table className="w-full" data-testid="tabla-ocupacion">
                  <thead>
                    <tr className="border-b border-outline-variant/40">
                      <th className={th}>Consultorio</th>
                      <th className={th}>Días con citas</th>
                      <th className={th}>Citas</th>
                      <th className={`${th} w-1/3`}>Horas reservadas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.ocupacion.map((o) => (
                      <tr key={o.consultorio} className="border-b border-outline-variant/20 last:border-0">
                        <td className={`${td} font-semibold`}>{o.consultorio}</td>
                        <td className={td}>{o.dias}</td>
                        <td className={td}>{o.citas}</td>
                        <td className={td}>
                          <div className="flex items-center gap-space-sm">
                            <Barra valor={o.horasReservadas} max={maxOcup} titulo={`${o.consultorio}: ${o.horasReservadas} h`} />
                            <span className="tabular-nums whitespace-nowrap min-w-14 text-right">{o.horasReservadas} h</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel titulo="Inasistencia mensual" icono="event_busy">
              {datos.inasistencia.length === 0 ? (
                <Vacio />
              ) : (
                <table className="w-full" data-testid="tabla-inasistencia">
                  <thead>
                    <tr className="border-b border-outline-variant/40">
                      <th className={th}>Mes</th>
                      <th className={th}>Citas</th>
                      <th className={th}>Inasistencias</th>
                      <th className={`${th} w-1/3`}>% inasistencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.inasistencia.map((i) => (
                      <tr key={i.mes} className="border-b border-outline-variant/20 last:border-0">
                        <td className={`${td} capitalize`}>{fmtMes(i.mes)}</td>
                        <td className={td}>{i.citasProgramadas}</td>
                        <td className={td}>{i.inasistencias}</td>
                        <td className={td}>
                          <div className="flex items-center gap-space-sm">
                            <Barra valor={i.pctInasistencia} max={100} titulo={`${fmtMes(i.mes)}: ${i.pctInasistencia} %`} />
                            <span className="tabular-nums whitespace-nowrap min-w-14 text-right">{i.pctInasistencia.toFixed(1)} %</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel titulo="Tiempo de espera por especialidad" icono="hourglass_top">
              {datos.tiempoEspera.length === 0 ? (
                <Vacio />
              ) : (
                <table className="w-full" data-testid="tabla-espera">
                  <thead>
                    <tr className="border-b border-outline-variant/40">
                      <th className={th}>Mes</th>
                      <th className={th}>Especialidad</th>
                      <th className={th}>Atenciones</th>
                      <th className={`${th} w-1/3`}>Espera promedio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.tiempoEspera.map((t) => (
                      <tr key={`${t.mes}-${t.especialidad}`} className="border-b border-outline-variant/20 last:border-0">
                        <td className={`${td} capitalize`}>{fmtMes(t.mes)}</td>
                        <td className={td}>{t.especialidad}</td>
                        <td className={td}>{t.atenciones}</td>
                        <td className={td}>
                          <div className="flex items-center gap-space-sm">
                            <Barra valor={t.esperaPromMin} max={maxEspera} titulo={`${t.especialidad}: ${t.esperaPromMin} min`} />
                            <span className="tabular-nums whitespace-nowrap min-w-16 text-right">{t.esperaPromMin.toFixed(1)} min</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel titulo="Ingresos por convenio" icono="payments">
              {datos.ingresos.length === 0 ? (
                <Vacio />
              ) : (
                <table className="w-full" data-testid="tabla-ingresos">
                  <thead>
                    <tr className="border-b border-outline-variant/40">
                      <th className={th}>Mes</th>
                      <th className={th}>Convenio</th>
                      <th className={th}>Copagos</th>
                      <th className={`${th} w-1/3`}>Facturado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.ingresos.map((i) => (
                      <tr key={`${i.mes}-${i.convenio}`} className="border-b border-outline-variant/20 last:border-0">
                        <td className={`${td} capitalize`}>{fmtMes(i.mes)}</td>
                        <td className={td}>{i.convenio}</td>
                        <td className={`${td} tabular-nums`}>{soles(i.copagos)}</td>
                        <td className={td}>
                          <div className="flex items-center gap-space-sm">
                            <Barra valor={i.facturado} max={maxIngreso} titulo={`${i.convenio}: ${soles(i.facturado)}`} />
                            <span className="tabular-nums whitespace-nowrap min-w-24 text-right">{soles(i.facturado)}</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>
        </>
      )}
    </main>
  );
}
