import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { DIFFICULTIES, PROGRAM_MAX_VIDEOS, PROGRAM_MAX_WEEKS } from '@fm/domain';
import { z } from 'zod';
import { CurrentAuth, RequirePermission } from './auth.guard.js';
import { AuthService, type Auth } from './auth.service.js';
import { optional, text } from './fields.js';
import { Accepts, ZodPipe } from './http.js';
import { ProgramsService } from './programs.service.js';

const Program = z.object({
  published: z.boolean(), title: text(120), description: optional(2000), difficulty: z.enum(DIFFICULTIES),
  weeks: z.number().int().min(2).max(PROGRAM_MAX_WEEKS).nullable(),
  videos: z.array(z.object({ id: z.uuid(), week: z.number().int().min(1).nullable() })).max(PROGRAM_MAX_VIDEOS, `Hasta ${PROGRAM_MAX_VIDEOS} videos`),
}).refine((p) => new Set(p.videos.map((v) => v.id)).size === p.videos.length, { path: ['videos'], message: 'Hay un video repetido' })
  .refine((p) => p.videos.every((v) => (p.weeks === null ? v.week === null : v.week !== null && v.week <= p.weeks)), { path: ['videos'], message: 'Elegí la semana de cada video' });
type Input = z.output<typeof Program>;

@Controller('admin/programs')
export class ProgramsController {
  constructor(private readonly programs: ProgramsService, private readonly auth: AuthService) {}

  private approves = async (auth: Auth) => (await this.auth.permissions(auth.roles)).VIDEOS === 'APPROVE';

  @RequirePermission('VIDEOS', 'VIEW') @Get()
  list() {
    return this.programs.list();
  }

  @RequirePermission('VIDEOS', 'VIEW') @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.programs.get(id);
  }

  @RequirePermission('VIDEOS', 'EDIT') @Post() @Accepts(Program)
  async create(@Body(new ZodPipe(Program)) body: Input, @CurrentAuth() auth: Auth) {
    return this.programs.save(auth.userId, null, body, await this.approves(auth));
  }

  @RequirePermission('VIDEOS', 'EDIT') @Put(':id') @Accepts(Program)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Program)) body: Input, @CurrentAuth() auth: Auth) {
    return this.programs.save(auth.userId, id, body, await this.approves(auth));
  }

  @RequirePermission('VIDEOS', 'APPROVE') @Delete(':id') @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: Auth) {
    return this.programs.remove(auth.userId, id);
  }
}
