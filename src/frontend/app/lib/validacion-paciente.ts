// Copia de src/backend/src/pacientes/validacion-paciente.ts: mismas reglas en el formulario y en la API.
// Si cambias una regla, cámbiala en los dos archivos.
/**
 * Reglas de los datos de un paciente, compartidas por el alta (POST) y la edición (PUT).
 *
 * Los límites de largo son los de las columnas de pacientes.paciente: así un dato
 * inválido recibe un 400 con el campo que falla, en vez de llegar a la BD y
 * convertirse en un 500 o, peor, guardarse.
 */

export const TIPOS_DOCUMENTO = ['DNI', 'CE', 'PASAPORTE'] as const;
export const LARGO_MAXIMO = {
  nombres: 80,
  apellidoPaterno: 60,
  apellidoMaterno: 60,
  email: 120,
  direccion: 200,
  alergias: 300,
} as const;
/** Nadie registrado puede haber nacido hace más de 120 años. */
export const EDAD_MAXIMA = 120;

const ETIQUETAS = {
  nombres: { campo: 'Los nombres', obligatorio: 'Los nombres son obligatorios.' },
  apellidoPaterno: { campo: 'El apellido paterno', obligatorio: 'El apellido paterno es obligatorio.' },
  apellidoMaterno: { campo: 'El apellido materno', obligatorio: 'El apellido materno es obligatorio.' },
} as const;

/** Letras (con tildes y ñ), espacios, apóstrofo, guion y punto; debe empezar con letra. */
const NOMBRE = /^\p{L}[\p{L}\p{M} '.-]*$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TELEFONO = /^\+?[0-9][0-9 -]*$/;
const DOC_ALFANUMERICO = /^[A-Za-z0-9]{6,12}$/;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface DatosPaciente {
  tipoDocumento?: unknown;
  numeroDocumento?: unknown;
  nombres?: unknown;
  apellidoPaterno?: unknown;
  apellidoMaterno?: unknown;
  fechaNacimiento?: unknown;
  sexo?: unknown;
  telefono?: unknown;
  email?: unknown;
  direccion?: unknown;
  canalRecordatorio?: unknown;
  alergias?: unknown;
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : valor == null ? '' : String(valor).trim();
}

export function validarDocumento(tipo: unknown, numero: unknown): string | null {
  const t = tipo ?? 'DNI';
  if (!TIPOS_DOCUMENTO.includes(t as never)) {
    return 'El tipo de documento debe ser DNI, CE o PASAPORTE.';
  }
  const n = texto(numero);
  if (t === 'DNI') {
    return /^\d{8}$/.test(n) ? null : 'El DNI debe tener exactamente 8 dígitos.';
  }
  return DOC_ALFANUMERICO.test(n)
    ? null
    : `El ${t === 'CE' ? 'carné de extranjería' : 'pasaporte'} debe tener entre 6 y 12 letras o números.`;
}

export function validarNombre(campo: keyof typeof ETIQUETAS, valor: unknown): string | null {
  const v = texto(valor);
  const { campo: etiqueta, obligatorio } = ETIQUETAS[campo];
  if (!v) return obligatorio;
  if (v.length > LARGO_MAXIMO[campo]) {
    return `${etiqueta} admite hasta ${LARGO_MAXIMO[campo]} caracteres.`;
  }
  if (!NOMBRE.test(v)) {
    return `${etiqueta} solo puede tener letras, espacios, apóstrofos o guiones.`;
  }
  return null;
}

/** `hoy` se puede inyectar en las pruebas; por defecto es la fecha local del servidor. */
export function validarFechaNacimiento(valor: unknown, hoy: Date = new Date()): string | null {
  const v = texto(valor);
  const m = FECHA.exec(v);
  if (!m) return 'La fecha de nacimiento es obligatoria (AAAA-MM-DD).';
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) {
    return 'La fecha de nacimiento no existe en el calendario.';
  }
  const hoyIso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  if (v > hoyIso) return 'La fecha de nacimiento no puede ser futura.';
  if (anio < hoy.getFullYear() - EDAD_MAXIMA) {
    return `La fecha de nacimiento no puede ser de hace más de ${EDAD_MAXIMA} años.`;
  }
  return null;
}

export function validarTelefono(valor: unknown): string | null {
  const v = texto(valor);
  if (!v) return null;
  const digitos = v.replace(/\D/g, '').length;
  if (!TELEFONO.test(v) || digitos < 7 || digitos > 15 || v.length > 20) {
    return 'El teléfono debe tener entre 7 y 15 dígitos (puede empezar con + y llevar espacios o guiones).';
  }
  return null;
}

export function validarEmail(valor: unknown): string | null {
  const v = texto(valor);
  if (!v) return null;
  if (v.length > LARGO_MAXIMO.email) return `El correo admite hasta ${LARGO_MAXIMO.email} caracteres.`;
  return EMAIL.test(v) ? null : 'El correo electrónico no tiene un formato válido.';
}

/**
 * Valida los campos presentes. Con `parcial` (edición) solo revisa los que llegan;
 * sin él (alta) exige los obligatorios. Devuelve el primer error o null.
 */
export function validarDatosPaciente(
  datos: DatosPaciente,
  opciones: { parcial?: boolean; hoy?: Date } = {},
): string | null {
  const { parcial = false, hoy } = opciones;
  const llega = (campo: keyof DatosPaciente) => !parcial || datos[campo] !== undefined;

  if (llega('numeroDocumento')) {
    const e = validarDocumento(datos.tipoDocumento, datos.numeroDocumento);
    if (e) return e;
  } else if (
    datos.tipoDocumento !== undefined &&
    !TIPOS_DOCUMENTO.includes(datos.tipoDocumento as never)
  ) {
    return 'El tipo de documento debe ser DNI, CE o PASAPORTE.';
  }
  for (const campo of ['nombres', 'apellidoPaterno', 'apellidoMaterno'] as const) {
    if (llega(campo)) {
      const e = validarNombre(campo, datos[campo]);
      if (e) return e;
    }
  }
  if (llega('fechaNacimiento')) {
    const e = validarFechaNacimiento(datos.fechaNacimiento, hoy);
    if (e) return e;
  }
  if (llega('sexo') && datos.sexo !== 'M' && datos.sexo !== 'F') {
    return 'El sexo es obligatorio (M o F).';
  }
  if (datos.telefono !== undefined) {
    const e = validarTelefono(datos.telefono);
    if (e) return e;
  }
  if (datos.email !== undefined) {
    const e = validarEmail(datos.email);
    if (e) return e;
  }
  if (datos.direccion != null && texto(datos.direccion).length > LARGO_MAXIMO.direccion) {
    return `La dirección admite hasta ${LARGO_MAXIMO.direccion} caracteres.`;
  }
  if (
    datos.canalRecordatorio != null &&
    datos.canalRecordatorio !== 'email' &&
    datos.canalRecordatorio !== 'sms'
  ) {
    return 'El canal de recordatorio debe ser email o sms.';
  }
  if (datos.alergias != null && texto(datos.alergias).length > LARGO_MAXIMO.alergias) {
    return `Las alergias admiten hasta ${LARGO_MAXIMO.alergias} caracteres.`;
  }
  return null;
}
