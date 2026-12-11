"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../../context/auth-context";
import { apiFetch, mensajeError } from "../../lib/api";
import { useHydrated } from "../../lib/use-hydrated";

// ── Tipos ────────────────────────────────────────────────────────────────────
interface Diagnostico {
  codigo: string;
  descripcion: string;
  tipo: "Definitivo" | "Presuntivo";
}

interface Medicamento {
  nombre: string;
  dosis: string;
  despacho: string;
}

interface SignosVitales {
  presionArterial: string;
  paEstado: string;
  frecuenciaCardiaca: number;
  fcEstado: string;
  saturacionOxigeno: number;
  satEstado: string;
  imc: number;
  imcEstado: string;
}

interface EntradaClinica {
  id: string;
  especialidad: string;
  consultorio: string;
  medicoNombre: string;
  cmp: string;
  rne?: string;
  fecha: string;
  hora: string;
  duracion: string;
  motivo: string;
  enfermedadActual: string;
  examenFisico?: string;
  estado: "cerrada" | "anulada";
  signosVitales?: SignosVitales;
  diagnosticos: Diagnostico[];
  receta?: {
    codigo: string;
    vigencia: string;
    medicamentos: Medicamento[];
    indicacionesNoFarmacologicas?: string;
  };
  anulacion?: {
    codigo: string;
    anuladoPor: string;
    anuladoEn: string;
    motivo: string;
    diagnosticoErroneo?: string;
    prescripcionCancelada?: string;
  };
}

interface EstudioClinico {
  id: string;
  titulo: string;
  orden: string;
  fecha: string;
  estado: "listo" | "pendiente";
  resumen?: string;
  valores?: Array<{ nombre: string; valor: string; ref: string }>;
  validadoPor?: string | null;
}

interface HistoriaData {
  pacienteId: string;
  nombres: string;
  apellidos: string;
  numeroDocumento: string;
  tipoDocumento: string;
  fechaNacimiento: string;
  edad: number | null;
  sexo: string;
  grupoSanguineo: string;
  numeroHc: string;
  convenio: string;
  poliza: string;
  alertasCriticas: string[];
  entradas: EntradaClinica[];
  estudios?: EstudioClinico[];
}

interface PacienteOpcion {
  id: string;
  nombreCompleto: string;
  numeroDocumento: string;
}

