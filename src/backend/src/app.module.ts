import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TerminusModule } from '@nestjs/terminus';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health/health.controller.js';
import { AuditoriaModule } from './auditoria/auditoria.module.js';
import { SeguridadModule } from './seguridad/seguridad.module.js';
import { AgendaModule } from './agenda/agenda.module.js';
import { LaboratorioModule } from './laboratorio/laboratorio.module.js';
import { FacturacionModule } from './facturacion/facturacion.module.js';
import { HistoriaModule } from './historia/historia.module.js';
import { PacientesModule } from './pacientes/pacientes.module.js';
import { ReportesModule } from './reportes/reportes.module.js';
import { UsuariosModule } from './seguridad/usuarios/usuarios.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', 'src/backend/.env'],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('DATABASE_URL'),
        synchronize: false,
        autoLoadEntities: true,
      }),
    }),
    TerminusModule,
    AuditoriaModule,
    SeguridadModule,
    AgendaModule,
    LaboratorioModule,
    FacturacionModule,
    HistoriaModule,
    PacientesModule,
    ReportesModule,
    UsuariosModule,
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'backend',
    }),
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
