import { describe, expect, it } from 'vitest';
import { validarDatosPaciente } from './validacion-paciente.js';

const HOY = new Date(2026, 11, 10); // 10/12/2026, fecha local

const valido = {
  tipoDocumento: 'DNI',
  numeroDocumento: '70001234',
  nombres: 'María José',
  apellidoPaterno: "D'Ávila",
  apellidoMaterno: 'Núñez-Peña',
  fechaNacimiento: '1990-02-28',
  sexo: 'F',
  telefono: '+51 987 654 321',
  email: 'maria.davila@example.pe',
};

describe('validarDatosPaciente · alta', () => {
  it('acepta un paciente válido con tildes, ñ, apóstrofo y guion', () => {
    expect(validarDatosPaciente(valido, { hoy: HOY })).toBeNull();
  });

  it.each([
    ['correo sin dominio', { email: 'noesuncorreo' }, /correo/],
    ['correo con espacios', { email: 'a b@c.pe' }, /correo/],
    ['teléfono con letras', { telefono: 'abc' }, /teléfono/],
    ['teléfono corto', { telefono: '12345' }, /teléfono/],
    ['teléfono de 16 dígitos', { telefono: '1234567890123456' }, /teléfono/],
    ['nombre con números', { nombres: '123 $%' }, /letras/],
    ['nombres solo espacios', { nombres: '   ' }, /obligatorios/],
    ['apellido materno vacío', { apellidoMaterno: '' }, /materno es obligatorio/],
    ['nombre de 81 caracteres', { nombres: 'A'.repeat(81) }, /80 caracteres/],
    ['fecha futura', { fechaNacimiento: '2026-12-11' }, /futura/],
    ['fecha imposible', { fechaNacimiento: '2024-02-31' }, /no existe/],
    ['fecha de hace más de 120 años', { fechaNacimiento: '1800-01-01' }, /120 años/],
    ['fecha con otro formato', { fechaNacimiento: '01/01/1990' }, /AAAA-MM-DD/],
    ['tipo de documento desconocido', { tipoDocumento: 'XX', numeroDocumento: 'ABC123' }, /DNI, CE o PASAPORTE/],
    ['CE de 1 carácter', { tipoDocumento: 'CE', numeroDocumento: '1' }, /carné de extranjería/],
    ['pasaporte con símbolos', { tipoDocumento: 'PASAPORTE', numeroDocumento: 'AB-1234' }, /pasaporte/],
    ['DNI de 7 dígitos', { numeroDocumento: '1234567' }, /8 dígitos/],
    ['sexo X', { sexo: 'X' }, /sexo/],
    ['canal fax', { canalRecordatorio: 'fax' }, /canal/],
    ['dirección de 201 caracteres', { direccion: 'x'.repeat(201) }, /200 caracteres/],
    ['alergias de 301 caracteres', { alergias: 'x'.repeat(301) }, /300 caracteres/],
  ])('rechaza %s', (_caso, cambio, mensaje) => {
    expect(validarDatosPaciente({ ...valido, ...cambio }, { hoy: HOY })).toMatch(mensaje);
  });

  it('acepta hoy como fecha de nacimiento (recién nacido)', () => {
    expect(validarDatosPaciente({ ...valido, fechaNacimiento: '2026-12-10' }, { hoy: HOY })).toBeNull();
  });

  it('acepta CE y pasaporte alfanuméricos de 6 a 12 caracteres', () => {
    expect(validarDatosPaciente({ ...valido, tipoDocumento: 'CE', numeroDocumento: '000123456' }, { hoy: HOY })).toBeNull();
    expect(validarDatosPaciente({ ...valido, tipoDocumento: 'PASAPORTE', numeroDocumento: 'X1234567' }, { hoy: HOY })).toBeNull();
  });
});

describe('validarDatosPaciente · edición parcial', () => {
  it('solo revisa los campos enviados', () => {
    expect(validarDatosPaciente({ telefono: '900111222' }, { parcial: true, hoy: HOY })).toBeNull();
  });

  it('permite borrar el correo o el teléfono (null)', () => {
    expect(validarDatosPaciente({ email: null }, { parcial: true, hoy: HOY })).toBeNull();
  });

  it.each([
    [{ email: 'otro-mal' }, /correo/],
    [{ nombres: '' }, /obligatorios/],
    [{ fechaNacimiento: '2099-05-05' }, /futura/],
    [{ tipoDocumento: 'XX' }, /DNI, CE o PASAPORTE/],
    [{ numeroDocumento: '1234' }, /8 dígitos/],
  ])('rechaza %o', (datos, mensaje) => {
    expect(validarDatosPaciente(datos, { parcial: true, hoy: HOY })).toMatch(mensaje);
  });
});
