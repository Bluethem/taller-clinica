import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../seguridad/decorators/roles.decorator.js';
import { AuthenticatedGuard } from '../seguridad/guards/authenticated.guard.js';
import { RolesGuard } from '../seguridad/guards/roles.guard.js';
import { AuditoriaService } from './auditoria.service.js';
import type { AccionBitacora } from './auditoria.types.js';

const ACCIONES: AccionBitacora[] = [
  'LECTURA',
  'ESCRITURA',
  'ANULACION',
  'LOGIN',
  'LOGIN_FALLIDO',
  'ACCESO_DENEGADO',
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('auditoria')
@UseGuards(AuthenticatedGuard, RolesGuard)
export class AuditoriaController {
  constructor(private readonly auditoria: AuditoriaService) {}

  @Get()
  @Roles('administrador')
  listar(@Query('pacienteId') pacienteId?: string) {
    const pacienteIdLimpio = pacienteId?.trim();
    if (!pacienteIdLimpio) {
      throw new BadRequestException('pacienteId es obligatorio');
    }
    if (!UUID_PATTERN.test(pacienteIdLimpio)) {
      throw new BadRequestException('pacienteId debe ser un UUID válido');
    }
    return this.auditoria.listarPorPaciente(pacienteIdLimpio);
  }

  /** Bitácora general para la pantalla del administrador (más reciente primero). */
  @Get('recientes')
  @Roles('administrador')
  recientes(@Query('accion') accion?: string, @Query('limite') limite?: string) {
    const accionLimpia = accion?.trim().toUpperCase() || undefined;
    if (accionLimpia && !ACCIONES.includes(accionLimpia as AccionBitacora)) {
      throw new BadRequestException(`accion debe ser una de: ${ACCIONES.join(', ')}`);
    }
    const n = limite === undefined ? 100 : Number(limite);
    if (!Number.isInteger(n) || n < 1 || n > 500) {
      throw new BadRequestException('limite debe ser un entero entre 1 y 500');
    }
    return this.auditoria.listarRecientes(accionLimpia as AccionBitacora | undefined, n);
  }
}
