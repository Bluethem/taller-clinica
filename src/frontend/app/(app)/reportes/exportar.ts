/**
 * Exportación del reporte gerencial a SVG y PDF, sin dependencias externas.
 *
 * - SVG: se dibuja desde los datos (no es una captura de pantalla), así que es
 *   vectorial, liviano y se ve igual en cualquier visor.
 * - PDF: ese mismo SVG se pinta en un canvas y se embebe como imagen JPEG en
 *   un PDF A4 mínimo (una o varias páginas). Se usa solo para imprimir/archivar.
 */

export interface ReporteExportable {
  periodo: { desde: string; hasta: string };
  kpis: {
    citasProgramadas: number;
    inasistencias: number;
    pctInasistencia: number | null;
    esperaPromedioMin: number | null;
    totalFacturado: number;
    totalCopagos: number;
  };
  inasistencia: { mes: string; citasProgramadas: number; inasistencias: number; pctInasistencia: number }[];
  tiempoEspera: { mes: string; especialidad: string; atenciones: number; esperaPromMin: number }[];
  ocupacion: { consultorio: string; dias: number; citas: number; horasReservadas: number }[];
  ingresos: { mes: string; convenio: string; facturado: number; copagos: number }[];
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
export const fmtMes = (m: string) => {
  const [y, mm] = m.split("-");
  return `${MESES[Number(mm) - 1]} ${y}`;
};
export const soles = (n: number) =>
  `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ANCHO = 1000;
const MARGEN = 40;
const UTIL = ANCHO - MARGEN * 2;
const COLOR = {
  primario: "#1a446c",
  texto: "#1b2430",
  tenue: "#5f6b7a",
  linea: "#d7dde5",
  fondoBarra: "#e8edf3",
  fondoTarjeta: "#f5f7fa",
};
const FUENTE = "Arial, Helvetica, sans-serif";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function texto(x: number, y: number, contenido: string, attrs = ""): string {
  return `<text x="${x}" y="${y}" ${attrs}>${esc(contenido)}</text>`;
}

interface Columna {
  titulo: string;
  ancho: number;
  /** Columna con barra: valor numérico, máximo de la serie y texto a mostrar. */
  barra?: boolean;
}
type Fila = { celdas: string[]; barra?: { valor: number; max: number } };

/** Dibuja una sección (título + tabla) desde `y`; devuelve el SVG y el nuevo `y`. */
function seccion(y: number, titulo: string, columnas: Columna[], filas: Fila[]): { svg: string; y: number } {
  const partes: string[] = [];
  partes.push(texto(MARGEN, y + 20, titulo, `font-size="17" font-weight="700" fill="${COLOR.primario}"`));
  y += 36;
  let x = MARGEN;
  const xs = columnas.map((c) => {
    const actual = x;
    x += c.ancho;
    return actual;
  });
  columnas.forEach((c, i) =>
    partes.push(texto(xs[i], y + 16, c.titulo, `font-size="12" font-weight="700" fill="${COLOR.tenue}"`)),
  );
  y += 24;
  partes.push(`<line x1="${MARGEN}" x2="${MARGEN + UTIL}" y1="${y}" y2="${y}" stroke="${COLOR.linea}"/>`);
  if (filas.length === 0) {
    partes.push(texto(MARGEN, y + 22, "Sin datos en el periodo.", `font-size="13" fill="${COLOR.tenue}"`));
    return { svg: partes.join(""), y: y + 44 };
  }
  for (const fila of filas) {
    columnas.forEach((c, i) => {
      const valor = fila.celdas[i] ?? "";
      if (c.barra && fila.barra) {
        const anchoBarra = c.ancho - 110;
        const pct = fila.barra.max > 0 ? Math.max(0.02, fila.barra.valor / fila.barra.max) : 0;
        partes.push(
          `<rect x="${xs[i]}" y="${y + 9}" width="${anchoBarra}" height="8" rx="3" fill="${COLOR.fondoBarra}"/>`,
          `<rect x="${xs[i]}" y="${y + 9}" width="${(anchoBarra * Math.min(1, pct)).toFixed(1)}" height="8" rx="3" fill="${COLOR.primario}"/>`,
          texto(xs[i] + c.ancho - 4, y + 18, valor, `font-size="13" fill="${COLOR.texto}" text-anchor="end"`),
        );
      } else {
        partes.push(texto(xs[i], y + 18, valor, `font-size="13" fill="${COLOR.texto}"`));
      }
    });
    y += 26;
    partes.push(`<line x1="${MARGEN}" x2="${MARGEN + UTIL}" y1="${y}" y2="${y}" stroke="${COLOR.linea}" stroke-opacity=".6"/>`);
  }
  return { svg: partes.join(""), y: y + 22 };
}

/** SVG autónomo del reporte (tamaño en px de `ancho` × `alto`). */
export function construirSvg(d: ReporteExportable, generado: Date = new Date()): { svg: string; ancho: number; alto: number } {
  const p: string[] = [];
  let y = MARGEN;
  p.push(texto(MARGEN, y + 12, "CLÍNICA SAN RAFAEL · SIGC", `font-size="12" font-weight="700" letter-spacing="1.5" fill="${COLOR.tenue}"`));
  p.push(texto(MARGEN, y + 44, "Reportes gerenciales", `font-size="28" font-weight="700" fill="${COLOR.texto}"`));
  p.push(
    texto(
      MARGEN,
      y + 70,
      `Periodo: ${fmtMes(d.periodo.desde)} – ${fmtMes(d.periodo.hasta)} · Generado el ${generado.toLocaleString("es-PE", {
        dateStyle: "short",
        timeStyle: "short",
      })}`,
      `font-size="13" fill="${COLOR.tenue}"`,
    ),
  );
  y += 92;

  const k = d.kpis;
  const tarjetas: Array<[string, string, string]> = [
    ["Citas programadas", String(k.citasProgramadas), "Sin contar canceladas"],
    [
      "Inasistencia",
      k.pctInasistencia === null ? "—" : `${k.pctInasistencia.toFixed(1)} %`,
      `${k.inasistencias} ${k.inasistencias === 1 ? "inasistencia" : "inasistencias"}`,
    ],
    ["Espera promedio", k.esperaPromedioMin === null ? "—" : `${k.esperaPromedioMin.toFixed(1)} min`, "Llegada → inicio de atención"],
    ["Facturado", soles(k.totalFacturado), `Copagos ${soles(k.totalCopagos)}`],
  ];
  const sep = 16;
  const anchoT = (UTIL - sep * 3) / 4;
  tarjetas.forEach(([label, valor, pista], i) => {
    const x = MARGEN + i * (anchoT + sep);
    p.push(
      `<rect x="${x}" y="${y}" width="${anchoT}" height="92" rx="10" fill="${COLOR.fondoTarjeta}" stroke="${COLOR.linea}"/>`,
      texto(x + 14, y + 24, label, `font-size="12.5" fill="${COLOR.tenue}"`),
      texto(x + 14, y + 56, valor, `font-size="24" font-weight="700" fill="${COLOR.texto}"`),
      texto(x + 14, y + 78, pista, `font-size="11.5" fill="${COLOR.tenue}"`),
    );
  });
  y += 92 + 28;

  const maxOcup = Math.max(0, ...d.ocupacion.map((o) => o.horasReservadas));
  const maxEspera = Math.max(0, ...d.tiempoEspera.map((t) => t.esperaPromMin));
  const maxIngreso = Math.max(0, ...d.ingresos.map((i) => i.facturado));

  const secciones: Array<[string, Columna[], Fila[]]> = [
    [
      "Ocupación de consultorios",
      [
        { titulo: "Consultorio", ancho: 260 },
        { titulo: "Días con citas", ancho: 160 },
        { titulo: "Citas", ancho: 140 },
        { titulo: "Horas reservadas", ancho: UTIL - 560, barra: true },
      ],
      d.ocupacion.map((o) => ({
        celdas: [o.consultorio, String(o.dias), String(o.citas), `${o.horasReservadas} h`],
        barra: { valor: o.horasReservadas, max: maxOcup },
      })),
    ],
    [
      "Inasistencia mensual",
      [
        { titulo: "Mes", ancho: 260 },
        { titulo: "Citas", ancho: 160 },
        { titulo: "Inasistencias", ancho: 140 },
        { titulo: "% inasistencia", ancho: UTIL - 560, barra: true },
      ],
      d.inasistencia.map((i) => ({
        celdas: [fmtMes(i.mes), String(i.citasProgramadas), String(i.inasistencias), `${i.pctInasistencia.toFixed(1)} %`],
        barra: { valor: i.pctInasistencia, max: 100 },
      })),
    ],
    [
      "Tiempo de espera por especialidad",
      [
        { titulo: "Mes", ancho: 130 },
        { titulo: "Especialidad", ancho: 290 },
        { titulo: "Atenciones", ancho: 140 },
        { titulo: "Espera promedio", ancho: UTIL - 560, barra: true },
      ],
      d.tiempoEspera.map((t) => ({
        celdas: [fmtMes(t.mes), t.especialidad, String(t.atenciones), `${t.esperaPromMin.toFixed(1)} min`],
        barra: { valor: t.esperaPromMin, max: maxEspera },
      })),
    ],
    [
      "Ingresos por convenio",
      [
        { titulo: "Mes", ancho: 130 },
        { titulo: "Convenio", ancho: 290 },
        { titulo: "Copagos", ancho: 140 },
        { titulo: "Facturado", ancho: UTIL - 560, barra: true },
      ],
      d.ingresos.map((i) => ({
        celdas: [fmtMes(i.mes), i.convenio, soles(i.copagos), soles(i.facturado)],
        barra: { valor: i.facturado, max: maxIngreso },
      })),
    ],
  ];
  for (const [titulo, columnas, filas] of secciones) {
    const r = seccion(y, titulo, columnas, filas);
    p.push(r.svg);
    y = r.y;
  }
  p.push(texto(MARGEN, y + 4, "SIGC · Reporte de solo lectura generado desde las vistas reportes.* (HU12).", `font-size="11" fill="${COLOR.tenue}"`));
  const alto = Math.ceil(y + MARGEN);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO}" height="${alto}" viewBox="0 0 ${ANCHO} ${alto}" font-family="${FUENTE}">` +
    `<rect width="100%" height="100%" fill="#ffffff"/>` +
    p.join("") +
    `</svg>`;
  return { svg, ancho: ANCHO, alto };
}

