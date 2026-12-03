import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Roles } from '../decorators/roles.decorator.js';
import { UsuarioActual } from '../decorators/usuario-actual.decorator.js';
import { AuthenticatedGuard } from '../guards/authenticated.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import type { UserSession } from '../seguridad.service.js';
import {
  type ActualizarUsuarioDto,
  type CrearUsuarioDto,
  UsuariosService,
} from './usuarios.service.js';

/** Gestión de usuarios y roles: solo administrador. */
@Controller('usuarios')
@UseGuards(AuthenticatedGuard, RolesGuard)
@Roles('administrador')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @Get()
  listar() {
    return this.usuarios.listar();
  }

  @Get('roles')
  roles() {
    return this.usuarios.listarRoles();
  }

  @Post()
  crear(@Body() dto: CrearUsuarioDto, @UsuarioActual() admin: UserSession) {
    return this.usuarios.crear(dto, admin.id);
  }

  @Patch(':id')
  actualizar(
    @Param('id') id: string,
    @Body() dto: ActualizarUsuarioDto,
    @UsuarioActual() admin: UserSession,
  ) {
    return this.usuarios.actualizar(id, dto, admin.id);
  }
}
