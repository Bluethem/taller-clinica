const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

/** fetch con la cookie de sesión; si el API directo no responde, usa el rewrite de Next. */
export async function apiFetch(path: string, opts?: RequestInit, fallbackPath = path) {
  const requestOptions: RequestInit = { credentials: "include", ...opts };
  try {
    return await fetch(`${API}${path}`, requestOptions);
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
