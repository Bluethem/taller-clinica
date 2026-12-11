const API = process.env.NEXT_PUBLIC_API_URL || "";

/**
 * Las rutas "-api" existen solo como rewrites de Next (chocan con páginas del mismo nombre).
 * Si se llama al API directo (NEXT_PUBLIC_API_URL), se usa la ruta real del backend.
 */
export function rutaDirecta(path: string): string {
  return path.replace(/^\/(pacientes|reportes)-api(?=\/|\?|$)/, "/$1");
}

/** fetch con la cookie de sesión; si el API directo no responde, usa el rewrite de Next. */
export async function apiFetch(path: string, opts?: RequestInit, fallbackPath = path) {
  const requestOptions: RequestInit = { credentials: "include", ...opts };
  try {
    return await fetch(API ? `${API}${rutaDirecta(path)}` : path, requestOptions);
  } catch {
    return fetch(fallbackPath, requestOptions);
  }
}

/** Extrae el mensaje de error de una respuesta de NestJS. */
export async function mensajeError(r: Response): Promise<string> {
  try {
    const body = await r.json();
    const m = body?.message;
    if (Array.isArray(m)) return m.join(" ");
    if (typeof m === "string") return m;
  } catch {
    // respuesta sin JSON
  }
  return `Error ${r.status}`;
}
