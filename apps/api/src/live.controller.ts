import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { REACTIONS } from '@fm/domain';
import { z } from 'zod';
import { CurrentAuth } from './auth.guard.js';
import { AuthService, type Auth } from './auth.service.js';
import { optional, text } from './fields.js';
import { Accepts, ZodPipe } from './http.js';
import { LiveService } from './live.service.js';

type Out<T extends z.ZodType> = z.output<T>;
const Id = () => Param('id', ParseUUIDPipe);
const Identity = () => Param('identity', ParseUUIDPipe);

const Message = z.object({ text: text(500), to: z.uuid().nullish().transform((v) => v ?? null) });
const Reaction = z.object({ emoji: z.enum(REACTIONS) });
const Hand = z.object({ up: z.boolean() });
const Word = z.object({ on: z.boolean() });
const Timer = z.object({ label: optional(60), seconds: z.number('Escribí los minutos').int().min(5, 'Desde 5 segundos').max(7200, 'Hasta 2 horas') });

/** Sirve a cualquier rol: quién da la clase y quién asiste sale de la clase y la reserva, no del rol. */
@Controller('live/:id')
export class LiveController {
  constructor(private readonly live: LiveService, private readonly auth: AuthService) {}

  @Get()
  info(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.live.info(auth.userId, id);
  }

  @Post('enter') @HttpCode(200)
  enter(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.live.enter(auth.userId, id);
  }

  @Get('people')
  people(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.live.people(auth.userId, id);
  }

  @Post('message') @HttpCode(204) @Accepts(Message)
  async message(@Id() id: string, @Body(new ZodPipe(Message)) body: Out<typeof Message>, @CurrentAuth() auth: Auth) {
    await this.auth.limit(`live:${auth.userId}`, 40, 60_000);
    await this.live.message(auth.userId, id, body);
  }

  @Post('reaction') @HttpCode(204) @Accepts(Reaction)
  async reaction(@Id() id: string, @Body(new ZodPipe(Reaction)) body: Out<typeof Reaction>, @CurrentAuth() auth: Auth) {
    await this.auth.limit(`live:${auth.userId}`, 40, 60_000);
    await this.live.react(auth.userId, id, body.emoji);
  }

  @Put('hand') @HttpCode(204) @Accepts(Hand)
  async hand(@Id() id: string, @Body(new ZodPipe(Hand)) body: Out<typeof Hand>, @CurrentAuth() auth: Auth) {
    await this.auth.limit(`live:${auth.userId}`, 40, 60_000);
    await this.live.hand(auth.userId, id, body.up);
  }

  @Put('people/:identity/word') @HttpCode(204) @Accepts(Word)
  word(@Id() id: string, @Identity() identity: string, @Body(new ZodPipe(Word)) body: Out<typeof Word>, @CurrentAuth() auth: Auth) {
    return this.live.word(auth.userId, id, identity, body.on);
  }

  @Delete('people/:identity') @HttpCode(204)
  expel(@Id() id: string, @Identity() identity: string, @CurrentAuth() auth: Auth) {
    return this.live.expel(auth.userId, id, identity);
  }

  @Put('timer') @HttpCode(204) @Accepts(Timer)
  timer(@Id() id: string, @Body(new ZodPipe(Timer)) body: Out<typeof Timer>, @CurrentAuth() auth: Auth) {
    return this.live.timer(auth.userId, id, body);
  }

  @Delete('timer') @HttpCode(204)
  stopTimer(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.live.timer(auth.userId, id, null);
  }

  @Post('end') @HttpCode(204)
  end(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.live.end(auth.userId, id);
  }
}
