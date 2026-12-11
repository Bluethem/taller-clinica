"use client";

/**
 * HU06 · Editar datos del paciente y registrar antecedentes.
 * API: GET /pacientes/:id · PUT /pacientes/:id · POST /pacientes/:id/antecedentes
 * La autoría la pone el backend con el usuario de la sesión; aquí no se envía.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, mensajeError } from "../../../lib/api";
import { validarDatosPaciente } from "../../../lib/validacion-paciente";

const ROLES_EDITAN_DATOS = ["admision", "administrador"];
const ROLES_REGISTRAN_ANTECEDENTES = ["medico", "enfermera", "admision", "administrador"];

const TIPOS_ANTECEDENTE = [
  { valor: "alergia", etiqueta: "Alergia" },
  { valor: "personal", etiqueta: "Personal" },
  { valor: "familiar", etiqueta: "Familiar" },
  { valor: "quirurgico", etiqueta: "Quirúrgico" },
  { valor: "habito", etiqueta: "Hábito" },
] as const;

const MAX_DESCRIPCION = 300;

interface Antecedente {
  id: string;
  tipo: string;
  descripcion: string;
}

interface Ficha {
  id: string;
  tipoDocumento: string;
  numeroDocumento: string;
  nombres: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  fechaNacimiento: string | null;
  sexo: string;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  canalRecordatorio: string | null;
  antecedentes: Antecedente[];
}

/** Campos editables, en el mismo formato que espera PUT /pacientes/:id. */
interface Formulario {
  tipoDocumento: string;
  numeroDocumento: string;
  nombres: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  fechaNacimiento: string;
  sexo: string;
  telefono: string;
  email: string;
  direccion: string;
  canalRecordatorio: string;
}

function formularioDesde(f: Ficha): Formulario {
  return {
    tipoDocumento: f.tipoDocumento || "DNI",
    numeroDocumento: f.numeroDocumento || "",
    nombres: f.nombres || "",
    apellidoPaterno: f.apellidoPaterno || "",
    apellidoMaterno: f.apellidoMaterno || "",
    fechaNacimiento: (f.fechaNacimiento || "").slice(0, 10),
    sexo: f.sexo || "F",
    telefono: f.telefono || "",
    email: f.email || "",
    direccion: f.direccion || "",
    canalRecordatorio: f.canalRecordatorio || "email",
  };
}

/** Mensaje de error del API (lib/api), con un texto claro para el 403. */
async function mensajeDeError(res: Response): Promise<string> {
  if (res.status === 403) return "Tu rol no tiene permiso para esta acción.";
  return mensajeError(res);
}

/** Validaciones del lado del cliente (las mismas reglas que aplica la API y la BD). */
export function validarFormulario(f: Formulario): string | null {
  if (!f.nombres.trim() || !f.apellidoPaterno.trim() || !f.numeroDocumento.trim()) {
    return "Documento, nombres y apellido paterno son obligatorios.";
  }
  if (f.tipoDocumento === "DNI" && !/^\d{8}$/.test(f.numeroDocumento.trim())) {
    return "El DNI debe tener exactamente 8 dígitos.";
  }
  if (f.canalRecordatorio === "sms" && !f.telefono.trim()) {
    return "Para recordatorios por SMS se necesita un teléfono.";
  }
  if (f.canalRecordatorio === "email" && !f.email.trim()) {
    return "Para recordatorios por correo se necesita un correo electrónico.";
  }
  return validarDatosPaciente({
    ...f,
    telefono: f.telefono || undefined,
    email: f.email || undefined,
    direccion: f.direccion || undefined,
  });
}

/** Devuelve solo los campos que cambiaron (vacío → null para los opcionales). */
export function camposCambiados(original: Formulario, actual: Formulario): Record<string, string | null> {
  const opcionales = new Set(["telefono", "email", "direccion"]);
  const cambios: Record<string, string | null> = {};
  (Object.keys(actual) as Array<keyof Formulario>).forEach((campo) => {
    const nuevo = actual[campo].trim();
    if (nuevo !== original[campo].trim()) {
      cambios[campo] = nuevo === "" && opcionales.has(campo) ? null : nuevo;
    }
  });
  return cambios;
}

