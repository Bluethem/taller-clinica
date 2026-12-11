"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/auth-context";
import { apiFetch, mensajeError } from "../../lib/api";
import { useAvisos } from "../../components/avisos";

interface Usuario {
  id: string;
  username: string;
  nombres: string;
  apellidos: string;
  email: string;
  rol: string;
  activo: boolean;
  creadoEn: string;
}

interface Rol {
  nombre: string;
  descripcion: string | null;
}

interface Evento {
  id: string;
  ocurrioEn: string;
  usuario: string | null;
  rol: string | null;
  accion: string;
  recurso: string;
  paciente: string | null;
  ip: string | null;
  detalle: unknown;
}

const ACCIONES = ["LOGIN", "LOGIN_FALLIDO", "LECTURA", "ESCRITURA", "ANULACION", "ACCESO_DENEGADO"];

const input =
  "min-h-[44px] w-full px-space-sm rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface font-body-md text-body-md";
const th = "text-left font-label-md text-label-md text-on-surface-variant py-2 pr-space-sm";
const td = "py-2 pr-space-sm font-body-md text-body-md text-on-surface align-middle";

const FORM_VACIO = { username: "", nombres: "", apellidos: "", email: "", rol: "", password: "" };

function Aviso({ tipo, texto, onClose }: { tipo: "ok" | "error"; texto: string; onClose: () => void }) {
  return (
    <div
      role={tipo === "error" ? "alert" : "status"}
      data-testid={tipo === "error" ? "admin-error" : "admin-ok"}
      className={`rounded-lg border px-space-md py-space-sm flex items-center justify-between gap-space-sm ${
        tipo === "error" ? "border-error/40 bg-error-container/40" : "border-tertiary/40 bg-tertiary-fixed/40"
      }`}
    >
      <span className="flex items-center gap-space-xs text-on-surface">
        <span className={`material-symbols-outlined ${tipo === "error" ? "text-error" : "text-tertiary"}`}>
          {tipo === "error" ? "error" : "check_circle"}
        </span>
        {texto}
      </span>
      <button type="button" onClick={onClose} className="text-on-surface-variant" aria-label="Cerrar aviso">
        <span className="material-symbols-outlined text-[18px]">close</span>
      </button>
    </div>
  );
}

function resumenDetalle(e: Evento): string {
  const d = (e.detalle ?? {}) as Record<string, unknown>;
  const partes: string[] = [];
  if (typeof d.operacion === "string") partes.push(d.operacion);
  if (typeof d.username === "string" && e.accion !== "LOGIN") partes.push(d.username);
  if (typeof d.intento_usuario === "string") partes.push(`intento: ${d.intento_usuario}`);
  const rol = d.rol as { antes?: string; despues?: string } | string | undefined;
  if (rol && typeof rol === "object") partes.push(`rol ${rol.antes} → ${rol.despues}`);
  const activo = d.activo as { despues?: boolean } | undefined;
  if (activo && typeof activo === "object") partes.push(activo.despues ? "activado" : "desactivado");
  if (typeof d.password === "string") partes.push(`contraseña ${d.password}`);
  if (Array.isArray(d.campos)) partes.push(`campos: ${d.campos.join(", ")}`);
  return partes.join(" · ");
}

