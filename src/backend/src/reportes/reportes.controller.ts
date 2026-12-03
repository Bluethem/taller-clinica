import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../seguridad/decorators/roles.decorator.js';
import { AuthenticatedGuard } from '../seguridad/guards/authenticated.guard.js';
import { RolesGuard } from '../seguridad/guards/roles.guard.js';
import { ReportesService } from './reportes.service.js';

/** HU12 · M5 Reportes gerenciales (solo lectura, datos agregados). */
@Controller('reportes')
@UseGuards(AuthenticatedGuard, RolesGuard)
export class ReportesController {
  constructor(private readonly reportes: ReportesService) {}

  /** GET /reportes/resumen?desde=AAAA-MM&hasta=AAAA-MM */
  @Get('resumen')
  @Roles('gerencia', 'administrador')
  resumen(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.reportes.resumen(desde, hasta);
  }
}
