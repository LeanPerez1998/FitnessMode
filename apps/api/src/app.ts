import { Controller, Get, Inject, Module, NotFoundException, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AgendaController, SettingsController, StudentAgendaController, TeacherController, TeachersController } from './agenda.controller.js';
import { AgendaService } from './agenda.service.js';
import { AuditService } from './audit.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard, Cookies, Public } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { AdminController, CompanyController } from './companies.controller.js';
import { BookingsService } from './bookings.service.js';
import { CatalogService } from './catalog.service.js';
import { CompaniesService } from './companies.service.js';
import { CONFIG, loadConfig, type Config } from './config.js';
import { ContactsService } from './contacts.service.js';
import { DashboardService } from './dashboard.service.js';
import { Clock, Db } from './db.js';
import { LiveController } from './live.controller.js';
import { LiveService } from './live.service.js';
import { Mailer } from './mail.js';
import { PlansService } from './plans.service.js';
import { ProgramsController } from './programs.controller.js';
import { ProgramsService } from './programs.service.js';
import { CatalogController, ContactsController, DashboardController, PaymentsController, TeamController, UsersController } from './portal.controller.js';
import { TeachersService } from './teachers.service.js';
import { TeamService } from './team.service.js';
import { UsersService } from './users.service.js';
import { muxKeys, MuxVideoStore } from './mux-video-store.js';
import { LocalVideoStore, VideoStore } from './video-store.js';
import { AdminVideosController, LibraryController, TeacherVideosController, VideoFilesController } from './videos.controller.js';
import { VideosService } from './videos.service.js';

@Controller()
class SystemController {
  constructor(private readonly db: Db, private readonly mailer: Mailer, @Inject(CONFIG) private readonly config: Config) {}

  @Public() @Get('health')
  async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { ok: true };
  }

  /** Buzón de desarrollo: contiene enlaces de acceso, así que no existe fuera de la máquina local. */
  @Public() @Get('dev/inbox')
  inbox() {
    if (this.config.NODE_ENV !== 'development') throw new NotFoundException();
    return this.mailer.devInbox();
  }
}

@Module({
  controllers: [SystemController, AuthController, AdminController, CompanyController, DashboardController, UsersController, PaymentsController, CatalogController, ContactsController, TeamController,
    AgendaController, TeachersController, SettingsController, TeacherController, StudentAgendaController, LiveController,
    AdminVideosController, TeacherVideosController, LibraryController, VideoFilesController, ProgramsController],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: APP_GUARD, useClass: AuthGuard },
    Db, Clock, Mailer, AuditService, AuthService, Cookies, CompaniesService, PlansService, UsersService, CatalogService, ContactsService, TeamService, DashboardService,
    BookingsService, AgendaService, TeachersService, LiveService, VideosService, ProgramsService, LocalVideoStore, {
      provide: VideoStore, inject: [CONFIG, Clock, LocalVideoStore],
      useFactory: (config: Config, clock: Clock, local: LocalVideoStore) => { const keys = muxKeys(config); return keys ? new MuxVideoStore(keys, config.WEB_URL, clock) : local; },
    },
  ],
})
export class AppModule {}

export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  (app as NestExpressApplication).useBodyParser('json', { limit: '600kb' });
  const config = app.get<Config>(CONFIG);
  if (config.NODE_ENV === 'development') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('FitnessMode API').setVersion('0.1').build());
    SwaggerModule.setup('api/docs', app, doc);
  }
}