interface Props {
  pacienteId: string;
  rol: string;
  onClose: () => void;
  onGuardado: (titulo: string, cuerpo: string) => void;
}

export default function EditarPacienteModal({ pacienteId, rol, onClose, onGuardado }: Props) {
  const id = encodeURIComponent(pacienteId);
  const puedeEditar = ROLES_EDITAN_DATOS.includes(rol);
  const puedeAntecedentes = ROLES_REGISTRAN_ANTECEDENTES.includes(rol);

  const [pestana, setPestana] = useState<"datos" | "antecedentes">(puedeEditar ? "datos" : "antecedentes");
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [form, setForm] = useState<Formulario | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorDatos, setErrorDatos] = useState<string | null>(null);

  const [tipoAnt, setTipoAnt] = useState<string>("alergia");
  const [descAnt, setDescAnt] = useState<string>("");
  const [guardandoAnt, setGuardandoAnt] = useState(false);
  const [errorAnt, setErrorAnt] = useState<string | null>(null);

  const cargarFicha = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const res = await apiFetch(`/pacientes-api/${id}`);
      if (!res.ok) {
        setErrorCarga(
          res.status === 404 || res.status === 400
            ? "Este paciente no está registrado en el servidor (es un dato de demostración), así que no se puede editar."
            : await mensajeDeError(res),
        );
        return;
      }
      const datos: Ficha = await res.json();
      setFicha(datos);
      setForm(formularioDesde(datos));
    } catch {
      setErrorCarga("No hay conexión con el servidor.");
    } finally {
      setCargando(false);
    }
  }, [id]);

  useEffect(() => {
    cargarFicha();
  }, [cargarFicha]);

  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", alPresionar);
    return () => window.removeEventListener("keydown", alPresionar);
  }, [onClose]);

  const original = useMemo(() => (ficha ? formularioDesde(ficha) : null), [ficha]);
  const cambios = useMemo(
    () => (original && form ? camposCambiados(original, form) : {}),
    [original, form],
  );
  const hayCambios = Object.keys(cambios).length > 0;

  const actualizarCampo = (campo: keyof Formulario, valor: string) => {
    setForm((prev) => (prev ? { ...prev, [campo]: valor } : prev));
    setErrorDatos(null);
  };

  const guardarDatos = async () => {
    if (!form) return;
    const error = validarFormulario(form);
    if (error) {
      setErrorDatos(error);
      return;
    }
    if (!hayCambios) {
      setErrorDatos("No hay cambios para guardar.");
      return;
    }
    setGuardando(true);
    setErrorDatos(null);
    try {
      const res = await apiFetch(`/pacientes-api/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambios),
      });
      if (!res.ok) {
        setErrorDatos(await mensajeDeError(res));
        return;
      }
      await cargarFicha();
      onGuardado(
        "Datos del paciente actualizados",
        `Campos modificados: ${Object.keys(cambios).length}. El cambio quedó registrado en la bitácora.`,
      );
    } catch {
      setErrorDatos("No hay conexión con el servidor.");
    } finally {
      setGuardando(false);
    }
  };

  const registrarAntecedente = async () => {
    const descripcion = descAnt.trim();
    if (!descripcion) {
      setErrorAnt("Describe el antecedente.");
      return;
    }
    if (descripcion.length > MAX_DESCRIPCION) {
      setErrorAnt(`La descripción admite hasta ${MAX_DESCRIPCION} caracteres.`);
      return;
    }
    setGuardandoAnt(true);
    setErrorAnt(null);
    try {
      const res = await apiFetch(`/pacientes-api/${id}/antecedentes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: tipoAnt, descripcion }),
      });
      if (!res.ok) {
        setErrorAnt(await mensajeDeError(res));
        return;
      }
      setDescAnt("");
      await cargarFicha();
      onGuardado("Antecedente registrado", "Quedó firmado con tu usuario y registrado en la bitácora.");
    } catch {
      setErrorAnt("No hay conexión con el servidor.");
    } finally {
      setGuardandoAnt(false);
    }
  };

  const inputCls =
    "h-9 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1a446c] disabled:opacity-60";
  const etiquetaTipo = (t: string) => TIPOS_ANTECEDENTE.find((x) => x.valor === t)?.etiqueta ?? t;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
      data-testid="modal-editar-paciente"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-editar-paciente"
        className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 id="titulo-editar-paciente" className="font-bold text-slate-800 text-base">
            {ficha ? `${ficha.nombres} ${ficha.apellidoPaterno} ${ficha.apellidoMaterno}`.trim() : "Ficha del paciente"}
          </h3>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="text-slate-400 hover:text-slate-600 text-lg font-bold"
            type="button"
          >
            ✕
          </button>
        </div>

        {cargando && <p className="text-xs text-slate-500">Cargando ficha…</p>}

        {!cargando && errorCarga && (
          <p role="alert" data-testid="error-carga" className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
            {errorCarga}
          </p>
        )}

        {!cargando && ficha && form && (
          <>
            <div className="flex gap-2 text-xs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={pestana === "datos"}
                data-testid="tab-datos"
                onClick={() => setPestana("datos")}
                className={`px-3 py-1.5 rounded-lg font-semibold ${pestana === "datos" ? "bg-[#1a446c] text-white" : "bg-slate-100 text-slate-700"}`}
              >
                Datos del paciente
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={pestana === "antecedentes"}
                data-testid="tab-antecedentes"
                onClick={() => setPestana("antecedentes")}
                className={`px-3 py-1.5 rounded-lg font-semibold ${pestana === "antecedentes" ? "bg-[#1a446c] text-white" : "bg-slate-100 text-slate-700"}`}
              >
                Antecedentes ({ficha.antecedentes.length})
              </button>
            </div>

            {pestana === "datos" && (
              <fieldset disabled={!puedeEditar || guardando} className="flex flex-col gap-3 text-xs">
                {!puedeEditar && (
                  <p className="text-slate-500" data-testid="aviso-solo-lectura">
                    Solo admisión y administración pueden modificar los datos del paciente.
                  </p>
                )}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Tipo de documento</span>
                    <select data-testid="campo-tipoDocumento" value={form.tipoDocumento} onChange={(e) => actualizarCampo("tipoDocumento", e.target.value)} className={inputCls}>
                      <option value="DNI">DNI</option>
                      <option value="CE">Carné de extranjería</option>
                      <option value="PASAPORTE">Pasaporte</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 md:col-span-2">
                    <span className="font-semibold text-slate-700">Número de documento *</span>
                    <input data-testid="campo-numeroDocumento" value={form.numeroDocumento} maxLength={15} onChange={(e) => actualizarCampo("numeroDocumento", e.target.value)} className={inputCls} />
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Nombres *</span>
                    <input data-testid="campo-nombres" value={form.nombres} maxLength={80} onChange={(e) => actualizarCampo("nombres", e.target.value)} className={inputCls} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Apellido paterno *</span>
                    <input data-testid="campo-apellidoPaterno" value={form.apellidoPaterno} maxLength={60} onChange={(e) => actualizarCampo("apellidoPaterno", e.target.value)} className={inputCls} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Apellido materno *</span>
                    <input data-testid="campo-apellidoMaterno" value={form.apellidoMaterno} maxLength={60} onChange={(e) => actualizarCampo("apellidoMaterno", e.target.value)} className={inputCls} />
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Fecha de nacimiento</span>
                    <input type="date" max={new Date().toLocaleDateString("en-CA")} data-testid="campo-fechaNacimiento" value={form.fechaNacimiento} onChange={(e) => actualizarCampo("fechaNacimiento", e.target.value)} className={inputCls} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Sexo</span>
                    <select data-testid="campo-sexo" value={form.sexo} onChange={(e) => actualizarCampo("sexo", e.target.value)} className={inputCls}>
                      <option value="F">Femenino</option>
                      <option value="M">Masculino</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Recordatorios por</span>
                    <select data-testid="campo-canalRecordatorio" value={form.canalRecordatorio} onChange={(e) => actualizarCampo("canalRecordatorio", e.target.value)} className={inputCls}>
                      <option value="email">Correo</option>
                      <option value="sms">SMS</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Teléfono</span>
                    <input type="tel" inputMode="tel" data-testid="campo-telefono" value={form.telefono} maxLength={20} onChange={(e) => actualizarCampo("telefono", e.target.value)} className={inputCls} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-semibold text-slate-700">Correo electrónico</span>
                    <input type="email" data-testid="campo-email" value={form.email} maxLength={120} onChange={(e) => actualizarCampo("email", e.target.value)} className={inputCls} />
                  </label>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="font-semibold text-slate-700">Dirección</span>
                  <input data-testid="campo-direccion" value={form.direccion} maxLength={200} onChange={(e) => actualizarCampo("direccion", e.target.value)} className={inputCls} />
                </label>

                {errorDatos && (
                  <p role="alert" data-testid="error-datos" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700">
                    {errorDatos}
                  </p>
                )}

                {puedeEditar && (
                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                    <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold">
                      Cancelar
                    </button>
                    <button
                      type="button"
                      data-testid="guardar-datos"
                      onClick={guardarDatos}
                      disabled={guardando || !hayCambios}
                      className="px-5 py-2 bg-[#1a446c] hover:bg-[#133556] text-white rounded-lg font-semibold shadow-sm disabled:opacity-50"
                    >
                      {guardando ? "Guardando…" : "Guardar cambios"}
                    </button>
                  </div>
                )}
              </fieldset>
            )}

            {pestana === "antecedentes" && (
              <div className="flex flex-col gap-3 text-xs">
                <ul className="flex flex-col gap-2" data-testid="lista-antecedentes">
                  {ficha.antecedentes.length === 0 && <li className="text-slate-500">Sin antecedentes registrados.</li>}
                  {ficha.antecedentes.map((a) => (
                    <li key={a.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex gap-2 items-start">
                      <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold shrink-0">{etiquetaTipo(a.tipo)}</span>
                      <span className="text-slate-700">{a.descripcion}</span>
                    </li>
                  ))}
                </ul>

                {puedeAntecedentes ? (
                  <div className="flex flex-col gap-2 pt-3 border-t border-slate-100">
                    <span className="font-semibold text-slate-700">Registrar antecedente</span>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                      <select
                        aria-label="Tipo de antecedente"
                        data-testid="antecedente-tipo"
                        value={tipoAnt}
                        onChange={(e) => setTipoAnt(e.target.value)}
                        className={inputCls}
                      >
                        {TIPOS_ANTECEDENTE.map((t) => (
                          <option key={t.valor} value={t.valor}>{t.etiqueta}</option>
                        ))}
                      </select>
                      <textarea
                        aria-label="Descripción del antecedente"
                        data-testid="antecedente-descripcion"
                        value={descAnt}
                        maxLength={MAX_DESCRIPCION}
                        rows={2}
                        onChange={(e) => {
                          setDescAnt(e.target.value);
                          setErrorAnt(null);
                        }}
                        placeholder="Ej. Madre con diabetes tipo 2"
                        className="md:col-span-3 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1a446c]"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">{descAnt.trim().length}/{MAX_DESCRIPCION}</span>
                      <button
                        type="button"
                        data-testid="antecedente-guardar"
                        onClick={registrarAntecedente}
                        disabled={guardandoAnt}
                        className="px-4 py-2 bg-[#1a446c] hover:bg-[#133556] text-white rounded-lg font-semibold disabled:opacity-50"
                      >
                        {guardandoAnt ? "Registrando…" : "Agregar antecedente"}
                      </button>
                    </div>
                    {errorAnt && (
                      <p role="alert" data-testid="error-antecedente" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700">
                        {errorAnt}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-slate-500">Tu rol solo puede consultar los antecedentes.</p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
