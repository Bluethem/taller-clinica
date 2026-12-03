import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../seguridad/decorators/roles.decorator.js';
import { UsuarioActual } from '../seguridad/decorators/usuario-actual.decorator.js';
import type { UserSession } from '../seguridad/seguridad.service.js';
import { AuthenticatedGuard } from '../seguridad/guards/authenticated.guard.js';
import { RolesGuard } from '../seguridad/guards/roles.guard.js';
import { PacientesService } from './pacientes.service.js';
import type { UserSession } from '../seguridad/seguridad.service.js';
import { ActualizarPacienteDto } from './dto/actualizar-paciente.dto.js';
import { CrearPacienteDto } from './dto/crear-paciente.dto.js';
import { RegistrarAntecedenteDto } from './dto/registrar-antecedente.dto.js';

@Controller('pacientes')
@UseGuards(AuthenticatedGuard, RolesGuard)
export class PacientesController {
  constructor(private readonly pacientesService: PacientesService) {}

  @Get()
  @Roles('medico', 'enfermera', 'admision', 'administrador')
  obtenerDirectorio(@Query('q') q?: string, @Query('filtro') filtro?: string) {
    return this.pacientesService.getDirectorio(q, filtro);
  }

  @Get(':id')
  @Roles('medico', 'enfermera', 'admision', 'administrador')
  obtenerFicha(@Param('id') id: string) {
    return this.pacientesService.getFicha(id);
  }

  @Post()
  @Roles('admision', 'administrador')
  crearPaciente(@Body() dto: CrearPacienteDto, @UsuarioActual() usuario: UserSession) {
    return this.pacientesService.crearPaciente(dto, usuario.id);
  }

  /** HU06 · PUT /pacientes/:id — la autoría sale de la sesión. */
  @Put(':id')
  @Roles('admision', 'administrador')
  actualizarPaciente(
    @Param('id') id: string,
    @Body() dto: ActualizarPacienteDto,
    @Req() req: { user: Pick<UserSession, 'id'> },
  ) {
    return this.pacientesService.actualizarPaciente(id, dto, req.user.id);
  }

  /** HU06 · POST /pacientes/:id/antecedentes — la autoría sale de la sesión. */
  @Post(':id/antecedentes')
  @HttpCode(201)
  @Roles('medico', 'enfermera', 'admision', 'administrador')
  registrarAntecedente(
    @Param('id') id: string,
    @Body() dto: RegistrarAntecedenteDto,
    @Req() req: { user: Pick<UserSession, 'id'> },
  ) {
    return this.pacientesService.registrarAntecedente(id, dto, req.user.id);
  }
}
