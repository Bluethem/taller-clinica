import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../seguridad/decorators/roles.decorator.js';
import { UsuarioActual } from '../seguridad/decorators/usuario-actual.decorator.js';
import type { UserSession } from '../seguridad/seguridad.service.js';
import { AuthenticatedGuard } from '../seguridad/guards/authenticated.guard.js';
import { RolesGuard } from '../seguridad/guards/roles.guard.js';
import { FacturacionService } from './facturacion.service.js';
import { EmitirComprobanteDto } from './dto/emitir-comprobante.dto.js';

@Controller('facturacion')
@UseGuards(AuthenticatedGuard, RolesGuard)
export class FacturacionController {
  constructor(private readonly facturacionService: FacturacionService) {}

  /** GET /facturacion/pendientes — atenciones atendidas aún sin comprobante. */
  @Get('pendientes')
  @Roles('cajero', 'administrador', 'gerencia')
  getPendientes() {
    return this.facturacionService.getPendientes();
  }

  /** GET /facturacion/comprobantes — últimos emitidos (para glosas y anulaciones). */
  @Get('comprobantes')
  @Roles('cajero', 'administrador', 'gerencia')
  getComprobantesEmitidos() {
    return this.facturacionService.getComprobantesEmitidos();
  }

  /** GET /facturacion/convenios */
  @Get('convenios')
  @Roles('cajero', 'administrador', 'gerencia')
  getConvenios() {
    return this.facturacionService.getConvenios();
  }

  /** GET /facturacion/liquidacion?pacienteId=...&citaId=...&convenioId=... */
  @Get('liquidacion')
  @Roles('cajero', 'administrador', 'gerencia')
  getLiquidacion(
    @Query('pacienteId') pacienteId: string,
    @Query('citaId') citaId?: string,
    @Query('convenioId') convenioId?: string,
  ) {
    return this.facturacionService.getLiquidacion(
      pacienteId,
      citaId || undefined,
      convenioId ? Number(convenioId) : undefined,
    );
  }

  /** POST /facturacion/comprobantes */
  @Post('comprobantes')
  @Roles('cajero', 'administrador')
  emitirComprobante(
    @Body() dto: EmitirComprobanteDto,
    @UsuarioActual() usuario: UserSession,
  ) {
    return this.facturacionService.emitirComprobante(dto, usuario.id);
  }

  /** POST /facturacion/glosas — glosa del financiador sobre un comprobante emitido. */
  @Post('glosas')
  @Roles('cajero', 'administrador')
  registrarGlosa(
    @Body() dto: { comprobanteId?: string; motivo?: string; monto?: number },
    @UsuarioActual() usuario: UserSession,
  ) {
    return this.facturacionService.registrarGlosa(dto, usuario.id);
  }

  /** POST /facturacion/glosas/:id/resolver — { estado: 'subsanada' | 'aceptada' } */
  @Post('glosas/:id/resolver')
  @Roles('cajero', 'administrador')
  resolverGlosa(
    @Param('id') id: string,
    @Body() body: { estado?: string },
    @UsuarioActual() usuario: UserSession,
  ) {
    return this.facturacionService.resolverGlosa(id, body?.estado, usuario.id);
  }

  /** POST /facturacion/comprobantes/:id/anular — anula con motivo (queda en la bitácora). */
  @Post('comprobantes/:id/anular')
  @Roles('cajero', 'administrador')
  anularComprobante(
    @Param('id') id: string,
    @Body() body: { motivo?: string },
    @UsuarioActual() usuario: UserSession,
  ) {
    return this.facturacionService.anularComprobante(id, body?.motivo, usuario.id);
  }
}