export default function AdministracionPage() {
  const { user } = useAuth();
  // app-shell mantiene montadas las páginas aunque estén ocultas (navegación
  // instantánea): sin esta guarda, otro rol dispararía peticiones con 403.
  const esAdmin = user?.rol === "administrador";
  const { confirmar } = useAvisos();
  const [tab, setTab] = useState<"usuarios" | "bitacora">("usuarios");
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [roles, setRoles] = useState<Rol[]>([]);
  const [filtro, setFiltro] = useState("");
  const [aviso, setAviso] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [guardando, setGuardando] = useState(false);
  const [clave, setClave] = useState<{ usuario: Usuario; valor: string } | null>(null);

  const [eventos, setEventos] = useState<Evento[]>([]);
  const [accion, setAccion] = useState("");
  const [cargandoBitacora, setCargandoBitacora] = useState(false);

  const cargarUsuarios = useCallback(async () => {
    try {
      const [ru, rr] = await Promise.all([apiFetch("/usuarios"), apiFetch("/usuarios/roles")]);
      if (!ru.ok) throw new Error(await mensajeError(ru));
      setUsuarios(await ru.json());
      if (rr.ok) setRoles(await rr.json());
    } catch (e) {
      setAviso({ tipo: "error", texto: e instanceof Error ? e.message : "No se pudo cargar los usuarios." });
    }
  }, []);

  const cargarBitacora = useCallback(async (acc: string) => {
    setCargandoBitacora(true);
    try {
      const qs = new URLSearchParams({ limite: "100" });
      if (acc) qs.set("accion", acc);
      const r = await apiFetch(`/auditoria/recientes?${qs}`);
      if (!r.ok) throw new Error(await mensajeError(r));
      setEventos(await r.json());
    } catch (e) {
      setAviso({ tipo: "error", texto: e instanceof Error ? e.message : "No se pudo cargar la bitácora." });
    } finally {
      setCargandoBitacora(false);
    }
  }, []);

  useEffect(() => {
    if (esAdmin) cargarUsuarios();
  }, [esAdmin, cargarUsuarios]);

  useEffect(() => {
    if (esAdmin && tab === "bitacora") cargarBitacora(accion);
  }, [esAdmin, tab, accion, cargarBitacora]);

  const patch = async (u: Usuario, cambios: Record<string, unknown>, exito: string) => {
    setAviso(null);
    const r = await apiFetch(`/usuarios/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cambios),
    });
    if (!r.ok) {
      setAviso({ tipo: "error", texto: await mensajeError(r) });
      return false;
    }
    const actualizado: Usuario = await r.json();
    setUsuarios((prev) => prev.map((x) => (x.id === actualizado.id ? actualizado : x)));
    setAviso({ tipo: "ok", texto: exito });
    return true;
  };

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    setAviso(null);
    if (form.password.length < 8) {
      setAviso({ tipo: "error", texto: "La contraseña debe tener al menos 8 caracteres." });
      return;
    }
    setGuardando(true);
    try {
      const r = await apiFetch("/usuarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!r.ok) {
        setAviso({ tipo: "error", texto: await mensajeError(r) });
        return;
      }
      const nuevo: Usuario = await r.json();
      setUsuarios((prev) => [nuevo, ...prev]);
      setModal(false);
      setForm(FORM_VACIO);
      setAviso({ tipo: "ok", texto: `Usuario ${nuevo.username} creado con rol ${nuevo.rol}.` });
    } finally {
      setGuardando(false);
    }
  };

  const q = filtro.trim().toLowerCase();
  const visibles = usuarios.filter(
    (u) =>
      !q ||
      `${u.username} ${u.nombres} ${u.apellidos} ${u.email} ${u.rol}`.toLowerCase().includes(q),
  );
  const activos = usuarios.filter((u) => u.activo).length;

  return (
    <main className="w-full max-w-[1600px] mx-auto px-gutter-desktop py-space-md flex flex-col gap-space-lg">
      <section className="flex flex-wrap items-end justify-between gap-space-md">
        <div>
          <h1 className="font-headline-md text-headline-md text-on-surface">Administración del sistema</h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Usuarios, roles y bitácora de accesos (Ley N.° 29733). {activos} de {usuarios.length} usuarios activos.
          </p>
        </div>
        <div className="flex rounded-lg border border-outline-variant overflow-hidden" role="tablist">
          {(
            [
              ["usuarios", "group", "Usuarios y roles"],
              ["bitacora", "history", "Bitácora"],
            ] as const
          ).map(([id, icono, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-testid={`tab-${id}`}
              onClick={() => setTab(id)}
              className={`min-h-[44px] px-space-md flex items-center gap-space-xs font-label-md text-label-md ${
                tab === id ? "bg-primary text-on-primary" : "bg-surface-container-lowest text-on-surface-variant"
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">{icono}</span>
              {label}
            </button>
          ))}
        </div>
      </section>

      {aviso && <Aviso tipo={aviso.tipo} texto={aviso.texto} onClose={() => setAviso(null)} />}

      {tab === "usuarios" && (
        <section className="rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-space-md flex flex-col gap-space-sm">
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="relative w-full max-w-sm">
              <span className="material-symbols-outlined absolute left-2 top-1/2 -translate-y-1/2 text-[18px] text-on-surface-variant">
                search
              </span>
              <input
                data-testid="usuarios-buscar"
                className={`${input} pl-8`}
                placeholder="Buscar por usuario, nombre, correo o rol"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
              />
            </div>
            <button
              type="button"
              data-testid="usuarios-nuevo"
              onClick={() => {
                setForm({ ...FORM_VACIO, rol: roles[0]?.nombre ?? "" });
                setModal(true);
              }}
              className="min-h-[44px] px-space-md rounded-lg bg-primary text-on-primary font-label-md text-label-md flex items-center gap-space-xs"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              Nuevo usuario
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full" data-testid="tabla-usuarios">
              <thead>
                <tr className="border-b border-outline-variant/40">
                  <th className={th}>Usuario</th>
                  <th className={th}>Nombre</th>
                  <th className={th}>Correo</th>
                  <th className={th}>Rol</th>
                  <th className={th}>Estado</th>
                  <th className={th}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((u) => {
                  const yo = u.id === user?.id;
                  return (
                    <tr
                      key={u.id}
                      data-testid={`fila-${u.username}`}
                      className={`border-b border-outline-variant/20 last:border-0 ${u.activo ? "" : "opacity-60"}`}
                    >
                      <td className={`${td} font-semibold`}>
                        {u.username}
                        {yo && <span className="ml-1 font-caption text-caption text-on-surface-variant">(tú)</span>}
                      </td>
                      <td className={td}>
                        {u.nombres} {u.apellidos}
                      </td>
                      <td className={`${td} text-on-surface-variant`}>{u.email}</td>
                      <td className={td}>
                        <select
                          data-testid={`rol-${u.username}`}
                          aria-label={`Rol de ${u.username}`}
                          value={u.rol}
                          disabled={yo}
                          onChange={(e) => patch(u, { rol: e.target.value }, `Rol de ${u.username} cambiado a ${e.target.value}.`)}
                          className="min-h-[36px] px-2 rounded-lg border border-outline-variant bg-surface-container-lowest capitalize disabled:opacity-60"
                          title={yo ? "No puede cambiar su propio rol" : undefined}
                        >
                          {roles.map((r) => (
                            <option key={r.nombre} value={r.nombre}>
                              {r.nombre}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={td}>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption text-caption font-semibold ${
                            u.activo ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-surface-container-high text-on-surface-variant"
                          }`}
                        >
                          <span className="material-symbols-outlined text-[14px]">{u.activo ? "check_circle" : "block"}</span>
                          {u.activo ? "Activo" : "Inactivo"}
                        </span>
                      </td>
                      <td className={td}>
                        <div className="flex gap-space-xs">
                          <button
                            type="button"
                            data-testid={`toggle-${u.username}`}
                            disabled={yo}
                            onClick={async () => {
                              if (
                                u.activo &&
                                (await confirmar({
                                  titulo: `Desactivar a ${u.username}`,
                                  mensaje: "No podrá iniciar sesión y se cerrará su sesión activa. Puede reactivarlo después.",
                                  textoConfirmar: "Desactivar",
                                  peligro: true,
                                })) === null
                              )
                                return;
                              patch(u, { activo: !u.activo }, `${u.username} ${u.activo ? "desactivado" : "activado"}.`);
                            }}
                            className="min-h-[36px] px-space-sm rounded-lg border border-outline-variant font-label-md text-label-md disabled:opacity-40"
                          >
                            {u.activo ? "Desactivar" : "Activar"}
                          </button>
                          <button
                            type="button"
                            data-testid={`clave-${u.username}`}
                            onClick={() => setClave({ usuario: u, valor: "" })}
                            className="min-h-[36px] px-space-sm rounded-lg border border-outline-variant font-label-md text-label-md flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[16px]">key</span>
                            Clave
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {visibles.length === 0 && (
                  <tr>
                    <td colSpan={6} className={`${td} text-on-surface-variant`}>
                      Sin resultados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <details className="mt-space-sm">
            <summary className="cursor-pointer font-label-md text-label-md text-primary">Roles del sistema</summary>
            <ul className="mt-space-xs grid grid-cols-1 md:grid-cols-2 gap-space-xs">
              {roles.map((r) => (
                <li key={r.nombre} className="font-body-md text-body-md">
                  <span className="font-semibold capitalize">{r.nombre}</span>
                  <span className="text-on-surface-variant"> — {r.descripcion}</span>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      {tab === "bitacora" && (
        <section className="rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-space-md flex flex-col gap-space-sm">
          <div className="flex flex-wrap items-center gap-space-sm">
            <label className="font-label-md text-label-md text-on-surface-variant flex items-center gap-space-xs">
              Acción
              <select
                data-testid="bitacora-accion"
                value={accion}
                onChange={(e) => setAccion(e.target.value)}
                className="min-h-[40px] px-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface"
              >
                <option value="">Todas</option>
                {ACCIONES.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => cargarBitacora(accion)}
              className="min-h-[40px] px-space-sm rounded-lg border border-outline-variant font-label-md text-label-md flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[18px]">refresh</span>
              Actualizar
            </button>
            <span className="font-caption text-caption text-on-surface-variant">
              Últimos 100 eventos · registro de solo anexado (no se puede modificar ni borrar)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full" data-testid="tabla-bitacora">
              <thead>
                <tr className="border-b border-outline-variant/40">
                  <th className={th}>Fecha y hora</th>
                  <th className={th}>Usuario</th>
                  <th className={th}>Acción</th>
                  <th className={th}>Recurso</th>
                  <th className={th}>Paciente (DNI)</th>
                  <th className={th}>IP</th>
                  <th className={th}>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {cargandoBitacora && (
                  <tr>
                    <td colSpan={7} className={`${td} text-on-surface-variant`}>
                      Cargando…
                    </td>
                  </tr>
                )}
                {!cargandoBitacora &&
                  eventos.map((e) => (
                    <tr key={e.id} className="border-b border-outline-variant/20 last:border-0">
                      <td className={`${td} whitespace-nowrap tabular-nums`}>
                        {new Date(e.ocurrioEn).toLocaleString("es-PE", { timeZone: "America/Lima" })}
                      </td>
                      <td className={td}>
                        {e.usuario ?? <span className="text-on-surface-variant">—</span>}
                        {e.rol && <span className="block font-caption text-caption text-on-surface-variant capitalize">{e.rol}</span>}
                      </td>
                      <td className={td}>
                        <span
                          className={`px-2 py-0.5 rounded-full font-caption text-caption font-semibold ${
                            e.accion === "LOGIN_FALLIDO" || e.accion === "ACCESO_DENEGADO"
                              ? "bg-error-container text-on-error-container"
                              : e.accion === "ANULACION"
                                ? "bg-secondary-container text-on-secondary-container"
                                : "bg-surface-container-high text-on-surface"
                          }`}
                        >
                          {e.accion}
                        </span>
                      </td>
                      <td className={`${td} font-mono text-[13px]`}>{e.recurso}</td>
                      <td className={td}>{e.paciente ?? "—"}</td>
                      <td className={`${td} tabular-nums`}>{e.ip ?? "—"}</td>
                      <td className={`${td} text-on-surface-variant`}>{resumenDetalle(e) || "—"}</td>
                    </tr>
                  ))}
                {!cargandoBitacora && eventos.length === 0 && (
                  <tr>
                    <td colSpan={7} className={`${td} text-on-surface-variant`}>
                      Sin eventos.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {modal && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-space-md" role="dialog" aria-modal="true">
          <form
            onSubmit={crear}
            data-testid="modal-usuario"
            className="w-full max-w-lg rounded-xl bg-surface-container-lowest p-space-lg flex flex-col gap-space-sm shadow-xl"
          >
            <h2 className="font-headline-sm text-headline-sm font-bold">Nuevo usuario</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-sm">
              {(
                [
                  ["username", "Usuario", "text", "ej. jperez"],
                  ["email", "Correo", "email", "jperez@sanrafael.pe"],
                  ["nombres", "Nombres", "text", ""],
                  ["apellidos", "Apellidos", "text", ""],
                ] as const
              ).map(([campo, label, type, ph]) => (
                <label key={campo} className="flex flex-col gap-1 font-label-md text-label-md text-on-surface-variant">
                  {label}
                  <input
                    data-testid={`nuevo-${campo}`}
                    type={type}
                    required
                    placeholder={ph}
                    value={form[campo]}
                    onChange={(e) => setForm({ ...form, [campo]: e.target.value })}
                    className={input}
                  />
                </label>
              ))}
              <label className="flex flex-col gap-1 font-label-md text-label-md text-on-surface-variant">
                Rol
                <select
                  data-testid="nuevo-rol"
                  required
                  value={form.rol}
                  onChange={(e) => setForm({ ...form, rol: e.target.value })}
                  className={`${input} capitalize`}
                >
                  {roles.map((r) => (
                    <option key={r.nombre} value={r.nombre}>
                      {r.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 font-label-md text-label-md text-on-surface-variant">
                Contraseña inicial
                <input
                  data-testid="nuevo-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className={input}
                />
              </label>
            </div>
            <p className="font-caption text-caption text-on-surface-variant">
              La contraseña se guarda con Argon2id. Comuníquela al usuario por un canal seguro.
            </p>
            <div className="flex justify-end gap-space-sm pt-space-xs">
              <button
                type="button"
                onClick={() => setModal(false)}
                className="min-h-[44px] px-space-md rounded-lg border border-outline-variant font-label-md text-label-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="nuevo-guardar"
                disabled={guardando}
                className="min-h-[44px] px-space-md rounded-lg bg-primary text-on-primary font-label-md text-label-md disabled:opacity-60"
              >
                {guardando ? "Guardando…" : "Crear usuario"}
              </button>
            </div>
          </form>
        </div>
      )}

      {clave && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-space-md" role="dialog" aria-modal="true">
          <form
            data-testid="modal-clave"
            onSubmit={async (e) => {
              e.preventDefault();
              if (clave.valor.length < 8) {
                setAviso({ tipo: "error", texto: "La contraseña debe tener al menos 8 caracteres." });
                return;
              }
              const ok = await patch(clave.usuario, { password: clave.valor }, `Contraseña de ${clave.usuario.username} restablecida.`);
              if (ok) setClave(null);
            }}
            className="w-full max-w-sm rounded-xl bg-surface-container-lowest p-space-lg flex flex-col gap-space-sm shadow-xl"
          >
            <h2 className="font-headline-sm text-headline-sm font-bold">Restablecer contraseña</h2>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Usuario <span className="font-semibold text-on-surface">{clave.usuario.username}</span>. Su sesión abierta se cerrará.
            </p>
            <input
              data-testid="clave-valor"
              type="password"
              minLength={8}
              required
              autoComplete="new-password"
              placeholder="Nueva contraseña (mín. 8)"
              value={clave.valor}
              onChange={(e) => setClave({ ...clave, valor: e.target.value })}
              className={input}
            />
            <div className="flex justify-end gap-space-sm">
              <button
                type="button"
                onClick={() => setClave(null)}
                className="min-h-[44px] px-space-md rounded-lg border border-outline-variant font-label-md text-label-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="clave-guardar"
                className="min-h-[44px] px-space-md rounded-lg bg-primary text-on-primary font-label-md text-label-md"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
