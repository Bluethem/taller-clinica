"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, mensajeError } from "../../lib/api";
import { useAvisos } from "../../components/avisos";

// ── Tipos (espejo de GET /facturacion/liquidacion) ───────────────────────────
interface TarifaItem {
  conceptoId: number;
  codigo: string;
  descripcion: string;
  precioBase: number;
  coberturaEpsPct: number;
  copagoPct: number;
  copagoPaciente: number;
  montoEps: number;
}

interface ConvenioInfo {
  convenioId: number;
  nombre: string;
  tipo: string;
  nroPoliza: string | null;
  copagoPct: number;
}

interface GlosaInfo {
  id: string;
  motivo: string;
  monto: number;
  estado: string;
  registradaEn: string;
}

interface ComprobanteInfo {
  id: string;
  codigo: string;
  tipo: string;
  convenio: string;
  emitidoEn: string;
  totalCopago: number;
  totalEps: number;
  glosas: GlosaInfo[];
}

interface LiquidacionData {
  pacienteId: string;
  pacienteNombre: string;
  pacienteDni: string;
  email: string | null;
  citaId: string | null;
  citaInicio: string | null;
  yaFacturada: boolean;
  comprobante: ComprobanteInfo | null;
  medicoNombre: string | null;
  especialidad: string | null;
  consultorio: string | null;
  convenio: ConvenioInfo;
  convenioPacienteId: number;
  vigenteHasta: string | null;
  items: TarifaItem[];
  sinTarifa: string[];
  totalBruto: number;
  totalCopago: number;
  totalEps: number;
  igv: number;
}

interface AtencionPendiente {
  citaId: string;
  inicio: string;
  pacienteId: string;
  pacienteNombre: string;
  pacienteDni: string;
  medicoNombre: string;
  especialidad: string;
}

interface ComprobanteEmitido {
  comprobanteId: string;
  codigo: string;
  emitidoEn: string;
  citaId: string;
  pacienteId: string;
  pacienteNombre: string;
  pacienteDni: string;
  glosasAbiertas: number;
}