export function nombreArchivo(d: ReporteExportable, extension: "svg" | "pdf"): string {
  return `reporte-sigc_${d.periodo.desde}_${d.periodo.hasta}.${extension}`;
}

function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportarSvg(d: ReporteExportable) {
  const { svg } = construirSvg(d);
  descargar(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${svg}`], { type: "image/svg+xml;charset=utf-8" }), nombreArchivo(d, "svg"));
}

/** Pinta el SVG en un canvas (escala 2× para nitidez al imprimir). */
async function svgACanvas(svg: string, ancho: number, alto: number, escala = 2): Promise<HTMLCanvasElement> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("No se pudo dibujar el reporte."));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(ancho * escala);
    canvas.height = Math.round(alto * escala);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("El navegador no permite generar el PDF.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function jpegBytes(canvas: HTMLCanvasElement): Uint8Array {
  const b64 = canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * PDF mínimo (PDF 1.4) con una imagen JPEG por página, a ancho completo de A4.
 * Exportado para poder probarlo sin navegador.
 */
export function pdfDesdeJpegs(paginas: Array<{ jpeg: Uint8Array; ancho: number; alto: number }>): Uint8Array {
  const A4 = { w: 595.28, h: 841.89 };
  const enc = new TextEncoder();
  const trozos: Uint8Array[] = [];
  const offsets: number[] = [];
  let largo = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === "string" ? enc.encode(b) : b;
    trozos.push(bytes);
    largo += bytes.length;
  };
  const objeto = (n: number, cuerpo: Array<Uint8Array | string>) => {
    offsets[n] = largo;
    push(`${n} 0 obj\n`);
    cuerpo.forEach(push);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = paginas.length;
  // 1: catálogo, 2: páginas, luego por página: página, contenido, imagen.
  const idPagina = (i: number) => 3 + i * 3;
  objeto(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  objeto(2, [`<< /Type /Pages /Count ${n} /Kids [${paginas.map((_, i) => `${idPagina(i)} 0 R`).join(" ")}] >>`]);
  paginas.forEach((pg, i) => {
    const id = idPagina(i);
    const escala = Math.min(A4.w / pg.ancho, A4.h / pg.alto);
    const w = pg.ancho * escala;
    const h = pg.alto * escala;
    const contenido = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} 0 ${(A4.h - h).toFixed(2)} cm /Im0 Do Q`;
    objeto(id, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`,
    ]);
    objeto(id + 1, [`<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`]);
    objeto(id + 2, [
      `<< /Type /XObject /Subtype /Image /Width ${pg.ancho} /Height ${pg.alto} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`,
      pg.jpeg,
      "\nendstream",
    ]);
  });
  const total = 3 + n * 3;
  const inicioXref = largo;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`);

  const out = new Uint8Array(largo);
  let pos = 0;
  for (const t of trozos) {
    out.set(t, pos);
    pos += t.length;
  }
  return out;
}

export async function exportarPdf(d: ReporteExportable) {
  const { svg, ancho, alto } = construirSvg(d);
  const canvas = await svgACanvas(svg, ancho, alto);
  // Cortes de página con la proporción de A4 (en px del canvas).
  const altoPagina = Math.floor(canvas.width * (841.89 / 595.28));
  const paginas: Array<{ jpeg: Uint8Array; ancho: number; alto: number }> = [];
  for (let y = 0; y < canvas.height; y += altoPagina) {
    const h = Math.min(altoPagina, canvas.height - y);
    const trozo = document.createElement("canvas");
    trozo.width = canvas.width;
    trozo.height = h;
    const ctx = trozo.getContext("2d");
    if (!ctx) throw new Error("El navegador no permite generar el PDF.");
    ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    paginas.push({ jpeg: jpegBytes(trozo), ancho: trozo.width, alto: h });
  }
  const pdf = pdfDesdeJpegs(paginas);
  descargar(new Blob([pdf.buffer as ArrayBuffer], { type: "application/pdf" }), nombreArchivo(d, "pdf"));
}
