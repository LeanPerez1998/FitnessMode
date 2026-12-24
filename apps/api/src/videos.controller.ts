import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { DIFFICULTIES, VIDEO_MAX_BYTES, VIDEO_STATUSES, VIDEO_TYPES } from '@fm/domain';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentAuth, Public, RequirePermission, RequireRole } from './auth.guard.js';
import { AuthService, type Auth } from './auth.service.js';
import { optional, page, reason, search, text } from './fields.js';
import { Accepts, ZodPipe } from './http.js';
import { LocalVideoStore } from './video-store.js';
import { VideosService, type Actor } from './videos.service.js';

type Out<T extends z.ZodType> = z.output<T>;
const Id = () => Param('id', ParseUUIDPipe);

const Filter = z.object({ status: z.enum(VIDEO_STATUSES).optional(), q: search, page });
const NewVideo = z.object({
  fileName: text(255), contentType: z.enum(VIDEO_TYPES, 'Subí un archivo MP4, MOV o WebM'),
  size: z.number().int().min(1, 'El archivo está vacío').max(VIDEO_MAX_BYTES, 'El archivo supera los 10 GB'),
});
const seconds = z.number().int().min(0).max(24 * 3600);
// La imagen la saca el navegador de quien sube el video. Se acepta solo un JPEG: se sirve desde nuestro dominio.
const poster = z.base64().max(400_000).transform((v) => new Uint8Array(Buffer.from(v, 'base64')))
  .refine((b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 'La imagen tiene que ser JPEG');
const Uploaded = z.object({ seconds: seconds.nullable(), poster: poster.nullable() });
const details = { title: text(120), description: optional(2000), discipline: optional(80), difficulty: z.enum(DIFFICULTIES), equipment: optional() };
const TeacherEdit = z.object(details);
const StaffEdit = z.object({ ...details, teacherId: z.uuid().nullable(), serviceIds: z.array(z.uuid()).max(30) });
const Reason = z.object({ reason });
const Progress = z.object({ position: seconds });
const Switch = z.object({ on: z.boolean() });

const asStaff = (a: Auth): Actor => ({ userId: a.userId, teacher: false });
const asTeacher = (a: Auth): Actor => ({ userId: a.userId, teacher: true });

@Controller('admin/videos')
export class AdminVideosController {
  constructor(private readonly videos: VideosService, private readonly auth: AuthService) {}

  @RequirePermission('VIDEOS', 'VIEW') @Get()
  list(@Query(new ZodPipe(Filter)) q: Out<typeof Filter>, @CurrentAuth() auth: Auth) {
    return this.videos.list(asStaff(auth), q);
  }

  @RequirePermission('VIDEOS', 'VIEW') @Get('options')
  options() {
    return this.videos.options();
  }

  @RequirePermission('VIDEOS', 'EDIT') @Post() @Accepts(NewVideo)
  create(@Body(new ZodPipe(NewVideo)) body: Out<typeof NewVideo>, @CurrentAuth() auth: Auth) {
    return this.videos.create(asStaff(auth), body);
  }

  @RequirePermission('VIDEOS', 'EDIT') @Put(':id') @HttpCode(204) @Accepts(StaffEdit)
  update(@Id() id: string, @Body(new ZodPipe(StaffEdit)) body: Out<typeof StaffEdit>, @CurrentAuth() auth: Auth) {
    return this.videos.update(asStaff(auth), id, body);
  }

  @RequirePermission('VIDEOS', 'EDIT') @Get(':id/upload')
  resume(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.resume(asStaff(auth), id);
  }

  @RequirePermission('VIDEOS', 'EDIT') @Post(':id/uploaded') @HttpCode(204) @Accepts(Uploaded)
  uploaded(@Id() id: string, @Body(new ZodPipe(Uploaded)) body: Out<typeof Uploaded>, @CurrentAuth() auth: Auth) {
    return this.videos.uploaded(asStaff(auth), id, body);
  }

  @RequirePermission('VIDEOS', 'VIEW') @Get(':id/preview')
  preview(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.preview(asStaff(auth), id);
  }

  @RequirePermission('VIDEOS', 'APPROVE') @Post(':id/publish') @HttpCode(204)
  publish(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.publish(auth.userId, id);
  }

  @RequirePermission('VIDEOS', 'APPROVE') @Post(':id/reject') @HttpCode(204) @Accepts(Reason)
  reject(@Id() id: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.videos.reject(auth.userId, id, body.reason);
  }

  @RequirePermission('VIDEOS', 'APPROVE') @Post(':id/archive') @HttpCode(204) @Accepts(Reason)
  archive(@Id() id: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.videos.archive(auth.userId, id, body.reason);
  }

  // Borra el archivo y no se puede deshacer: sin el nivel más alto, solo lo que subió uno mismo.
  @RequirePermission('VIDEOS', 'EDIT') @Delete(':id') @HttpCode(204)
  async remove(@Id() id: string, @CurrentAuth() auth: Auth) {
    const all = (await this.auth.permissions(auth.roles)).VIDEOS === 'APPROVE';
    return this.videos.remove(asStaff(auth), id, all);
  }
}

@Controller('teacher/videos')
@RequireRole('TEACHER')
export class TeacherVideosController {
  constructor(private readonly videos: VideosService) {}

  @Get()
  list(@Query(new ZodPipe(Filter)) q: Out<typeof Filter>, @CurrentAuth() auth: Auth) {
    return this.videos.list(asTeacher(auth), q);
  }

  @Post() @Accepts(NewVideo)
  create(@Body(new ZodPipe(NewVideo)) body: Out<typeof NewVideo>, @CurrentAuth() auth: Auth) {
    return this.videos.create(asTeacher(auth), body);
  }

  @Put(':id') @HttpCode(204) @Accepts(TeacherEdit)
  update(@Id() id: string, @Body(new ZodPipe(TeacherEdit)) body: Out<typeof TeacherEdit>, @CurrentAuth() auth: Auth) {
    return this.videos.update(asTeacher(auth), id, body);
  }

  @Get(':id/upload')
  resume(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.resume(asTeacher(auth), id);
  }

  @Post(':id/uploaded') @HttpCode(204) @Accepts(Uploaded)
  uploaded(@Id() id: string, @Body(new ZodPipe(Uploaded)) body: Out<typeof Uploaded>, @CurrentAuth() auth: Auth) {
    return this.videos.uploaded(asTeacher(auth), id, body);
  }

  @Get(':id/preview')
  preview(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.preview(asTeacher(auth), id);
  }

  @Post(':id/submit') @HttpCode(204)
  submit(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.submit(asTeacher(auth), id);
  }

  @Delete(':id') @HttpCode(204)
  remove(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.remove(asTeacher(auth), id);
  }
}

@Controller('library')
@RequireRole('STUDENT')
export class LibraryController {
  constructor(private readonly videos: VideosService) {}

  @Get()
  list(@CurrentAuth() auth: Auth) {
    return this.videos.library(auth.userId);
  }

  @Get(':id')
  watch(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.videos.watch(auth.userId, id);
  }

  @Put(':id/progress') @Accepts(Progress)
  progress(@Id() id: string, @Body(new ZodPipe(Progress)) body: Out<typeof Progress>, @CurrentAuth() auth: Auth) {
    return this.videos.progress(auth.userId, id, body.position);
  }

  @Put(':id/completed') @HttpCode(204) @Accepts(Switch)
  complete(@Id() id: string, @Body(new ZodPipe(Switch)) body: Out<typeof Switch>, @CurrentAuth() auth: Auth) {
    return this.videos.complete(auth.userId, id, body.on);
  }

  @Put(':id/favorite') @HttpCode(204) @Accepts(Switch)
  favorite(@Id() id: string, @Body(new ZodPipe(Switch)) body: Out<typeof Switch>, @CurrentAuth() auth: Auth) {
    return this.videos.favorite(auth.userId, id, body.on);
  }
}

@Controller('videos')
export class VideoFilesController {
  constructor(private readonly videos: VideosService, private readonly auth: AuthService, private readonly files: LocalVideoStore) {}

  @Get(':id/poster') @Header('cache-control', 'private, max-age=3600') @Header('x-content-type-options', 'nosniff')
  async poster(@Id() id: string, @CurrentAuth() auth: Auth) {
    const staff = ((await this.auth.permissions(auth.roles)).VIDEOS ?? 'NONE') !== 'NONE';
    return new StreamableFile(await this.videos.poster(auth.userId, id, staff), { type: 'image/jpeg' });
  }

  // Lo que sigue imita al proveedor de video: el permiso va en el enlace, igual que en Mux o Cloudflare.
  @Public() @Put('files/:token')
  write(@Param('token') token: string, @Req() req: Request) {
    return this.files.write(token, req);
  }

  @Public() @Get('files/:token')
  async read(@Param('token') token: string, @Res() res: Response) {
    const { root, name, contentType } = await this.files.file(token);
    res.sendFile(name, { root, dotfiles: 'allow', cacheControl: false, headers: { 'content-type': contentType, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } }, (e) => {
      // Al adelantar o cerrar el video, el navegador corta la descarga: no es un error.
      if (e && !res.headersSent) res.status(404).end();
    });
  }
}