interface Convenio {
  id: number;
  nombre: string;
  tipo: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmt(n: number) {
  return `S/ ${n.toFixed(2)}`;
}

function fechaHora(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("es-PE", {
    timeZone: "America/Lima",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fechaCorta(iso: string | null) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function iniciales(nombre: string) {
  return nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n.charAt(0))
    .join("")
    .toUpperCase();
}

const DETALLE_CONCEPTO: Record<string, string> = {
  CONS: "Atención ambulatoria",
  LAB: "Examen de laboratorio",
  IMG: "Estudio de imágenes",
};

type MetodoPago = "pos" | "yape" | "efectivo";
type TipoComprobante = "boleta" | "factura";

const SERIE: Record<TipoComprobante, string> = { boleta: "B003", factura: "F003" };

function FacturacionContent() {
  // ── Datos del servidor ─────────────────────────────────────────────────────
  const [pendientes, setPendientes] = useState<AtencionPendiente[]>([]);
  const [emitidos, setEmitidos] = useState<ComprobanteEmitido[]>([]);
  const [convenios, setConvenios] = useState<Convenio[]>([]);
  const [liquidacion, setLiquidacion] = useState<LiquidacionData | null>(null);
  const [seleccion, setSeleccion] = useState<{ pacienteId: string; citaId: string } | null>(null);
  const [convenioId, setConvenioId] = useState<number | null>(null);

  const [cargando, setCargando] = useState(false);
  const [cargandoPendientes, setCargandoPendientes] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [emitiendo, setEmitiendo] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [listaAbierta, setListaAbierta] = useState(false);

  // Panel derecho
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("pos");
  const [tipoComp, setTipoComp] = useState<TipoComprobante>("boleta");
  const [referenciaPos, setReferenciaPos] = useState("");

  // Toast de éxito
  const [comprobanteEmitido, setComprobanteEmitido] = useState<{ numero: string; tipo: string } | null>(null);

  const { avisar, confirmar } = useAvisos();

  // Modal glosa (sobre el comprobante emitido)
  const [glosaOpen, setGlosaOpen] = useState(false);
  const [glosaTexto, setGlosaTexto] = useState("");
  const [glosaMonto, setGlosaMonto] = useState("");
  const [guardandoGlosa, setGuardandoGlosa] = useState(false);
  const [anulando, setAnulando] = useState(false);

  const cargarPendientes = useCallback(async () => {
    setCargandoPendientes(true);
    try {
      const [res, resEmitidos] = await Promise.all([
        apiFetch("/facturacion/pendientes"),
        apiFetch("/facturacion/comprobantes"),
      ]);
      if (!res.ok) throw new Error(await mensajeError(res));
      setPendientes(await res.json());
      setEmitidos(resEmitidos.ok ? await resEmitidos.json() : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar las atenciones pendientes.");
    } finally {
      setCargandoPendientes(false);
    }
  }, []);

  useEffect(() => {
    cargarPendientes();
    apiFetch("/facturacion/convenios")
      .then(async (r) => (r.ok ? r.json() : []))
      .then((data: Convenio[]) => setConvenios(Array.isArray(data) ? data : []))
      .catch(() => setConvenios([]));
  }, [cargarPendientes]);

  const cargarLiquidacion = useCallback(
    async (sel: { pacienteId: string; citaId: string }, conv: number | null) => {
      setCargando(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ pacienteId: sel.pacienteId, citaId: sel.citaId });
        if (conv !== null) qs.set("convenioId", String(conv));
        const res = await apiFetch(`/facturacion/liquidacion?${qs}`);
        if (!res.ok) {
          setLiquidacion(null);
          setError(await mensajeError(res));
          return;
        }
        const data: LiquidacionData = await res.json();
        setLiquidacion(data);
        setConvenioId(data.convenio.convenioId);
      } catch {
        setLiquidacion(null);
        setError("No se pudo conectar con el servidor.");
      } finally {
        setCargando(false);
      }
    },
    [],
  );

  const elegirAtencion = (p: AtencionPendiente) => {
    const sel = { pacienteId: p.pacienteId, citaId: p.citaId };
    setSeleccion(sel);
    setBusqueda(`${p.pacienteDni} · ${p.pacienteNombre}`);
    setListaAbierta(false);
    setComprobanteEmitido(null);
    cargarLiquidacion(sel, null); // primero el convenio vigente del paciente
  };

  const elegirEmitido = (c: ComprobanteEmitido) => {
    const sel = { pacienteId: c.pacienteId, citaId: c.citaId };
    setSeleccion(sel);
    setBusqueda(`${c.codigo} · ${c.pacienteNombre}`);
    setListaAbierta(false);
    setComprobanteEmitido(null);
    cargarLiquidacion(sel, null);
  };

  const elegirConvenio = (id: number) => {
    if (!seleccion || id === convenioId) return;
    cargarLiquidacion(seleccion, id);
  };

  const q = busqueda.trim().toLowerCase();
  const pendientesFiltrados = useMemo(
    () =>
      pendientes.filter(
        (p) =>
          !q ||
          p.pacienteDni.includes(q) ||
          p.pacienteNombre.toLowerCase().includes(q) ||
          p.especialidad.toLowerCase().includes(q),
      ),
    [pendientes, q],
  );
  const emitidosFiltrados = useMemo(
    () =>
      emitidos.filter(
        (c) =>
          !q || c.pacienteDni.includes(q) || c.pacienteNombre.toLowerCase().includes(q) || c.codigo.toLowerCase().includes(q),
      ),
    [emitidos, q],
  );

  const puedeEmitir =
    !!liquidacion &&
    !liquidacion.yaFacturada &&
    liquidacion.items.length > 0 &&
    !emitiendo &&
    !cargando &&
    (metodoPago !== "pos" || referenciaPos.trim().length > 0);

  const handleEmitir = async () => {
    if (!liquidacion || !puedeEmitir) return;
    setEmitiendo(true);
    setError(null);
    try {
      const payload = {
        pacienteId: liquidacion.pacienteId,
        citaId: liquidacion.citaId,
        convenioId: liquidacion.convenio.convenioId,
        tipo: tipoComp,
        serie: SERIE[tipoComp],
        metodoPago,
        referenciaPos: metodoPago === "pos" ? referenciaPos.trim() : undefined,
        items: liquidacion.items.map((i) => ({
          conceptoId: i.conceptoId,
          descripcion: i.descripcion,
          cantidad: 1,
          precioUnitario: i.precioBase,
          copagoMonto: i.copagoPaciente,
        })),
      };
      const res = await apiFetch("/facturacion/comprobantes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        // Sin simulaciones: si el servidor no emitió, se informa el error.
        setError(`No se emitió el comprobante: ${await mensajeError(res)}`);
        return;
      }
      const data = await res.json();
      setComprobanteEmitido({ numero: data.numero, tipo: data.tipo });
      setReferenciaPos("");
      await cargarPendientes();
      if (seleccion) await cargarLiquidacion(seleccion, liquidacion.convenio.convenioId);
    } catch {
      setError("No se emitió el comprobante: no se pudo conectar con el servidor.");
    } finally {
      setEmitiendo(false);
    }
  };

  const comprobante = liquidacion?.comprobante ?? null;
  const glosadoTotal = comprobante ? comprobante.glosas.reduce((t, g) => t + g.monto, 0) : 0;
  const glosaDisponible = comprobante ? Math.max(0, comprobante.totalEps - glosadoTotal) : 0;

  const recargar = async () => {
    await cargarPendientes();
    if (seleccion && liquidacion) await cargarLiquidacion(seleccion, liquidacion.convenio.convenioId);
  };

  const handleGuardarGlosa = async () => {
    if (!comprobante) return;
    const monto = Number(glosaMonto);
    setGuardandoGlosa(true);
    try {
      const res = await apiFetch("/facturacion/glosas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comprobanteId: comprobante.id, motivo: glosaTexto.trim(), monto }),
      });
      if (!res.ok) {
        avisar("error", "No se registró la glosa", await mensajeError(res));
        return;
      }
      avisar("exito", "Glosa registrada", `${fmt(monto)} observados sobre ${comprobante.codigo}. Quedó en la bitácora.`);
      setGlosaOpen(false);
      setGlosaTexto("");
      setGlosaMonto("");
      await recargar();
    } catch {
      avisar("error", "No se registró la glosa", "No se pudo conectar con el servidor.");
    } finally {
      setGuardandoGlosa(false);
    }
  };

  const handleResolverGlosa = async (g: GlosaInfo, estado: "subsanada" | "aceptada") => {
    const ok = await confirmar({
      titulo: estado === "subsanada" ? "Marcar glosa como subsanada" : "Aceptar glosa",
      mensaje:
        estado === "subsanada"
          ? `Se corrigió lo observado y se mantiene el cobro de ${fmt(g.monto)} al convenio.`
          : `La clínica asume el descuento de ${fmt(g.monto)} observado por el convenio.`,
      textoConfirmar: estado === "subsanada" ? "Subsanada" : "Aceptar",
    });
    if (ok === null) return;
    try {
      const res = await apiFetch(`/facturacion/glosas/${g.id}/resolver`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado }),
      });
      if (!res.ok) {
        avisar("error", "No se resolvió la glosa", await mensajeError(res));
        return;
      }
      avisar("exito", "Glosa resuelta", `Quedó como ${estado}.`);
      await recargar();
    } catch {
      avisar("error", "No se resolvió la glosa", "No se pudo conectar con el servidor.");
    }
  };

  const handleAnular = async () => {
    if (!comprobante) return;
    const motivo = await confirmar({
      titulo: `Anular ${comprobante.tipo.toLowerCase()} ${comprobante.codigo}`,
      mensaje:
        "El comprobante no se borra: queda con estado ANULADO y el motivo se guarda en la bitácora. La atención vuelve a la lista de pendientes para emitir uno nuevo.",
      textoConfirmar: "Anular comprobante",
      peligro: true,
      motivo: { etiqueta: "Motivo de la anulación", minimo: 10, placeholder: "Ej. Se aplicó un convenio que no correspondía" },
    });
    if (motivo === null) return;
    setAnulando(true);
    try {
      const res = await apiFetch(`/facturacion/comprobantes/${comprobante.id}/anular`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo }),
      });
      if (!res.ok) {
        avisar("error", "No se anuló el comprobante", await mensajeError(res));
        return;
      }
      avisar("exito", "Comprobante anulado", `${comprobante.codigo} quedó anulado. La atención volvió a pendientes.`);
      setComprobanteEmitido(null);
      await recargar();
    } catch {
      avisar("error", "No se anuló el comprobante", "No se pudo conectar con el servidor.");
    } finally {
      setAnulando(false);
    }
  };

  const conv = liquidacion?.convenio;
  const esConvenioPaciente = !!liquidacion && conv?.convenioId === liquidacion.convenioPacienteId;
  const pctEps = liquidacion && liquidacion.totalBruto > 0 ? (liquidacion.totalEps / liquidacion.totalBruto) * 100 : 0;
  const pctPaciente = liquidacion && liquidacion.totalBruto > 0 ? (liquidacion.totalCopago / liquidacion.totalBruto) * 100 : 0;

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      <main className="w-full bg-surface min-h-screen">
        <div className="px-gutter-desktop py-space-md flex flex-col gap-space-md">
          {/* ── Toast de emisión ─────────────────────────────────────────── */}
          {comprobanteEmitido && (
            <div
              data-testid="facturacion-ok"
              role="status"
              className="w-full bg-tertiary-fixed text-on-tertiary-fixed p-space-md rounded-xl shadow-md flex items-center justify-between"
            >
              <div className="flex items-center gap-space-md">
                <div className="w-9 h-9 rounded-full bg-tertiary flex items-center justify-center text-on-tertiary shrink-0">
                  <span className="material-symbols-outlined text-[20px]">task_alt</span>
                </div>
                <div className="flex flex-col">
                  <span className="font-label-lg text-label-lg font-bold">
                    {comprobanteEmitido.tipo} {comprobanteEmitido.numero} emitida con éxito
                  </span>
                  <span className="font-body-sm text-body-sm text-on-tertiary-fixed-variant">
                    Registrada en el sistema y en la bitácora de auditoría.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-space-sm">
                <button
                  onClick={() => window.print()}
                  className="min-h-[44px] px-space-md bg-tertiary text-on-tertiary font-label-md text-label-md rounded-lg hover:bg-tertiary-container transition-colors flex items-center gap-space-xs shadow-sm"
                  type="button"
                >
                  <span className="material-symbols-outlined text-[18px]">print</span>
                  <span>Imprimir</span>
                </button>
                <button
                  onClick={() => setComprobanteEmitido(null)}
                  className="w-9 h-9 rounded-lg hover:bg-tertiary-fixed-dim/40 flex items-center justify-center text-on-tertiary-fixed transition-colors"
                  aria-label="Cerrar aviso"
                  type="button"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              data-testid="facturacion-error"
              role="alert"
              className="rounded-xl border border-error/40 bg-error-container/40 text-on-surface px-space-md py-space-sm flex items-center justify-between gap-space-sm"
            >
              <span className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-error">error</span>
                {error}
              </span>
              <button type="button" onClick={() => setError(null)} aria-label="Cerrar error" className="text-on-surface-variant">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
          )}

          {/* ── Barra superior: selector de atención y paciente activo ──── */}
          <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-space-lg">
            <div className="flex flex-col md:flex-row md:items-center gap-space-md flex-1">
              <div className="relative w-full md:w-96">
                <label
                  className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider block mb-1"
                  htmlFor="searchAttention"
                >
                  Buscar atención o comprobante
                </label>
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]">
                    search
                  </span>
                  <input
                    data-testid="facturacion-buscar"
                    className="w-full h-11 pl-10 pr-4 bg-surface-container-low text-body-md font-body-md text-on-surface rounded-lg focus:outline-none focus:ring-2 focus:ring-primary shadow-inner"
                    id="searchAttention"
                    placeholder="DNI, paciente, especialidad o N° de comprobante..."
                    type="text"
                    autoComplete="off"
                    value={busqueda}
                    onFocus={() => setListaAbierta(true)}
                    onChange={(e) => {
                      setBusqueda(e.target.value);
                      setListaAbierta(true);
                    }}
                  />
                </div>
                {listaAbierta && (
                  <ul
                    data-testid="facturacion-pendientes"
                    className="absolute z-30 mt-1 w-full max-h-80 overflow-auto rounded-xl border border-outline-variant bg-surface-container-lowest shadow-lg"
                  >
                    <li className="px-space-md pt-2 pb-1 font-label-sm text-label-sm text-outline uppercase tracking-wider">
                      Pendientes de liquidar
                    </li>
                    {pendientesFiltrados.length === 0 && (
                      <li className="px-space-md py-space-sm font-body-sm text-body-sm text-on-surface-variant">
                        {cargandoPendientes ? "Cargando…" : "No hay atenciones pendientes que coincidan."}
                      </li>
                    )}
                    {pendientesFiltrados.map((p) => (
                      <li key={p.citaId}>
                        <button
                          type="button"
                          onClick={() => elegirAtencion(p)}
                          className="w-full text-left px-space-md py-space-sm hover:bg-surface-container-low flex flex-col border-b border-outline-variant/20 last:border-0"
                        >
                          <span className="font-label-md text-label-md font-semibold text-on-surface">
                            {p.pacienteNombre}
                          </span>
                          <span className="font-caption text-caption text-on-surface-variant">
                            DNI {p.pacienteDni} · {p.especialidad} · {p.medicoNombre} · {fechaHora(p.inicio)}
                          </span>
                        </button>
                      </li>
                    ))}
                    {emitidosFiltrados.length > 0 && (
                      <li className="px-space-md pt-3 pb-1 font-label-sm text-label-sm text-outline uppercase tracking-wider border-t border-outline-variant/40">
                        Comprobantes emitidos (glosas y anulación)
                      </li>
                    )}
                    {emitidosFiltrados.map((c) => (
                      <li key={c.comprobanteId}>
                        <button
                          type="button"
                          onClick={() => elegirEmitido(c)}
                          className="w-full text-left px-space-md py-space-sm hover:bg-surface-container-low flex flex-col border-b border-outline-variant/20 last:border-0"
                        >
                          <span className="font-label-md text-label-md font-semibold text-on-surface">
                            {c.codigo} · {c.pacienteNombre}
                          </span>
                          <span className="font-caption text-caption text-on-surface-variant">
                            DNI {c.pacienteDni} · {fechaHora(c.emitidoEn)}
                            {c.glosasAbiertas > 0 ? ` · ${c.glosasAbiertas} glosa(s) abierta(s)` : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex items-center gap-space-xs self-end md:self-auto pt-4 md:pt-5">
                <span
                  data-testid="facturacion-contador"
                  className="px-space-sm py-1 bg-surface-container rounded-lg font-caption text-caption text-secondary flex items-center gap-1 font-semibold"
                >
                  <span className="w-2 h-2 rounded-full bg-secondary"></span>
                  {cargandoPendientes
                    ? "Cargando pendientes…"
                    : `${pendientes.length} ${pendientes.length === 1 ? "pendiente" : "pendientes"} de liquidación`}
                </span>
              </div>
            </div>

            {/* Chip paciente activo */}
            {liquidacion && (
              <div className="bg-surface-container-low p-space-md rounded-xl flex items-center gap-space-md min-w-0">
                <div className="w-12 h-12 rounded-full bg-primary-fixed text-primary font-headline-sm text-headline-sm flex items-center justify-center font-bold shrink-0 shadow-sm">
                  {iniciales(liquidacion.pacienteNombre)}
                </div>
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-space-xs flex-wrap">
                    <span className="font-headline-sm text-headline-sm text-primary font-bold truncate">
                      {liquidacion.pacienteNombre}
                    </span>
                    {liquidacion.yaFacturada ? (
                      <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-semibold flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px]">receipt_long</span>
                        Ya facturada
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-sm text-label-sm font-semibold flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px]">check_circle</span>
                        Atendido
                      </span>
                    )}
                  </div>
                  {liquidacion.citaId && (
                    <p className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-space-xs flex-wrap">
                      <span className="font-semibold text-on-surface">Consulta {liquidacion.especialidad}</span>
                      <span>·</span>
                      <span>{liquidacion.medicoNombre}</span>
                      <span>·</span>
                      <span className="text-outline">
                        {fechaHora(liquidacion.citaInicio)} · {liquidacion.consultorio}
                      </span>
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {!liquidacion && !cargando && (
            <div
              data-testid="facturacion-vacio"
              className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col items-center text-center gap-space-sm py-16"
            >
              <span className="material-symbols-outlined text-[48px] text-outline">point_of_sale</span>
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                Seleccione una atención para liquidar
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant max-w-md">
                Busque por DNI o nombre entre las atenciones ya atendidas que aún no tienen comprobante.
              </p>
            </div>
          )}

          {cargando && !liquidacion && (
            <div className="bg-surface-container-lowest rounded-xl p-space-lg text-center text-on-surface-variant">Cargando liquidación…</div>
          )}

          {liquidacion && conv && (
            <div className={`grid grid-cols-1 xl:grid-cols-12 gap-space-lg items-start ${cargando ? "opacity-60" : ""}`}>
              {/* ── Columna izquierda ─────────────────────────────────────── */}
              <div className="xl:col-span-8 flex flex-col gap-space-lg">
                {/* Convenio */}
                <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col gap-space-md">
                  <div className="flex items-center gap-space-sm">
                    <span className="material-symbols-outlined text-secondary text-[24px]">verified_user</span>
                    <h2 className="font-headline-sm text-headline-sm text-primary font-bold">Convenio de cobro</h2>
                  </div>

                  <div className="bg-surface-container-low p-space-md rounded-xl flex items-center gap-space-md">
                    <div className="w-11 h-11 bg-primary text-on-primary rounded-xl flex items-center justify-center font-bold text-headline-sm shrink-0 shadow-sm">
                      {iniciales(conv.nombre)}
                    </div>
                    <div className="flex flex-col">
                      <div className="flex items-center gap-space-sm flex-wrap">
                        <span className="font-headline-sm text-headline-sm text-on-surface font-bold">{conv.nombre}</span>
                        {conv.nroPoliza && (
                          <span className="px-2 py-0.5 bg-secondary-fixed text-on-secondary-fixed font-label-sm text-label-sm rounded font-semibold">
                            Póliza {conv.nroPoliza}
                          </span>
                        )}
                      </div>
                      <span className="font-body-sm text-body-sm text-on-surface-variant">
                        {esConvenioPaciente
                          ? liquidacion.vigenteHasta
                            ? `Convenio vigente del paciente · hasta ${fechaCorta(liquidacion.vigenteHasta)}`
                            : conv.tipo === "particular"
                              ? "El paciente no tiene un convenio vigente · pago directo"
                              : "Convenio vigente del paciente"
                          : "Convenio elegido en caja (distinto al vigente del paciente)"}
                      </span>
                    </div>
                  </div>

                  {convenios.length > 0 && (
                    <div className="flex flex-col gap-space-xs">
                      <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
                        Aplicar otro convenio
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-sm" role="radiogroup">
                        {convenios.map((c) => {
                          const activo = convenioId === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              role="radio"
                              aria-checked={activo}
                              data-testid={`convenio-${c.id}`}
                              onClick={() => elegirConvenio(c.id)}
                              className={`min-h-[44px] px-space-md py-2 rounded-xl font-label-md text-label-md flex items-center justify-between shadow-sm transition-all text-left ${
                                activo ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface hover:bg-surface-container"
                              }`}
                            >
                              <span className="flex flex-col">
                                <span className="font-bold">{c.nombre}</span>
                                <span className={`font-caption text-caption capitalize ${activo ? "text-surface-variant" : "text-on-surface-variant"}`}>
                                  {c.tipo}
                                  {c.id === liquidacion.convenioPacienteId ? " · del paciente" : ""}
                                </span>
                              </span>
                              <span className="material-symbols-outlined text-[18px]">
                                {activo ? "check_circle" : "radio_button_unchecked"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Tabla de liquidación */}
                <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col gap-space-md">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-space-sm">
                      <span className="material-symbols-outlined text-secondary text-[24px]">receipt</span>
                      <h2 className="font-headline-sm text-headline-sm text-primary font-bold">
                        Liquidación de Conceptos &amp; Copagos
                      </h2>
                    </div>
                    <span className="font-caption text-caption text-outline">
                      {liquidacion.items.length} {liquidacion.items.length === 1 ? "concepto" : "conceptos"}
                    </span>
                  </div>

                  {liquidacion.sinTarifa.length > 0 && (
                    <div
                      role="alert"
                      className="flex items-start gap-space-xs bg-error-container/40 border border-error/30 px-space-md py-2 rounded-lg font-body-sm text-body-sm"
                    >
                      <span className="material-symbols-outlined text-[18px] text-error">warning</span>
                      <span>
                        Sin tarifa vigente en {conv.nombre} para: <strong>{liquidacion.sinTarifa.join(", ")}</strong>. Estos
                        conceptos no se incluyen en el cobro.
                      </span>
                    </div>
                  )}

                  {liquidacion.items.length === 0 ? (
                    <p className="font-body-md text-body-md text-on-surface-variant py-space-md text-center">
                      No hay conceptos con tarifa para esta atención en el convenio elegido.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl bg-surface-container-low shadow-inner">
                      <table className="w-full text-left border-collapse" data-testid="tabla-liquidacion">
                        <thead>
                          <tr className="bg-surface-container text-on-surface-variant font-label-sm text-label-sm uppercase tracking-wider">
                            <th className="py-space-sm px-space-md">Código</th>
                            <th className="py-space-sm px-space-md">Concepto</th>
                            <th className="py-space-sm px-space-md text-right">Tarifa</th>
                            <th className="py-space-sm px-space-md text-center">Cobertura</th>
                            <th className="py-space-sm px-space-md text-center">% Copago</th>
                            <th className="py-space-sm px-space-md text-right bg-primary-fixed/30 text-primary font-bold">
                              Copago Paciente
                            </th>
                            <th className="py-space-sm px-space-md text-right">Monto Convenio</th>
                          </tr>
                        </thead>
                        <tbody className="text-body-md font-body-md text-on-surface">
                          {liquidacion.items.map((item) => (
                            <tr key={item.conceptoId} className="bg-surface-container-lowest border-t border-outline-variant/20">
                              <td className="py-3 px-space-md font-label-md text-label-md text-outline font-semibold">{item.codigo}</td>
                              <td className="py-3 px-space-md">
                                <div className="flex flex-col">
                                  <span className="font-bold text-on-surface">{item.descripcion}</span>
                                  <span className="font-caption text-caption text-on-surface-variant">
                                    {DETALLE_CONCEPTO[item.codigo.split("_")[0]] ?? "Prestación"}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3 px-space-md text-right tabular-nums">{fmt(item.precioBase)}</td>
                              <td className="py-3 px-space-md text-center">
                                <span className="px-2 py-0.5 rounded bg-surface-container text-primary font-label-sm text-label-sm font-semibold">
                                  {item.coberturaEpsPct}%
                                </span>
                              </td>
                              <td className="py-3 px-space-md text-center">
                                <span className="px-2 py-0.5 rounded bg-surface-container-high text-on-secondary-container font-label-sm text-label-sm font-semibold">
                                  {item.copagoPct}%
                                </span>
                              </td>
                              <td className="py-3 px-space-md text-right font-bold text-primary tabular-nums bg-primary-fixed/20">
                                {fmt(item.copagoPaciente)}
                              </td>
                              <td className="py-3 px-space-md text-right tabular-nums text-on-surface-variant">{fmt(item.montoEps)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-surface-container border-t-2 border-outline-variant">
                            <td colSpan={5} className="py-2 px-space-md font-label-md text-label-md text-on-surface-variant text-right">
                              Totales:
                            </td>
                            <td className="py-2 px-space-md text-right font-bold text-primary tabular-nums text-headline-sm bg-primary-fixed/20">
                              {fmt(liquidacion.totalCopago)}
                            </td>
                            <td className="py-2 px-space-md text-right tabular-nums text-on-surface-variant font-semibold">
                              {fmt(liquidacion.totalEps)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}

                  <div className="flex items-center gap-space-xs text-on-surface-variant bg-surface-container-low px-space-md py-2 rounded-lg">
                    <span className="material-symbols-outlined text-[18px] text-secondary">info</span>
                    <span className="font-caption text-caption">
                      Tarifas vigentes hoy del convenio {conv.nombre}. Los copagos incluyen I.G.V.
                    </span>
                  </div>
                </div>

                {/* Composición del financiamiento */}
                {liquidacion.totalBruto > 0 && (
                  <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm flex flex-col md:flex-row items-center justify-between gap-space-md">
                    <div className="flex items-center gap-space-md">
                      <svg className="w-16 h-16 shrink-0" viewBox="0 0 36 36" aria-hidden="true">
                        <path
                          className="text-surface-container"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3.8"
                        />
                        <path
                          className="text-secondary"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          stroke="currentColor"
                          strokeDasharray={`${pctEps.toFixed(1)}, 100`}
                          strokeWidth="3.8"
                        />
                        <path
                          className="text-tertiary-container"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          stroke="currentColor"
                          strokeDasharray={`${pctPaciente.toFixed(1)}, 100`}
                          strokeDashoffset={`-${pctEps.toFixed(1)}`}
                          strokeWidth="3.8"
                        />
                      </svg>
                      <div className="flex flex-col">
                        <span className="font-label-lg text-label-lg font-bold text-on-surface">Composición del financiamiento</span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant">
                          {pctEps.toFixed(1)}% a cargo de {conv.nombre} · {pctPaciente.toFixed(1)}% copago del paciente
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-space-lg">
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full bg-secondary"></span>
                        <span className="font-label-sm text-label-sm text-on-surface">Convenio: {fmt(liquidacion.totalEps)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full bg-tertiary-container"></span>
                        <span className="font-label-sm text-label-sm text-on-surface font-bold">
                          Paciente: {fmt(liquidacion.totalCopago)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* ── Columna derecha ─────────────────────────────────────────── */}
              <div className="xl:col-span-4 flex flex-col gap-space-lg">
                <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-md flex flex-col gap-space-md">
                  <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">Cálculo de cobro</span>

                  <div className="bg-tertiary text-on-tertiary p-space-lg rounded-xl flex flex-col gap-1 shadow-sm">
                    <span className="font-label-md text-label-md uppercase tracking-wider text-tertiary-fixed font-semibold">
                      Total a pagar paciente (copago en caja)
                    </span>
                    <div className="flex items-baseline justify-between mt-1">
                      <span data-testid="facturacion-total" className="font-display-lg text-display-lg font-bold tracking-tight">
                        {fmt(liquidacion.totalCopago)}
                      </span>
                      <span className="font-label-sm text-label-sm bg-tertiary-container px-2 py-1 rounded text-on-tertiary-container font-semibold">
                        PEN
                      </span>
                    </div>
                  </div>

                  <div className="bg-surface-container-low p-space-md rounded-xl flex flex-col gap-space-sm text-body-sm font-body-sm">
                    <div className="flex justify-between items-center text-on-surface-variant">
                      <span>A cargo del convenio:</span>
                      <span className="font-bold text-on-surface tabular-nums">{fmt(liquidacion.totalEps)}</span>
                    </div>
                    <div className="flex justify-between items-center text-on-surface-variant">
                      <span>Tarifa bruta de la atención:</span>
                      <span className="tabular-nums text-on-surface">{fmt(liquidacion.totalBruto)}</span>
                    </div>
                    <div className="flex justify-between items-center text-on-surface-variant border-t border-outline-variant/30 pt-2">
                      <span>I.G.V. incluido en el copago (18%):</span>
                      <span className="tabular-nums text-outline">{fmt(liquidacion.igv)}</span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-space-md pt-space-xs">
                    <div className="flex flex-col gap-space-xs">
                      <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">Comprobante</span>
                      <div className="grid grid-cols-2 gap-space-xs bg-surface-container-low p-1 rounded-xl">
                        {(["boleta", "factura"] as TipoComprobante[]).map((t) => (
                          <button
                            key={t}
                            type="button"
                            aria-pressed={tipoComp === t}
                            onClick={() => setTipoComp(t)}
                            className={`min-h-[44px] py-2 px-space-sm rounded-lg font-label-md text-label-md flex items-center justify-center gap-1 transition-all ${
                              tipoComp === t ? "bg-surface-container-lowest text-primary font-bold shadow-sm" : "text-on-surface-variant hover:text-on-surface"
                            }`}
                          >
                            <span className="material-symbols-outlined text-[18px]">{t === "boleta" ? "receipt_long" : "domain"}</span>
                            <span>
                              {t === "boleta" ? "Boleta" : "Factura"} {SERIE[t]}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-surface-container-low p-space-md rounded-xl flex flex-col gap-space-xs text-body-sm">
                      <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">Datos del adquiriente</span>
                      <div className="flex flex-col">
                        <span className="font-bold text-on-surface">{liquidacion.pacienteNombre}</span>
                        <span className="text-on-surface-variant font-caption text-caption">
                          DNI: <span className="font-mono font-semibold">{liquidacion.pacienteDni}</span>
                        </span>
                        <span className="text-on-surface-variant font-caption text-caption mt-1">
                          Email: {liquidacion.email ?? "sin correo registrado"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-space-xs">
                      <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">Método de pago</span>
                      <div className="grid grid-cols-3 gap-space-xs">
                        {(
                          [
                            { id: "pos", icon: "credit_card", label: "POS / Débito" },
                            { id: "yape", icon: "qr_code_2", label: "Yape / Plin" },
                            { id: "efectivo", icon: "payments", label: "Efectivo" },
                          ] as { id: MetodoPago; icon: string; label: string }[]
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={metodoPago === m.id}
                            onClick={() => setMetodoPago(m.id)}
                            className={`min-h-[44px] py-2 px-space-xs rounded-xl font-label-sm text-label-sm font-medium flex flex-col items-center justify-center gap-1 transition-colors ${
                              metodoPago === m.id ? "bg-primary-fixed text-primary font-bold shadow-sm" : "bg-surface-container-low text-on-surface hover:bg-surface-container"
                            }`}
                          >
                            <span className="material-symbols-outlined text-[20px]">{m.icon}</span>
                            <span>{m.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {metodoPago === "pos" && (
                      <div className="flex flex-col gap-space-xs">
                        <label className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider" htmlFor="posRef">
                          N° de operación POS
                        </label>
                        <input
                          data-testid="facturacion-pos"
                          className="h-11 px-space-md bg-surface-container-low text-on-surface rounded-lg font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary shadow-inner font-mono"
                          id="posRef"
                          type="text"
                          placeholder="Obligatorio para pago con POS"
                          value={referenciaPos}
                          onChange={(e) => setReferenciaPos(e.target.value)}
                        />
                      </div>
                    )}

                    <button
                      data-testid="facturacion-emitir"
                      disabled={!puedeEmitir}
                      onClick={handleEmitir}
                      className="min-h-[48px] w-full mt-2 bg-primary text-on-primary hover:bg-primary-container font-label-lg text-label-lg rounded-xl shadow-md transition-all flex items-center justify-center gap-space-sm active:scale-[0.99] disabled:opacity-50"
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[22px]">receipt</span>
                      <span>
                        {emitiendo
                          ? "Emitiendo comprobante..."
                          : liquidacion.yaFacturada
                            ? "Esta atención ya fue facturada"
                            : `Emitir comprobante y cobrar ${fmt(liquidacion.totalCopago)}`}
                      </span>
                    </button>

                    {comprobante && (
                      <div
                        data-testid="comprobante-emitido"
                        className="mt-2 rounded-xl border border-outline-variant bg-surface-container-low p-space-md flex flex-col gap-space-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-col">
                            <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">Comprobante emitido</span>
                            <span className="font-label-lg text-label-lg font-bold text-on-surface">
                              {comprobante.tipo} {comprobante.codigo}
                            </span>
                            <span className="font-caption text-caption text-on-surface-variant">
                              {fechaHora(comprobante.emitidoEn)} · {comprobante.convenio}
                            </span>
                          </div>
                          <div className="text-right font-caption text-caption text-on-surface-variant">
                            <div>
                              Cobrado: <strong className="text-on-surface">{fmt(comprobante.totalCopago)}</strong>
                            </div>
                            <div>Convenio: {fmt(comprobante.totalEps)}</div>
                          </div>
                        </div>

                        {comprobante.glosas.length > 0 && (
                          <ul className="flex flex-col gap-1 border-t border-outline-variant/40 pt-2" aria-label="Glosas registradas">
                            {comprobante.glosas.map((g) => (
                              <li key={g.id} className="flex items-start justify-between gap-2 font-body-sm text-body-sm">
                                <span className="text-on-surface">
                                  <span className="material-symbols-outlined text-[14px] align-middle text-secondary mr-1">comment</span>
                                  {g.motivo}
                                </span>
                                <span className="shrink-0 text-on-surface-variant flex flex-col items-end gap-1">
                                  <span>
                                    {fmt(g.monto)} · <span className="capitalize">{g.estado}</span>
                                  </span>
                                  {g.estado === "abierta" && (
                                    <span className="flex gap-2">
                                      <button
                                        type="button"
                                        data-testid="glosa-subsanar"
                                        onClick={() => handleResolverGlosa(g, "subsanada")}
                                        className="font-caption text-caption text-secondary hover:underline"
                                      >
                                        Subsanada
                                      </button>
                                      <button
                                        type="button"
                                        data-testid="glosa-aceptar"
                                        onClick={() => handleResolverGlosa(g, "aceptada")}
                                        className="font-caption text-caption text-secondary hover:underline"
                                      >
                                        Aceptar
                                      </button>
                                    </span>
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            data-testid="abrir-glosa"
                            disabled={glosaDisponible <= 0}
                            title={
                              comprobante.totalEps <= 0
                                ? "Solo se glosa lo que se cobra a un convenio"
                                : glosaDisponible <= 0
                                  ? "Ya se glosó todo el monto del convenio"
                                  : undefined
                            }
                            onClick={() => setGlosaOpen(true)}
                            className="font-label-sm text-label-sm text-secondary hover:text-primary flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span className="material-symbols-outlined text-[16px]">comment</span>
                            <span>Registrar glosa</span>
                          </button>
                          <button
                            type="button"
                            data-testid="anular-comprobante"
                            disabled={anulando}
                            onClick={handleAnular}
                            className="font-label-sm text-label-sm text-error hover:underline flex items-center gap-1 disabled:opacity-40"
                          >
                            <span className="material-symbols-outlined text-[16px]">cancel</span>
                            <span>{anulando ? "Anulando…" : "Anular comprobante"}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* ── Modal Glosa (observación del financiador sobre el comprobante) ──── */}
      {glosaOpen && comprobante && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setGlosaOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="glosa-titulo"
            className="bg-surface-container-lowest rounded-2xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary text-[22px]">comment</span>
                <span id="glosa-titulo" className="font-headline-sm text-headline-sm text-on-surface">
                  Registrar glosa · {comprobante.codigo}
                </span>
              </div>
              <button onClick={() => setGlosaOpen(false)} className="text-outline hover:text-on-surface" aria-label="Cerrar" type="button">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Observación de {comprobante.convenio} sobre lo facturado. Se guarda como glosa abierta y queda en la bitácora
              de auditoría. Monto glosable disponible: <strong>{fmt(glosaDisponible)}</strong>.
            </p>
            <label className="flex flex-col gap-1">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-semibold">Motivo (mínimo 10 caracteres)</span>
              <textarea
                data-testid="glosa-motivo"
                className="w-full p-space-md rounded-xl bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none border border-outline-variant focus:border-primary resize-none"
                rows={3}
                maxLength={300}
                placeholder="Ej: Servicio no cubierto por el plan del paciente"
                value={glosaTexto}
                onChange={(e) => setGlosaTexto(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-semibold">Monto glosado (S/)</span>
              <input
                data-testid="glosa-monto"
                type="number"
                min="0.01"
                step="0.01"
                max={glosaDisponible}
                value={glosaMonto}
                onChange={(e) => setGlosaMonto(e.target.value)}
                className="h-11 px-space-md bg-surface-container-low text-on-surface rounded-lg border border-outline-variant focus:outline-none focus:border-primary font-mono"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setGlosaOpen(false)}
                className="px-4 py-2 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-colors"
                type="button"
              >
                Cancelar
              </button>
              <button
                data-testid="glosa-guardar"
                disabled={
                  guardandoGlosa ||
                  glosaTexto.trim().length < 10 ||
                  !(Number(glosaMonto) > 0) ||
                  Number(glosaMonto) > glosaDisponible + 0.001
                }
                onClick={handleGuardarGlosa}
                className="px-4 py-2 rounded-lg bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-colors disabled:opacity-40"
                type="button"
              >
                {guardandoGlosa ? "Guardando…" : "Guardar glosa"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function FacturacionPage() {
  return (
    <React.Suspense
      fallback={
        <div className="w-full min-h-[40vh] flex items-center justify-center text-on-surface-variant font-label-md">Cargando…</div>
      }
    >
      <FacturacionContent />
    </React.Suspense>
  );
}
