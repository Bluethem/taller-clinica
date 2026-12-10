"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/**
 * Avisos (toasts) y diálogos de confirmación del sistema, en reemplazo de
 * window.alert() / window.confirm().
 *
 *   const { avisar, confirmar } = useAvisos();
 *   avisar("exito", "Glosa registrada", "Quedó en la bitácora.");
 *   const motivo = await confirmar({ titulo: "Anular", mensaje: "...", motivo: { minimo: 10 } });
 *   if (motivo === null) return; // canceló
 */

export type TipoAviso = "exito" | "error" | "info";

interface Aviso {
  id: number;
  tipo: TipoAviso;
  titulo: string;
  cuerpo?: string;
}

export interface OpcionesConfirmar {
  titulo: string;
  mensaje: string;
  textoConfirmar?: string;
  /** Pinta el botón de confirmar en rojo (acciones destructivas). */
  peligro?: boolean;
  /** Si se indica, el diálogo pide un motivo obligatorio y lo devuelve. */
  motivo?: { etiqueta?: string; minimo: number; maximo?: number; placeholder?: string };
}

interface Confirmacion extends OpcionesConfirmar {
  resolver: (valor: string | null) => void;
}

interface AvisosApi {
  avisar: (tipo: TipoAviso, titulo: string, cuerpo?: string) => void;
  /** Resuelve con el motivo (o "" si no se pidió motivo) al confirmar, o null al cancelar. */
  confirmar: (opciones: OpcionesConfirmar) => Promise<string | null>;
}

const AvisosContext = createContext<AvisosApi | null>(null);

const ESTILO: Record<TipoAviso, { caja: string; icono: string }> = {
  exito: { caja: "bg-tertiary-fixed text-on-tertiary-fixed border-tertiary/30", icono: "task_alt" },
  error: { caja: "bg-error-container text-on-error-container border-error/30", icono: "error" },
  info: { caja: "bg-surface-container-high text-on-surface border-outline-variant", icono: "info" },
};

export function AvisosProvider({ children }: { children: React.ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null);
  const siguienteId = useRef(1);

  const cerrar = useCallback((id: number) => setAvisos((a) => a.filter((x) => x.id !== id)), []);

  const avisar = useCallback(
    (tipo: TipoAviso, titulo: string, cuerpo?: string) => {
      const id = siguienteId.current++;
      setAvisos((a) => [...a.slice(-3), { id, tipo, titulo, cuerpo }]);
      setTimeout(() => cerrar(id), tipo === "error" ? 8000 : 5000);
    },
    [cerrar],
  );

  const confirmar = useCallback(
    (opciones: OpcionesConfirmar) =>
      new Promise<string | null>((resolver) => setConfirmacion({ ...opciones, resolver })),
    [],
  );

  return (
    <AvisosContext.Provider value={{ avisar, confirmar }}>
      {children}

      <div
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-[min(380px,calc(100vw-2rem))] print:hidden"
        aria-live="polite"
      >
        {avisos.map((a) => (
          <div
            key={a.id}
            role={a.tipo === "error" ? "alert" : "status"}
            data-testid={`aviso-${a.tipo}`}
            className={`rounded-xl border shadow-lg px-4 py-3 flex items-start gap-3 ${ESTILO[a.tipo].caja}`}
          >
            <span className="material-symbols-outlined text-[20px] mt-0.5" aria-hidden="true">
              {ESTILO[a.tipo].icono}
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-label-md text-label-md font-bold">{a.titulo}</p>
              {a.cuerpo && <p className="font-body-sm text-body-sm whitespace-pre-line mt-0.5">{a.cuerpo}</p>}
            </div>
            <button type="button" onClick={() => cerrar(a.id)} aria-label="Cerrar aviso" className="opacity-70 hover:opacity-100">
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        ))}
      </div>

      {confirmacion && (
        <DialogoConfirmar
          key={confirmacion.titulo + confirmacion.mensaje}
          opciones={confirmacion}
          alCerrar={(valor) => {
            confirmacion.resolver(valor);
            setConfirmacion(null);
          }}
        />
      )}
    </AvisosContext.Provider>
  );
}

function DialogoConfirmar({
  opciones,
  alCerrar,
}: {
  opciones: OpcionesConfirmar;
  alCerrar: (valor: string | null) => void;
}) {
  const [motivo, setMotivo] = useState("");
  const pide = opciones.motivo;
  const largo = motivo.trim().length;
  const valido = !pide || (largo >= pide.minimo && largo <= (pide.maximo ?? 300));

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && alCerrar(null);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [alCerrar]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onClick={() => alCerrar(null)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialogo-confirmar-titulo"
        data-testid="dialogo-confirmar"
        className="bg-surface-container-lowest rounded-2xl max-w-md w-full p-6 shadow-2xl flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="dialogo-confirmar-titulo" className="font-headline-sm text-headline-sm text-on-surface font-bold">
          {opciones.titulo}
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant whitespace-pre-line">{opciones.mensaje}</p>
        {pide && (
          <label className="flex flex-col gap-1">
            <span className="font-label-sm text-label-sm text-on-surface-variant font-semibold">
              {pide.etiqueta ?? "Motivo"} (mínimo {pide.minimo} caracteres)
            </span>
            <textarea
              autoFocus
              data-testid="dialogo-motivo"
              rows={3}
              maxLength={pide.maximo ?? 300}
              placeholder={pide.placeholder}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className="w-full p-3 rounded-xl bg-surface-container-low text-on-surface font-body-md text-body-md border border-outline-variant focus:outline-none focus:border-primary resize-none"
            />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => alCerrar(null)}
            className="px-4 py-2 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-high"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="dialogo-aceptar"
            disabled={!valido}
            autoFocus={!pide}
            onClick={() => alCerrar(pide ? motivo.trim() : "")}
            className={`px-4 py-2 rounded-lg font-label-md text-label-md text-white disabled:opacity-40 ${
              opciones.peligro ? "bg-error hover:opacity-90" : "bg-primary hover:bg-primary-container"
            }`}
          >
            {opciones.textoConfirmar ?? "Confirmar"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function useAvisos(): AvisosApi {
  const ctx = useContext(AvisosContext);
  if (!ctx) throw new Error("useAvisos debe usarse dentro de <AvisosProvider>.");
  return ctx;
}