function HistoriaContent() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pacienteIdParam = searchParams.get("pacienteId");

  const hydrated = useHydrated();
  const [historia, setHistoria] = useState<HistoriaData | null>(null);
  const [sugeridos, setSugeridos] = useState<PacienteOpcion[]>([]);
  const [filtroEspecialidad, setFiltroEspecialidad] = useState<string>("todas");
  const [mostrarAnuladas, setMostrarAnuladas] = useState<boolean>(true);

  // Modal anulación
  const [modalAnulacionOpen, setModalAnulacionOpen] = useState(false);
  const [entradaParaAnular, setEntradaParaAnular] = useState<EntradaClinica | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState("");
  const [guardandoAnulacion, setGuardandoAnulacion] = useState(false);

  // Modal nueva consulta
  const [modalConsultaOpen, setModalConsultaOpen] = useState(false);
  const [nuevoMotivo, setNuevoMotivo] = useState("");
  const [nuevaAnamnesis, setNuevaAnamnesis] = useState("");
  const [nuevaPa, setNuevaPa] = useState("");
  const [nuevoCie10, setNuevoCie10] = useState("");
  const [nuevaReceta, setNuevaReceta] = useState("");
  const [guardandoConsulta, setGuardandoConsulta] = useState(false);

  // Modal ver informe de lab
  const [modalLabOpen, setModalLabOpen] = useState(false);
  const [labInformeActual, setLabInformeActual] = useState<{
    titulo: string;
    orden: string;
    fecha: string;
    valores: Array<{ nombre: string; valor: string; ref: string }>;
    validadoPor: string | null;
  } | null>(null);

  // Toast
  const [toast, setToast] = useState<{ titulo: string; cuerpo: string } | null>(null);

  const mostrarNotificacion = (titulo: string, cuerpo: string) => {
    setToast({ titulo, cuerpo });
    setTimeout(() => setToast(null), 5000);
  };

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  // Búsqueda / Selección de paciente
  const [dniBusqueda, setDniBusqueda] = useState("");
  const [cargandoPaciente, setCargandoPaciente] = useState(false);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);

  // Sugerencias del combobox: pacientes reales del directorio
  useEffect(() => {
    apiFetch("/pacientes-api")
      .then((r) => (r.ok ? r.json() : []))
      .then((data: PacienteOpcion[]) => setSugeridos(Array.isArray(data) ? data : []))
      .catch(() => setSugeridos([]));
  }, []);

  // Cargar historia clínica del backend por DNI o UUID
  const cargarHistoria = useCallback(async (identificador: string, silencioso = false) => {
    setCargandoPaciente(true);
    setErrorBusqueda(null);
    try {
      const res = await apiFetch(`/historia/${encodeURIComponent(identificador)}`);
      if (!res.ok) {
        setErrorBusqueda(
          res.status === 404 ? "No se encontró un paciente con ese documento." : await mensajeError(res),
        );
        return;
      }
      const data: HistoriaData = await res.json();
      setHistoria(data);
      setDniBusqueda(data.numeroDocumento);
      if (!silencioso) {
        mostrarNotificacion(
          "Historia clínica cargada",
          `${data.nombres} ${data.apellidos} (${data.numeroDocumento})`,
        );
      }
    } catch {
      setErrorBusqueda("No se pudo conectar con el servidor.");
    } finally {
      setCargandoPaciente(false);
    }
  }, []);

  // Solo se abre una historia si llega por la URL (?pacienteId=...); no hay paciente por defecto
  useEffect(() => {
    if (pacienteIdParam) cargarHistoria(pacienteIdParam);
  }, [cargarHistoria, pacienteIdParam]);

  // Filtrado de entradas de la cronología
  const entradas = useMemo(() => historia?.entradas ?? [], [historia]);

  const entradasFiltradas = useMemo(() => {
    return entradas.filter((e) => {
      if (!mostrarAnuladas && e.estado === "anulada") return false;
      if (filtroEspecialidad === "todas") return true;
      return e.especialidad === filtroEspecialidad;
    });
  }, [entradas, mostrarAnuladas, filtroEspecialidad]);

  const totalAnuladas = entradas.filter((e) => e.estado === "anulada").length;

  // Especialidades presentes en la historia, con su cantidad de entradas (sin opciones fijas).
  const especialidades = useMemo(() => {
    const conteo = new Map<string, number>();
    entradas.forEach((e) => conteo.set(e.especialidad, (conteo.get(e.especialidad) ?? 0) + 1));
    return [...conteo.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"));
  }, [entradas]);
  const listaEstudios: EstudioClinico[] = useMemo(() => {
    return historia?.estudios ?? [];
  }, [historia]);

  const tieneEstudios = listaEstudios.length > 0;

  // Manejar anulación: solo se informa éxito si el servidor la registró
  const handleConfirmarAnulacion = async () => {
    if (!historia || !entradaParaAnular || motivoAnulacion.trim().length < 10) return;
    setGuardandoAnulacion(true);
    try {
      const res = await apiFetch("/historia/anular", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entradaId: entradaParaAnular.id,
          motivo: motivoAnulacion.trim(),
        }),
      });
      if (!res.ok) {
        mostrarNotificacion("No se anuló la entrada", await mensajeError(res));
        return;
      }
      await cargarHistoria(historia.pacienteId, true);
      mostrarNotificacion(
        "Entrada anulada",
        "La anulación quedó registrada en la bitácora de auditoría (NTS N° 139-MINSA).",
      );
      setModalAnulacionOpen(false);
      setEntradaParaAnular(null);
      setMotivoAnulacion("");
    } catch {
      mostrarNotificacion("No se anuló la entrada", "No se pudo conectar con el servidor.");
    } finally {
      setGuardandoAnulacion(false);
    }
  };

  // Manejar nueva consulta médica: lo que se muestra es lo que guardó el servidor
  const handleGuardarNuevaConsulta = async () => {
    if (!historia || !nuevoMotivo.trim() || !nuevoCie10.trim()) return;
    setGuardandoConsulta(true);
    try {
      const res = await apiFetch("/historia/consulta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pacienteId: historia.pacienteId,
          motivoConsulta: nuevoMotivo.trim(),
          enfermedadActual: nuevaAnamnesis.trim() || nuevoMotivo.trim(),
          examenFisico: nuevaPa.trim() ? `PA ${nuevaPa.trim()}` : undefined,
          diagnosticoCie10: nuevoCie10.trim().toUpperCase(),
          prescripcion: nuevaReceta.trim() || undefined,
        }),
      });
      if (!res.ok) {
        mostrarNotificacion("No se pudo guardar la consulta", await mensajeError(res));
        return;
      }
      await cargarHistoria(historia.pacienteId, true);
      setModalConsultaOpen(false);
      setNuevoMotivo("");
      setNuevaAnamnesis("");
      setNuevaPa("");
      setNuevoCie10("");
      setNuevaReceta("");
      mostrarNotificacion("Consulta guardada", "La atención quedó registrada en la historia clínica.");
    } catch {
      mostrarNotificacion("No se pudo guardar la consulta", "No se pudo conectar con el servidor.");
    } finally {
      setGuardandoConsulta(false);
    }
  };

  if (!hydrated || loading || !user) {
    return (
    <div className="w-full min-h-[40vh] flex items-center justify-center text-on-surface-variant font-label-md">
      Cargando…
    </div>
    );
  }

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      {/* ── ESTILOS EXCLUSIVOS PARA IMPRESIÓN MÉDICA CLÍNICA ────────────────── */}
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm 15mm;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #0f172a !important;
            width: 100% !important;
          }
          .pantalla-web, .print\\:hidden, aside, header, nav {
            display: none !important;
          }
          .pl-\\[260px\\] {
            padding-left: 0 !important;
          }
          .print-only, .reporte-impresion {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 auto !important;
            padding: 0 !important;
          }
          .break-inside-avoid {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
        @media screen {
          .print-only, .reporte-impresion {
            display: none !important;
          }
        }
      `}</style>

      {/* ── REPORTE MÉDICO FORMAL DE HISTORIA CLÍNICA (Solo visible al imprimir - 100% Centrado) ── */}
      {historia && (
      <section className="print-only reporte-impresion w-full max-w-[760px] mx-auto text-slate-900 bg-white font-sans text-[11px] leading-relaxed">
        {/* Encabezado Institucional Membretado */}
        <header className="border-b-2 border-[#1a446c] pb-3 mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logoclinica.png" alt="Logo Clínica San Rafael" className="w-14 h-14 object-contain" />
            <div>
              <h1 className="text-base font-extrabold text-[#1a446c] tracking-wide uppercase">
                Clínica San Rafael S.A.C.
              </h1>
              <p className="text-[10px] text-slate-600 font-medium">
                Sede San Borja · RUC: 20518920141 · Av. Javier Prado Este 2410, Lima
              </p>
              <p className="text-[9px] text-slate-500">
                Acreditación MINSA N.° 048-2024 · Registro SUSALUD IPRESS N.° 00014298
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="inline-block px-3 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono font-bold text-xs text-[#1a446c]">
              HISTORIA CLÍNICA: #{historia.numeroHc}
            </div>
            <p className="text-[9px] text-slate-500 mt-1">
              Emisión: {new Date().toLocaleDateString("es-PE")} {new Date().toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })}
            </p>
            <p className="text-[9px] text-slate-400 font-mono">
              ID Auditoría: {user ? `${user.nombres.charAt(0)}${user.apellidos.charAt(0)}` : "DRL"}-HCE-{historia.numeroHc}
            </p>
          </div>
        </header>

        <div className="text-center mb-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 bg-slate-100 py-1 rounded border border-slate-200">
            Resumen de Historia Clínica Electrónica Unificada
          </h2>
        </div>

        {/* Datos de Filiación del Paciente */}
        <div className="border border-slate-300 rounded-md p-3 mb-4 bg-slate-50/50">
          <h3 className="text-[10px] font-bold text-[#1a446c] uppercase tracking-wider mb-2 border-b border-slate-200 pb-1">
            I. Datos Generales de Filiación
          </h3>
          <div className="grid grid-cols-4 gap-x-4 gap-y-1.5 text-[10px]">
            <div>
              <span className="text-slate-500 block">Apellidos y Nombres:</span>
              <strong className="text-slate-900 text-[11px]">{historia.nombres} {historia.apellidos}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Documento de Identidad:</span>
              <span className="font-mono font-bold text-slate-800">{historia.tipoDocumento || "DNI"}: {historia.numeroDocumento}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Edad / Sexo:</span>
              <span className="font-semibold text-slate-800">{historia.edad ?? "—"} años / {historia.sexo}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Fecha de Nacimiento:</span>
              <span className="text-slate-800">{historia.fechaNacimiento || "No especificada"}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Grupo Sanguíneo:</span>
              <span className="font-bold text-red-700">{historia.grupoSanguineo}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Financiador / Seguro:</span>
              <span className="font-semibold text-slate-800">{historia.convenio}</span>
            </div>
            <div>
              <span className="text-slate-500 block">N.° de Póliza:</span>
              <span className="font-mono text-slate-800">{historia.poliza}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Estado en Sistema:</span>
              <span className="text-emerald-700 font-semibold">Activo</span>
            </div>
          </div>
        </div>

        {/* Alertas Médicas Críticas */}
        {historia.alertasCriticas && historia.alertasCriticas.length > 0 ? (
          <div className="border border-red-300 bg-red-50/60 rounded-md p-2.5 mb-4 break-inside-avoid">
            <div className="flex items-center gap-1.5 text-red-800 font-bold text-[10px] uppercase mb-1">
              <span>⚠</span>
              <span>Alertas Médicas Críticas y Alergias Registradas:</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {historia.alertasCriticas.map((alerta) => (
                <span key={alerta} className="px-2 py-0.5 bg-red-100 border border-red-300 text-red-900 font-bold rounded text-[10px]">
                  {alerta}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="border border-slate-200 bg-slate-50 rounded-md p-2 mb-4 text-[10px] text-slate-600">
            <strong>Alertas Médicas:</strong> No registra alergias medicamentosas ni alertas críticas conocidas a la fecha.
          </div>
        )}

        {/* Cronología de Atenciones Médicas */}
        <div className="mb-4">
          <h3 className="text-[10px] font-bold text-[#1a446c] uppercase tracking-wider mb-2 border-b border-slate-200 pb-1">
            II. Cronología de Consultas Médicas ({historia.entradas.length} registradas)
          </h3>

          {historia.entradas.length === 0 ? (
            <p className="text-slate-500 italic py-2 text-[10px]">No se registran consultas previas en el historial clínico.</p>
          ) : (
            <div className="space-y-3">
              {historia.entradas.map((entrada, idx) => {
                const esAnulada = entrada.estado === "anulada";
                return (
                  <div
                    key={entrada.id}
                    className={`border rounded-md p-3 break-inside-avoid text-[10px] ${
                      esAnulada
                        ? "border-red-200 bg-red-50/30 text-slate-600"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {/* Cabecera de la consulta */}
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 mb-2">
                      <div>
                        <span className="font-bold text-[#1a446c] uppercase text-[11px]">
                          {idx + 1}. {entrada.especialidad}
                        </span>
                        <span className="text-slate-500 ml-2">({entrada.consultorio})</span>
                        {esAnulada && (
                          <span className="ml-2 px-1.5 py-0.5 bg-red-600 text-white font-bold text-[9px] rounded uppercase">
                            Anulada por Auditoría
                          </span>
                        )}
                      </div>
                      <div className="text-right">
                        <strong className="text-slate-800">{entrada.fecha}</strong>
                        <span className="text-slate-500 ml-1">· {entrada.hora}</span>
                      </div>
                    </div>

                    {/* Datos del médico tratante */}
                    <div className="mb-1.5 text-slate-700">
                      <strong>Médico Tratante:</strong> {entrada.medicoNombre} ·{" "}
                      <span className="text-slate-500">CMP: {entrada.cmp} {entrada.rne ? `· RNE: ${entrada.rne}` : ""}</span>
                    </div>

                    {esAnulada ? (
                      <div className="p-2 bg-red-100/70 border border-red-300 rounded text-red-900 mb-1">
                        <strong>Motivo de Anulación (#{entrada.anulacion?.codigo}):</strong> {entrada.anulacion?.motivo}
                        <div className="text-[9px] text-red-700 mt-0.5">
                          Anulado por: {entrada.anulacion?.anuladoPor} el {entrada.anulacion?.anuladoEn}
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Motivo y Anamnesis */}
                        <div className="mb-2">
                          <span className="text-slate-500 font-semibold block">Motivo de Consulta y Anamnesis:</span>
                          <p className="text-slate-800 italic">&ldquo;{entrada.motivo}&rdquo;</p>
                        </div>

                        {/* Signos Vitales si existen */}
                        {entrada.signosVitales && (
                          <div className="bg-slate-50 border border-slate-200 rounded p-1.5 mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[9px]">
                            <div><span className="text-slate-500">P/A:</span> <strong className="text-slate-800">{entrada.signosVitales.presionArterial}</strong></div>
                            <div><span className="text-slate-500">FC:</span> <strong className="text-slate-800">{entrada.signosVitales.frecuenciaCardiaca} lpm</strong></div>
                            <div><span className="text-slate-500">SatO2:</span> <strong className="text-slate-800">{entrada.signosVitales.saturacionOxigeno}%</strong></div>
                            <div><span className="text-slate-500">IMC:</span> <strong className="text-slate-800">{entrada.signosVitales.imc}</strong></div>
                          </div>
                        )}

                        {/* Diagnósticos */}
                        {entrada.diagnosticos && entrada.diagnosticos.length > 0 && (
                          <div className="mb-2">
                            <span className="text-slate-500 font-semibold block">Diagnóstico(s) CIE-10:</span>
                            <ul className="list-disc list-inside space-y-0.5 text-slate-800">
                              {entrada.diagnosticos.map((dx, i) => (
                                <li key={i}>
                                  <span className="font-mono font-bold text-[#1a446c]">{dx.codigo}</span> - {dx.descripcion} ({dx.tipo})
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Prescripción / Receta Médica */}
                        {entrada.receta && (
                          <div className="bg-slate-50 border border-slate-200 rounded p-2 text-[9px]">
                            <div className="flex items-center justify-between border-b border-slate-200 pb-1 mb-1">
                              <strong className="text-slate-700">Tratamiento Farmacológico ({entrada.receta.codigo})</strong>
                              <span className="text-slate-500">Vigencia: {entrada.receta.vigencia}</span>
                            </div>
                            <div className="space-y-1">
                              {entrada.receta.medicamentos.map((med, mIdx) => (
                                <div key={mIdx}>
                                  <p className="font-bold text-slate-800">{med.nombre}</p>
                                  <p className="text-slate-600">{med.dosis}</p>
                                </div>
                              ))}
                            </div>
                            {entrada.receta.indicacionesNoFarmacologicas && (
                              <div className="mt-1.5 pt-1 border-t border-slate-200 text-slate-600">
                                <strong>Indicaciones no farmacológicas:</strong> {entrada.receta.indicacionesNoFarmacologicas}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Estudios y Laboratorio */}
        <div className="mb-6 break-inside-avoid">
          <h3 className="text-[10px] font-bold text-[#1a446c] uppercase tracking-wider mb-2 border-b border-slate-200 pb-1">
            III. Exámenes y Estudios de Laboratorio Clínico
          </h3>
          {listaEstudios && listaEstudios.length > 0 ? (
            <table className="w-full text-left text-[9px] border-collapse border border-slate-300">
              <thead className="bg-slate-100 text-slate-700 uppercase font-bold">
                <tr>
                  <th className="p-1.5 border border-slate-300">Fecha</th>
                  <th className="p-1.5 border border-slate-300">N.° Orden</th>
                  <th className="p-1.5 border border-slate-300">Prueba / Estudio</th>
                  <th className="p-1.5 border border-slate-300">Resultado / Valores</th>
                  <th className="p-1.5 border border-slate-300 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {listaEstudios.map((est) => (
                  <tr key={est.id}>
                    <td className="p-1.5 border border-slate-300 font-mono">{est.fecha}</td>
                    <td className="p-1.5 border border-slate-300 font-mono">{est.orden}</td>
                    <td className="p-1.5 border border-slate-300 font-bold text-slate-800">{est.titulo}</td>
                    <td className="p-1.5 border border-slate-300">
                      {est.valores && est.valores.length > 0 ? (
                        <div className="space-y-0.5">
                          {est.valores.map((v, i) => (
                            <span key={i} className="inline-block mr-2 text-[9px]">
                              {v.nombre}: <strong>{v.valor}</strong> <span className="text-slate-400">({v.ref})</span>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span>{est.resumen || "Resultados validados por laboratorio"}</span>
                      )}
                    </td>
                    <td className="p-1.5 border border-slate-300 text-center font-bold text-emerald-700">
                      {est.estado === "listo" ? "Validado" : "Pendiente"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-slate-500 italic py-1 text-[10px]">No registra exámenes de laboratorio asociados.</p>
          )}
        </div>

        {/* Pie de Página Formal y Firma */}
        <footer className="border-t-2 border-slate-300 pt-3 mt-6 text-[9px] text-slate-500 break-inside-avoid">
          <div className="grid grid-cols-2 gap-8 items-end mb-4">
            <div>
              <p className="font-semibold text-slate-700">Validez y Marco Legal del Documento:</p>
              <p className="mt-0.5 leading-tight">
                El presente resumen de Historia Clínica Electrónica se expide en cumplimiento de la Ley General de Salud N.° 26842, Ley N.° 29733 de Protección de Datos Personales, y la Norma Técnica de Salud NTS N.° 139-MINSA/DGIEM para la Gestión de la Historia Clínica. Los registros electrónicos cuentan con firma digital y sello de tiempo inmutable.
              </p>
            </div>
            <div className="text-center">
              <div className="border-b border-dashed border-slate-400 w-48 mx-auto mb-1"></div>
              <p className="font-bold text-slate-800">Dirección Médica / Jefatura de Archivo Clínico</p>
              <p className="text-[8px] text-slate-400">Clínica San Rafael S.A.C. · Sede San Borja</p>
            </div>
          </div>
          <div className="flex justify-between items-center text-[8px] text-slate-400 border-t border-slate-200 pt-1 font-mono">
            <span>Página 1 de 1 · Sistema Integrado de Gestión Clínica (SIGC v4.8)</span>
          </div>
        </footer>
      </section>
      )}

      {/* ── PANTALLA WEB INTERACTIVA (100% Oculta al imprimir) ──────────────── */}
      <div className="pantalla-web print:hidden">
        <main className="w-full bg-surface min-h-screen">
          <div className="flex flex-col w-full">
            {/* Context bar / Breadcrumb y Buscador de Paciente */}
            <div className="px-gutter-desktop py-space-sm bg-surface-container-low flex flex-wrap items-center justify-between gap-space-md border-b border-outline-variant/30 print:hidden">
              <div className="flex items-center gap-space-xs text-on-surface-variant font-label-sm text-label-sm">
                <span className="material-symbols-outlined text-[16px] text-secondary">folder_shared</span>
                <span>Módulo Asistencial</span>
                <span className="text-outline">/</span>
                <span className="text-primary font-bold">Historia Clínica Electrónica Unificada</span>
                <span className="text-outline">/</span>
                {historia && <span className="font-mono text-outline">{historia.numeroHc}</span>}
              </div>

              {/* Selector / Combobox de Paciente por DNI */}
              <div className="flex items-center gap-space-sm flex-wrap">
                <div className="flex items-center gap-2 bg-surface-container-lowest px-3 py-1.5 rounded-xl border border-outline-variant shadow-xs">
                  <span className="material-symbols-outlined text-[20px] text-primary">person_search</span>
                  <label htmlFor="select-paciente-dni" className="font-label-sm text-label-sm font-semibold text-on-surface">
                    Paciente / DNI:
                  </label>
                  <input
                    id="select-paciente-dni"
                    type="text"
                    list="lista-pacientes-dni"
                    value={dniBusqueda}
                    placeholder="Ingrese o elija DNI..."
                    onChange={(e) => setDniBusqueda(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && dniBusqueda.trim()) {
                        cargarHistoria(dniBusqueda.trim());
                      }
                    }}
                    className="w-36 h-8 px-2 bg-surface-container-low rounded-lg text-body-sm font-mono text-on-surface font-semibold focus:outline-none focus:ring-1 focus:ring-primary border border-outline-variant/40"
                  />
                  <datalist id="lista-pacientes-dni">
                    {sugeridos.map((p) => (
                      <option key={p.id} value={p.numeroDocumento}>
                        {p.nombreCompleto}
                      </option>
                    ))}
                  </datalist>
                  <button
                    type="button"
                    onClick={() => dniBusqueda.trim() && cargarHistoria(dniBusqueda.trim())}
                    disabled={cargandoPaciente || !dniBusqueda.trim()}
                    className="h-8 px-3 bg-primary hover:bg-primary-container text-on-primary rounded-lg font-label-sm text-label-sm font-semibold transition-colors flex items-center gap-1 disabled:opacity-40"
                  >
                    <span>{cargandoPaciente ? "Cargando..." : "Consultar"}</span>
                    <span className="material-symbols-outlined text-[16px]">search</span>
                  </button>
                </div>

              </div>
            </div>

            {errorBusqueda && (
              <div className="mx-gutter-desktop mt-3 p-3 bg-error-container text-on-error-container rounded-xl flex items-center gap-2 print:hidden">
                <span className="material-symbols-outlined text-error text-[20px]">error</span>
                <span className="text-body-sm font-medium">{errorBusqueda}</span>
              </div>
            )}

            {!historia && !cargandoPaciente && (
              <div data-testid="historia-vacia" className="mx-gutter-desktop mt-space-lg bg-surface-container-lowest rounded-xl shadow-sm py-16 flex flex-col items-center text-center gap-space-sm">
                <span className="material-symbols-outlined text-[48px] text-outline">folder_shared</span>
                <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">Seleccione un paciente</h2>
                <p className="font-body-md text-body-md text-on-surface-variant max-w-md">
                  Escriba o elija el DNI arriba, o abra la historia desde el Directorio de Pacientes.
                </p>
              </div>
            )}

            {historia && (
            <>
            {/* Dossier del paciente */}
            <div className="px-gutter-desktop pt-space-md pb-space-sm">
              <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col gap-space-md border border-outline-variant/30">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md pb-space-md border-b border-outline-variant/20">
                  <div className="flex flex-wrap items-center gap-space-md">
                    <div className="relative">
                      <div className="w-14 h-14 rounded-full bg-primary-fixed flex items-center justify-center text-primary font-display-lg text-headline-lg shadow-inner font-bold uppercase">
                        {historia.nombres ? `${historia.nombres.charAt(0)}${historia.apellidos ? historia.apellidos.charAt(0) : ''}` : "PT"}
                      </div>
                      <span
                        className="absolute -bottom-1 -right-1 bg-tertiary text-on-tertiary rounded-full p-0.5 material-symbols-outlined text-[14px]"
                        title="Paciente Activo"
                      >
                        check
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <div className="flex flex-wrap items-center gap-space-sm">
                        <h1 className="font-headline-lg text-headline-lg text-primary tracking-tight font-bold">
                          {historia.nombres} {historia.apellidos}
                        </h1>
                        <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm text-label-sm shadow-sm font-semibold">
                          #{historia.numeroHc}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-secondary-fixed text-on-secondary-fixed font-label-sm text-label-sm font-semibold">
                          {historia.convenio}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-space-md gap-y-1 mt-1 text-on-surface-variant font-body-sm text-body-sm">
                        <span className="flex items-center gap-1 font-mono">
                          <span className="material-symbols-outlined text-[16px] text-outline">badge</span>
                          DNI: <strong>{historia.numeroDocumento}</strong>
                        </span>
                        <span>·</span>
                        <span className="flex items-center gap-1">
                          <span className="material-symbols-outlined text-[16px] text-outline">calendar_today</span>
                          {historia.edad ?? "—"} años ({historia.fechaNacimiento ? historia.fechaNacimiento.slice(0, 10) : "sin fecha"})
                        </span>
                        <span>·</span>
                        <span className="flex items-center gap-1">
                          <span className="material-symbols-outlined text-[16px] text-outline">female</span>
                          {historia.sexo}
                        </span>
                        <span>·</span>
                        <span className="flex items-center gap-1">
                          <span className="material-symbols-outlined text-[16px] text-outline">bloodtype</span>
                          {historia.grupoSanguineo}
                        </span>
                        <span>·</span>
                        <span className="text-tertiary font-semibold flex items-center gap-1">
                          <span className="material-symbols-outlined text-[15px]">verified_user</span>
                          Póliza EPS: {historia.poliza}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Acciones superiores */}
                  <div className="flex items-center gap-space-sm self-start lg:self-center print:hidden">
                    <button
                      onClick={() => window.print()}
                      className="min-h-[44px] px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-primary font-label-lg text-label-lg flex items-center gap-space-xs transition-colors shadow-sm"
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[20px]">print</span>
                      <span>Imprimir Resumen</span>
                    </button>
                    <button
                      onClick={() => setModalConsultaOpen(true)}
                      className="min-h-[44px] px-space-lg rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-lg text-label-lg flex items-center gap-space-xs shadow-md transition-all active:scale-[0.99]"
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[20px]">add_circle</span>
                      <span>+ Nueva consulta médica</span>
                    </button>
                  </div>
                </div>

                {/* Tira de Alertas Críticas (Alergias) - Solo se muestra si el paciente tiene alertas registradas */}
                {historia.alertasCriticas && historia.alertasCriticas.length > 0 && (
                  <div className="bg-error-container text-on-error-container p-space-md rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-space-sm shadow-inner">
                    <div className="flex items-center gap-space-sm">
                      <div className="w-8 h-8 rounded-full bg-error text-on-error flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-[20px]">warning</span>
                      </div>
                      <div>
                        <span className="font-label-lg text-label-lg font-bold uppercase tracking-wider text-error">
                          Alertas Médicas Críticas:
                        </span>
                        <div className="flex flex-wrap items-center gap-space-xs mt-1">
                          {historia.alertasCriticas.map((alerta) => (
                            <span
                              key={alerta}
                              className="px-2.5 py-1 rounded bg-error text-on-error font-label-sm text-label-sm flex items-center gap-1 shadow-sm font-semibold"
                            >
                              <span className="material-symbols-outlined text-[14px]">dangerous</span>
                              {alerta}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Banner de Auditoría Legal */}
                <div className="bg-surface-container p-space-sm rounded-lg flex items-center justify-between gap-space-sm text-on-surface-variant font-caption text-caption">
                  <div className="flex items-center gap-space-xs">
                    <span className="material-symbols-outlined text-[18px] text-secondary">gavel</span>
                    <span>
                      <strong>Bitácora de auditoría activa:</strong> Su acceso a esta historia clínica queda
                      registrado con ID:{" "}
                      <span className="font-mono font-semibold text-primary">
                        {user ? `${user.nombres} ${user.apellidos}` : "Diego Ramos"} ({user?.rol || "Admisión"} / Consulta asistida)
                      </span>{" "}
                      conforme a la Ley N.° 29733 de Protección de Datos Personales y NTS N° 139-MINSA.
                    </span>
                  </div>

                </div>
              </div>
            </div>

            {/* Barra de Filtros y Vistas */}
            <div className="px-gutter-desktop py-space-sm flex flex-wrap items-center justify-between gap-space-md print:hidden">
              <div className="flex flex-wrap items-center gap-space-sm">
                <div className="flex items-center gap-space-xs bg-surface-container-lowest px-3 py-1.5 rounded-lg shadow-sm border border-outline-variant/30">
                  <label
                    className="font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1"
                    htmlFor="filtro-especialidad"
                  >
                    <span className="material-symbols-outlined text-[18px] text-outline">tune</span>
                    Especialidad:
                  </label>
                  <select
                    className="bg-transparent font-label-md text-label-md text-on-surface font-semibold focus:outline-none cursor-pointer pr-4"
                    id="filtro-especialidad"
                    value={filtroEspecialidad}
                    onChange={(e) => setFiltroEspecialidad(e.target.value)}
                  >
                    <option value="todas">Todas las especialidades ({historia.entradas.length} entradas)</option>
                    {especialidades.map(([nombre, cantidad]) => (
                      <option key={nombre} value={nombre}>
                        {nombre} ({cantidad})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-space-xs bg-surface-container-lowest px-3 py-1.5 rounded-lg shadow-sm border border-outline-variant/30">
                  <span className="material-symbols-outlined text-[18px] text-outline">calendar_month</span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">Rango:</span>
                  <span className="font-label-md text-label-md text-on-surface font-semibold">
                    Año 2026 (Completo)
                  </span>
                </div>
              </div>

              {/* Toggle de entradas anuladas */}
              <div className="flex items-center gap-space-sm bg-surface-container-lowest px-4 py-2 rounded-lg shadow-sm border border-outline-variant/30">
                <span className="material-symbols-outlined text-[20px] text-error">history_toggle_off</span>
                <span className="font-label-md text-label-md text-on-surface">Mostrar entradas anuladas</span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    checked={mostrarAnuladas}
                    onChange={(e) => setMostrarAnuladas(e.target.checked)}
                    className="sr-only peer"
                    id="toggle-anuladas"
                    type="checkbox"
                  />
                  <div className="w-11 h-6 bg-surface-variant peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                </label>
                <span className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-error-container text-on-error-container font-mono">
                  {totalAnuladas} AUDITADA{totalAnuladas !== 1 ? "S" : ""}
                </span>
              </div>
            </div>

            {/* Split Layout 2 Columnas */}
            <div className="px-gutter-desktop py-space-sm pb-space-xl grid grid-cols-1 lg:grid-cols-12 gap-space-lg">
              {/* ── COLUMNA IZQUIERDA: CRONOLOGÍA (8 COLS) ──────────────────── */}
              <div className="lg:col-span-8 flex flex-col gap-space-md">
                <div className="flex items-center justify-between pb-space-xs">
                  <div className="flex items-center gap-space-xs">
                    <span className="material-symbols-outlined text-primary text-[24px]">timeline</span>
                    <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                      Cronología Unificada de Consultas
                    </h2>
                  </div>
                  <span className="font-caption text-caption text-on-surface-variant">
                    Orden cronológico descendente (Más reciente a más antigua)
                  </span>
                </div>

                {/* Timeline Stream */}
                {entradasFiltradas.length === 0 ? (
                  <div className="bg-surface-container-lowest border border-dashed border-outline-variant rounded-2xl p-space-xl flex flex-col items-center justify-center text-center gap-space-md py-12">
                    <div className="w-16 h-16 rounded-full bg-surface-container flex items-center justify-center text-outline">
                      <span className="material-symbols-outlined text-[36px]">folder_off</span>
                    </div>
                    <div className="flex flex-col gap-1 max-w-md">
                      <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                        Sin cronología de consultas registrada
                      </h3>
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        Este paciente no cuenta con atenciones ni consultas médicas previas registradas en su historia clínica electrónica unificada.
                      </p>
                    </div>
                    <button
                      onClick={() => setModalConsultaOpen(true)}
                      className="mt-2 min-h-[44px] px-space-lg rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-label-md flex items-center gap-2 shadow-sm transition-all"
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[20px]">add_circle</span>
                      <span>Registrar primera consulta médica</span>
                    </button>
                  </div>
                ) : (
                  <div className="relative flex flex-col gap-space-lg">
                    <div className="absolute left-6 top-8 bottom-8 w-0.5 bg-surface-variant hidden sm:block"></div>

                    {entradasFiltradas.map((entrada) => {
                    const esAnulada = entrada.estado === "anulada";

                    if (esAnulada) {
                      return (
                        <div key={entrada.id} className="relative flex flex-col sm:flex-row gap-space-md">
                          <div className="sm:flex flex-col items-center shrink-0 hidden z-10">
                            <div className="w-12 h-12 rounded-full bg-error-container text-error flex items-center justify-center shadow-sm">
                              <span className="material-symbols-outlined text-[24px]">block</span>
                            </div>
                            <span className="text-[11px] font-bold uppercase text-error mt-1">ANULADA</span>
                          </div>

                          <div className="flex-1 bg-surface-container rounded-xl shadow-sm p-space-lg flex flex-col gap-space-md relative overflow-hidden border border-error/30">
                            <div className="h-1.5 bg-error -mt-space-lg -mx-space-lg mb-space-xs"></div>

                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-space-sm">
                              <div className="flex flex-col gap-1">
                                <div className="flex flex-wrap items-center gap-space-sm">
                                  <span className="px-3 py-1 rounded bg-error text-on-error font-label-md text-label-md font-bold tracking-wider flex items-center gap-1 shadow-sm">
                                    <span className="material-symbols-outlined text-[18px]">cancel</span>
                                    ENTRADA ANULADA
                                  </span>
                                  <span className="font-mono text-caption text-error font-bold">
                                    REGISTRO INVALIDADO {entrada.anulacion?.codigo || "#ANUL-2026"}
                                  </span>
                                </div>
                                <h3 className="font-headline-sm text-headline-sm text-on-surface line-through opacity-60">
                                  {entrada.medicoNombre} ({entrada.especialidad})
                                </h3>
                              </div>
                              <div className="text-left sm:text-right flex flex-col opacity-75">
                                <span className="font-label-sm text-label-sm text-on-surface">
                                  Fecha original: {entrada.fecha}
                                </span>
                                <span className="font-caption text-caption text-on-surface-variant">
                                  {entrada.consultorio}
                                </span>
                              </div>
                            </div>

                            {/* Detalle de auditoría */}
                            <div className="bg-error-container text-on-error-container p-space-md rounded-lg flex flex-col gap-1.5 shadow-sm">
                              <div className="flex items-center gap-space-xs font-label-md text-label-md font-bold">
                                <span className="material-symbols-outlined text-[18px] text-error">
                                  assignment_late
                                </span>
                                <span>Trazabilidad de la Auditoría Médica:</span>
                              </div>
                              <div className="font-body-sm text-body-sm">
                                <strong>Anulado formalmente por:</strong> {entrada.anulacion?.anuladoPor} el{" "}
                                <span className="font-mono">{entrada.anulacion?.anuladoEn}</span>.
                              </div>
                              <div className="font-body-sm text-body-sm bg-surface-container-lowest/80 p-space-sm rounded mt-1 text-on-surface">
                                <strong>Motivo de anulación registrado:</strong>{" "}
                                <span className="text-error font-medium">
                                  &ldquo;{entrada.anulacion?.motivo}&rdquo;
                                </span>
                              </div>
                            </div>

                            {/* Contenido original tachado */}
                            <div className="bg-surface-container-low p-space-md rounded-lg opacity-60 select-none">
                              <div className="font-label-sm text-label-sm text-outline uppercase tracking-wider mb-1 line-through">
                                Contenido Original Invalidado (Solo lectura legal):
                              </div>
                              <div className="flex flex-col gap-1 line-through text-on-surface-variant font-body-sm text-body-sm">
                                {entrada.anulacion?.diagnosticoErroneo && (
                                  <p>
                                    <strong>Diagnóstico Erróneo:</strong> {entrada.anulacion.diagnosticoErroneo}
                                  </p>
                                )}
                                {entrada.anulacion?.prescripcionCancelada && (
                                  <p>
                                    <strong>Prescripción Errónea Inicial:</strong>{" "}
                                    {entrada.anulacion.prescripcionCancelada}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-caption font-caption text-on-surface-variant border-t border-outline-variant/20 pt-2">
                              <span className="flex items-center gap-1">
                                <span className="material-symbols-outlined text-[16px] text-error">policy</span>
                                Firma de auditoría archivada ante Comité de Ética Clínica San Borja.
                              </span>
                              <span className="font-mono text-outline">HASH: 8F2A90...E41</span>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    // Entrada activa normal
                    return (
                      <div key={entrada.id} className="relative flex flex-col sm:flex-row gap-space-md">
                        <div className="sm:flex flex-col items-center shrink-0 hidden z-10">
                          <div className="w-12 h-12 rounded-full bg-primary text-on-primary flex items-center justify-center shadow-md">
                            <span className="material-symbols-outlined text-[24px]">
                              {entrada.especialidad.includes("Cardio") ? "cardiology" : "medical_services"}
                            </span>
                          </div>
                          <span className="text-[11px] font-bold uppercase text-primary mt-1">2026</span>
                        </div>

                        <div className="flex-1 bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col gap-space-md hover:shadow-md transition-shadow border border-outline-variant/30">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-space-sm pb-space-sm border-b border-outline-variant/20">
                            <div className="flex flex-col">
                              <div className="flex flex-wrap items-center gap-space-xs">
                                <span className="px-2 py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm font-semibold">
                                  {entrada.especialidad}
                                </span>
                                <span className="text-on-surface-variant font-caption text-caption">
                                  {entrada.consultorio}
                                </span>
                                <span className="text-tertiary font-label-sm text-label-sm flex items-center gap-1 font-semibold">
                                  <span className="material-symbols-outlined text-[14px]">check_circle</span>
                                  Cerrada &amp; Firmada
                                </span>
                              </div>
                              <h3 className="font-headline-sm text-headline-sm text-primary mt-1 font-bold">
                                {entrada.medicoNombre}
                              </h3>
                              <span className="font-caption text-caption text-outline">
                                CMP: {entrada.cmp} {entrada.rne ? `· RNE: ${entrada.rne}` : ""}
                              </span>
                            </div>
                            <div className="text-left sm:text-right flex flex-col">
                              <span className="font-label-lg text-label-lg text-on-surface font-bold">
                                {entrada.fecha}
                              </span>
                              <span className="font-caption text-caption text-on-surface-variant">
                                {entrada.hora} · Duración: {entrada.duracion}
                              </span>
                            </div>
                          </div>

                          {/* Motivo de consulta */}
                          <div className="bg-surface-container-low p-space-sm rounded-lg flex flex-col gap-1 border border-outline-variant/20">
                            <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
                              Motivo de consulta y Anamnesis:
                            </span>
                            <p className="font-body-md text-body-md text-on-surface">
                              &ldquo;{entrada.motivo}&rdquo;
                            </p>
                            {entrada.examenFisico && (
                              <p className="font-body-sm text-body-sm text-on-surface-variant">
                                <strong>Examen físico:</strong> {entrada.examenFisico}
                              </p>
                            )}
                          </div>

                          {/* Signos Vitales (si existen) */}
                          {entrada.signosVitales && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-space-sm py-1">
                              <div className="p-space-sm rounded-lg bg-surface-container flex flex-col">
                                <span className="font-caption text-caption text-on-surface-variant">
                                  P/A Arterial
                                </span>
                                <span className="font-label-lg text-label-lg text-error font-bold">
                                  {entrada.signosVitales.presionArterial}
                                </span>
                                <span className="text-[11px] text-error font-semibold">
                                  {entrada.signosVitales.paEstado}
                                </span>
                              </div>
                              <div className="p-space-sm rounded-lg bg-surface-container flex flex-col">
                                <span className="font-caption text-caption text-on-surface-variant">
                                  Frec. Cardíaca
                                </span>
                                <span className="font-label-lg text-label-lg text-on-surface font-bold">
                                  {entrada.signosVitales.frecuenciaCardiaca} lpm
                                </span>
                                <span className="text-[11px] text-tertiary font-semibold">
                                  {entrada.signosVitales.fcEstado}
                                </span>
                              </div>
                              <div className="p-space-sm rounded-lg bg-surface-container flex flex-col">
                                <span className="font-caption text-caption text-on-surface-variant">Sat. O2</span>
                                <span className="font-label-lg text-label-lg text-on-surface font-bold">
                                  {entrada.signosVitales.saturacionOxigeno} %
                                </span>
                                <span className="text-[11px] text-tertiary font-semibold">
                                  {entrada.signosVitales.satEstado}
                                </span>
                              </div>
                              <div className="p-space-sm rounded-lg bg-surface-container flex flex-col">
                                <span className="font-caption text-caption text-on-surface-variant">IMC</span>
                                <span className="font-label-lg text-label-lg text-on-surface font-bold">
                                  {entrada.signosVitales.imc} kg/m²
                                </span>
                                <span className="text-[11px] text-on-surface-variant font-semibold">
                                  {entrada.signosVitales.imcEstado}
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Diagnósticos CIE-10 */}
                          <div className="flex flex-col gap-1">
                            <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
                              Diagnóstico Principal (CIE-10):
                            </span>
                            <div className="flex flex-wrap items-center gap-space-xs">
                              {entrada.diagnosticos.map((diag) => (
                                <span
                                  key={diag.codigo}
                                  className="px-3 py-1.5 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md flex items-center gap-1.5 shadow-sm font-semibold"
                                >
                                  <span className="material-symbols-outlined text-[18px]">verified</span>
                                  {diag.codigo} · {diag.descripcion} - {diag.tipo}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Receta Médica */}
                          {entrada.receta && (
                            <div className="rounded-lg bg-surface-container-low p-space-md flex flex-col gap-space-sm border border-outline-variant/20">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-space-xs text-primary font-label-md text-label-md font-bold">
                                  <span className="material-symbols-outlined text-[20px]">prescriptions</span>
                                  <span>Plan Terapéutico y Receta Electrónica ({entrada.receta.codigo})</span>
                                </div>
                                <span className="font-caption text-caption text-on-surface-variant">
                                  Vigencia: {entrada.receta.vigencia}
                                </span>
                              </div>
                              <div className="flex flex-col gap-space-xs text-body-sm text-on-surface">
                                {entrada.receta.medicamentos.map((med, idx) => (
                                  <div
                                    key={idx}
                                    className="p-2.5 rounded bg-surface-container-lowest flex items-start justify-between gap-space-sm shadow-xs border border-outline-variant/10"
                                  >
                                    <div className="flex flex-col">
                                      <span className="font-bold text-on-surface">{med.nombre}</span>
                                      <span className="text-on-surface-variant">{med.dosis}</span>
                                    </div>
                                    <span className="px-2 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed text-caption font-semibold">
                                      {med.despacho}
                                    </span>
                                  </div>
                                ))}
                              </div>
                              {entrada.receta.indicacionesNoFarmacologicas && (
                                <div className="text-caption font-caption text-on-surface-variant italic pt-1">
                                  Indicaciones no farmacológicas: {entrada.receta.indicacionesNoFarmacologicas}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Footer de acción y anulación */}
                          <div className="flex flex-wrap items-center justify-between gap-space-sm pt-space-xs border-t border-outline-variant/20">
                            <div className="flex items-center gap-2 text-caption font-caption text-outline">
                              <span className="material-symbols-outlined text-[16px]">lock</span>
                              <span>Entrada cerrada: solo puede anularse, no editarse</span>
                            </div>
                            <div className="flex items-center gap-space-sm">
                              <button
                                onClick={() => {
                                  setEntradaParaAnular(entrada);
                                  setMotivoAnulacion("");
                                  setModalAnulacionOpen(true);
                                }}
                                className="min-h-[44px] px-space-md rounded-lg text-error hover:bg-error-container hover:text-on-error-container font-label-md text-label-md flex items-center gap-1.5 transition-colors"
                                type="button"
                              >
                                <span className="material-symbols-outlined text-[18px]">rule_folder</span>
                                <span>Anular entrada clínica...</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              </div>

              {/* ── COLUMNA DERECHA: ESTUDIOS Y LABORATORIO (4 COLS) ───────── */}
              <div className="lg:col-span-4 flex flex-col gap-space-md">
                <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col gap-space-md sticky top-20 border border-outline-variant/30">
                  <div className="flex items-center justify-between pb-space-xs border-b border-outline-variant/20">
                    <div className="flex items-center gap-space-xs text-primary font-bold">
                      <span className="material-symbols-outlined text-[24px]">chips</span>
                      <h2 className="font-headline-sm text-headline-sm">Estudios y Laboratorio</h2>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-secondary-fixed text-on-secondary-fixed font-label-sm text-label-sm font-semibold">
                      {listaEstudios.length} Activo{listaEstudios.length !== 1 ? "s" : ""}
                    </span>
                  </div>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {tieneEstudios
                      ? "Pruebas vinculadas directamente al historial clínico de la sede San Borja."
                      : "No se registran órdenes ni estudios de laboratorio asociados a este paciente."}
                  </p>

                  {tieneEstudios ? (
                    <div className="flex flex-col gap-space-sm">
                      {listaEstudios.map((est) => (
                        <div
                          key={est.id}
                          className="bg-surface-container-low hover:bg-surface-container p-space-md rounded-lg flex flex-col gap-space-xs transition-colors shadow-xs border border-outline-variant/20"
                        >
                          <div className="flex items-start justify-between gap-space-xs">
                            <span className="font-label-lg text-label-lg text-on-surface font-bold">
                              {est.titulo}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-label-sm text-label-sm font-semibold flex items-center gap-1 shrink-0 ${
                                est.estado === "listo"
                                  ? "bg-tertiary-fixed text-on-tertiary-fixed"
                                  : "bg-amber-100 text-amber-900"
                              }`}
                            >
                              <span className="material-symbols-outlined text-[14px]">
                                {est.estado === "listo" ? "check" : "sync"}
                              </span>
                              {est.estado === "listo" ? "Listo / Validado" : "Pendiente en Lab"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-caption font-caption text-on-surface-variant">
                            <span>Fecha: {est.fecha}</span>
                            <span className="font-mono">{est.orden}</span>
                          </div>
                          {est.resumen && (
                            <div className="mt-1 pt-2 bg-surface-container-lowest p-2 rounded text-caption font-caption text-on-surface border border-outline-variant/10">
                              <span>{est.resumen}</span>
                            </div>
                          )}
                          <div className="mt-2 flex items-center justify-end">
                            <button
                              onClick={() => {
                                setLabInformeActual({
                                  titulo: est.titulo,
                                  orden: est.orden,
                                  fecha: est.fecha,
                                  valores: est.valores || [
                                    { nombre: est.titulo, valor: est.resumen || "Pendiente de resultado", ref: "—" },
                                  ],
                                  validadoPor: est.validadoPor ?? null,
                                });
                                setModalLabOpen(true);
                              }}
                              className="min-h-[36px] px-3 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-sm text-label-sm flex items-center gap-1 shadow-sm transition-colors"
                              type="button"
                            >
                              <span className="material-symbols-outlined text-[16px]">visibility</span>
                              <span>Ver informe</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    /* Estado vacío para pacientes sin estudios */
                    <div className="bg-surface-container-low p-space-lg rounded-xl flex flex-col items-center justify-center text-center gap-space-sm border border-outline-variant/20 py-8">
                      <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center text-outline">
                        <span className="material-symbols-outlined text-[24px]">science</span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-label-lg text-label-lg font-bold text-on-surface">
                          Sin estudios registrados
                        </span>
                        <p className="font-caption text-caption text-on-surface-variant max-w-[240px]">
                          El paciente no registra órdenes analíticas ni estudios de laboratorio en la sede.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Acceso directo a módulo de Laboratorio */}
                  <div className="pt-space-sm">
                    <button
                      onClick={() => router.push("/laboratorio")}
                      className="min-h-[44px] w-full py-2.5 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-primary font-label-lg text-label-lg flex items-center justify-center gap-space-xs transition-colors shadow-xs"
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[18px]">biotech</span>
                      <span>Ir a Módulo de Laboratorio</span>
                      <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                    </button>
                  </div>

                </div>
              </div>
            </div>
            </>
            )}
          </div>
        </main>
      </div>

      {/* ── MODAL DE ANULACIÓN INMUTABLE ────────────────────────────────────── */}
      {modalAnulacionOpen && entradaParaAnular && (
        <div className="fixed inset-0 bg-inverse-surface/60 backdrop-blur-sm z-50 flex items-center justify-center p-space-md">
          <div className="bg-surface-container-lowest w-full max-w-xl rounded-xl shadow-2xl p-space-xl flex flex-col gap-space-md border border-outline-variant/30">
            <div className="flex items-start justify-between gap-space-sm pb-space-xs border-b border-outline-variant/20">
              <div className="flex items-center gap-space-sm text-error">
                <div className="w-10 h-10 rounded-full bg-error-container text-on-error-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[24px]">gavel</span>
                </div>
                <div>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                    ¿Anular esta entrada clínica?
                  </h3>
                  <span className="font-caption text-caption text-outline font-mono">
                    {entradaParaAnular.especialidad} ({entradaParaAnular.fecha}) - {entradaParaAnular.medicoNombre}
                  </span>
                </div>
              </div>
              <button
                className="w-9 h-9 rounded-full hover:bg-surface-container flex items-center justify-center text-on-surface-variant transition-colors"
                onClick={() => setModalAnulacionOpen(false)}
                type="button"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="bg-error-container text-on-error-container p-space-md rounded-lg flex flex-col gap-1">
              <div className="flex items-center gap-space-xs font-label-md text-label-md font-bold text-error">
                <span className="material-symbols-outlined text-[18px]">warning</span>
                <span>Advertencia de Inmutabilidad Legal (NTS N° 139-MINSA):</span>
              </div>
              <p className="font-body-sm text-body-sm text-on-error-container">
                La entrada <strong>no se elimina</strong> del historial médico del paciente: quedará
                registrada permanentemente como <strong>ANULADA</strong> con su identidad, estampa de tiempo
                y este motivo en la bitácora legal auditable.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                className="font-label-md text-label-md text-on-surface flex justify-between items-center"
                htmlFor="motivo-anulacion-input"
              >
                <span>Motivo de la anulación (Obligatorio)*</span>
                <span className="font-caption text-caption text-outline font-mono">
                  {motivoAnulacion.trim().length} / 10 caracteres
                </span>
              </label>
              <textarea
                className="w-full p-space-sm rounded-lg bg-surface-container-lowest text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-error shadow-inner placeholder:text-outline resize-none border border-outline-variant"
                id="motivo-anulacion-input"
                placeholder="Especifique detalladamente la causal clínica o administrativa de anulación (ej. Registro en paciente incorrecto, error en dosificación no dispensada)..."
                rows={4}
                value={motivoAnulacion}
                onChange={(e) => setMotivoAnulacion(e.target.value)}
              />
              <span
                className={`text-[12px] italic ${
                  motivoAnulacion.trim().length >= 10
                    ? "text-tertiary font-semibold"
                    : "text-outline"
                }`}
              >
                {motivoAnulacion.trim().length >= 10
                  ? "Cumple con el requerimiento de auditoría mínima."
                  : "Debe ingresar al menos 10 caracteres descriptivos para habilitar la acción."}
              </span>
            </div>

            <div className="p-space-sm rounded bg-surface-container flex items-center justify-between text-caption font-caption text-on-surface-variant">
              <span className="flex items-center gap-1">
                <span className="material-symbols-outlined text-[16px] text-primary">person</span>
                Operador firmante:{" "}
                <strong>{user ? `${user.nombres} ${user.apellidos}` : "Diego Ramos"} ({user?.rol || "Admisión"})</strong>
              </span>
              <span className="font-mono text-outline">Token #USR-9921</span>
            </div>

            <div className="flex items-center justify-end gap-space-sm pt-space-xs border-t border-outline-variant/20">
              <button
                className="min-h-[44px] px-space-lg rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-label-lg text-label-lg transition-colors"
                onClick={() => setModalAnulacionOpen(false)}
                type="button"
              >
                Cancelar
              </button>
              <button
                disabled={motivoAnulacion.trim().length < 10 || guardandoAnulacion}
                onClick={handleConfirmarAnulacion}
                className={`min-h-[44px] px-space-lg rounded-lg bg-error text-on-error font-label-lg text-label-lg flex items-center gap-space-xs shadow-md transition-all ${
                  motivoAnulacion.trim().length >= 10
                    ? "hover:bg-on-error-container active:scale-95"
                    : "opacity-40 cursor-not-allowed"
                }`}
                type="button"
              >
                <span className="material-symbols-outlined text-[20px]">cancel</span>
                <span>{guardandoAnulacion ? "Registrando anulación..." : "Anular entrada definitivamente"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL NUEVA CONSULTA MÉDICA ────────────────────────────────────── */}
      {modalConsultaOpen && (
        <div className="fixed inset-0 bg-inverse-surface/60 backdrop-blur-sm z-50 flex items-center justify-center p-space-md">
          <div className="bg-surface-container-lowest w-full max-w-2xl rounded-2xl shadow-2xl p-space-xl flex flex-col gap-space-md border border-outline-variant/30 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3 border-outline-variant/30">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[24px]">add_circle</span>
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  Registrar Nueva Consulta Médica
                </span>
              </div>
              <button
                onClick={() => setModalConsultaOpen(false)}
                className="text-outline hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
              <div className="flex flex-col gap-1">
                <span className="font-label-sm text-label-sm text-outline uppercase">Especialidad</span>
                <p className="min-h-11 px-3 py-2 bg-surface-container-low rounded-lg font-body-md text-on-surface-variant border border-outline-variant/30 text-sm">
                  La del médico que firma la consulta (según su perfil).
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-label-sm text-label-sm text-outline uppercase">P/A Arterial</label>
                <input
                  type="text"
                  value={nuevaPa}
                  onChange={(e) => setNuevaPa(e.target.value)}
                  placeholder="120 / 80 mmHg"
                  className="h-11 px-3 bg-surface-container-low rounded-lg font-body-md text-on-surface border border-outline-variant/30 focus:border-primary"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm text-outline uppercase">Motivo de Consulta *</label>
              <input
                type="text"
                value={nuevoMotivo}
                onChange={(e) => setNuevoMotivo(e.target.value)}
                placeholder="Ej. Control de rutina y revisión de perfil lipídico..."
                className="h-11 px-3 bg-surface-container-low rounded-lg font-body-md text-on-surface border border-outline-variant/30 focus:border-primary"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm text-outline uppercase">Anamnesis / Enfermedad Actual</label>
              <textarea
                rows={3}
                value={nuevaAnamnesis}
                onChange={(e) => setNuevaAnamnesis(e.target.value)}
                placeholder="Detalle los síntomas, evolución y antecedentes referidos..."
                className="p-3 bg-surface-container-low rounded-lg font-body-md text-on-surface border border-outline-variant/30 focus:border-primary resize-none"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
              <div className="flex flex-col gap-1">
                <label className="font-label-sm text-label-sm text-outline uppercase">Diagnóstico Principal (CIE-10)</label>
                <select
                  value={nuevoCie10}
                  onChange={(e) => setNuevoCie10(e.target.value)}
                  className="h-11 px-3 bg-surface-container-low rounded-lg font-body-md text-on-surface border border-outline-variant/30 focus:border-primary"
                >
                  <option value="I10">I10 · Hipertensión esencial (primaria)</option>
                  <option value="K29.7">K29.7 · Gastritis, no especificada</option>
                  <option value="E78.5">E78.5 · Hiperlipidemia, no especificada</option>
                  <option value="J02.9">J02.9 · Faringitis aguda</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-label-sm text-label-sm text-outline uppercase">Prescripción / Medicamento</label>
                <input
                  type="text"
                  value={nuevaReceta}
                  onChange={(e) => setNuevaReceta(e.target.value)}
                  placeholder="Ej. Atorvastatina 20 mg VO c/24h"
                  className="h-11 px-3 bg-surface-container-low rounded-lg font-body-md text-on-surface border border-outline-variant/30 focus:border-primary"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-outline-variant/20">
              <button
                onClick={() => setModalConsultaOpen(false)}
                className="px-4 py-2 bg-surface-container hover:bg-surface-container-high rounded-lg font-label-md text-label-md"
              >
                Cancelar
              </button>
              <button
                disabled={!nuevoMotivo.trim() || !nuevoCie10.trim() || guardandoConsulta}
                onClick={handleGuardarNuevaConsulta}
                className="px-6 py-2 bg-primary hover:bg-primary-container text-on-primary rounded-lg font-label-md text-label-md shadow-md disabled:opacity-40"
              >
                {guardandoConsulta ? "Guardando..." : "Guardar y Firmar Consulta"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL INFORME DE LABORATORIO ───────────────────────────────────── */}
      {modalLabOpen && labInformeActual && (
        <div className="fixed inset-0 bg-inverse-surface/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest rounded-2xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4 border border-outline-variant/30">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[24px]">verified</span>
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  {labInformeActual.titulo}
                </span>
              </div>
              <button onClick={() => setModalLabOpen(false)} aria-label="Cerrar informe" className="text-outline hover:text-on-surface">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-4 bg-surface-container-low rounded-xl border border-outline-variant/30 font-mono text-xs flex flex-col gap-2">
              <div className="text-center font-bold">CLÍNICA SAN RAFAEL · LABORATORIO CLÍNICO</div>
              <div className="text-center text-on-surface-variant">Orden: {labInformeActual.orden} · Fecha: {labInformeActual.fecha}</div>
              <div className="border-t border-dashed my-2"></div>
              {labInformeActual.valores.map((v, i) => (
                <div key={i} className="flex justify-between py-1">
                  <span>{v.nombre}:</span>
                  <span><strong>{v.valor}</strong> (Ref: {v.ref})</span>
                </div>
              ))}
              <div className="border-t border-dashed my-2"></div>
              <div className="text-right text-tertiary font-bold">
                {labInformeActual.validadoPor ? `Registrado por ${labInformeActual.validadoPor}` : "Pendiente de validación"}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModalLabOpen(false)}
                className="px-4 py-2 bg-primary text-on-primary rounded-lg font-label-md text-label-md"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── TOAST DE NOTIFICACIÓN ───────────────────────────────────────────── */}
      {toast && (
        <div className="fixed bottom-6 right-6 bg-inverse-surface text-inverse-on-surface px-space-md py-space-sm rounded-xl shadow-xl flex items-center gap-space-sm z-50 animate-in fade-in slide-in-from-bottom-5">
          <span className="material-symbols-outlined text-tertiary-fixed text-[24px]">verified</span>
          <div className="flex flex-col">
            <span className="font-label-md text-label-md font-bold">{toast.titulo}</span>
            <span className="font-caption text-caption text-outline-variant">{toast.cuerpo}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function HistoriaClinicaPage() {
  return (
    <React.Suspense
      fallback={
        <div className="w-full min-h-screen flex items-center justify-center bg-surface">
          <div className="text-primary font-label-lg">Cargando Historia Clínica Electrónica...</div>
        </div>
      }
    >
      <HistoriaContent />
    </React.Suspense>
  );
}

