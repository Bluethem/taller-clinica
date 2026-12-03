/** Tipos permitidos por el CHECK antecedente_tipo de pacientes.antecedente. */
export const TIPOS_ANTECEDENTE = ['alergia', 'personal', 'familiar', 'quirurgico', 'habito'] as const;
export type TipoAntecedente = (typeof TIPOS_ANTECEDENTE)[number];

/** POST /pacientes/:id/antecedentes */
export class RegistrarAntecedenteDto {
  tipo!: TipoAntecedente;
  descripcion!: string;
}
