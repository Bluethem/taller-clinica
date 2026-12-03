/** PUT /pacientes/:id — todos los campos son opcionales; solo se actualiza lo enviado. */
export class ActualizarPacienteDto {
  tipoDocumento?: 'DNI' | 'CE' | 'PASAPORTE';
  numeroDocumento?: string;
  nombres?: string;
  apellidoPaterno?: string;
  apellidoMaterno?: string;
  fechaNacimiento?: string;
  sexo?: 'M' | 'F';
  telefono?: string | null;
  email?: string | null;
  direccion?: string | null;
  canalRecordatorio?: 'email' | 'sms';
}
