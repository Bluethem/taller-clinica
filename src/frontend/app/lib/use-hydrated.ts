import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * false durante el render del servidor y la hidratación; true después.
 *
 * Las páginas leen la sesión (useAuth) y el servidor siempre la ve como
 * "cargando". Con Instant Navigations la página puede hidratarse cuando la
 * sesión ya cargó en el navegador, y el HTML no coincide (hydration
 * mismatch). Usar `if (!hydrated || loading || !user)` garantiza que el
 * primer render del cliente sea idéntico al del servidor.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
