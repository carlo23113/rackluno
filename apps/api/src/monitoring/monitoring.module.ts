import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Post,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { timingSafeEqual } from 'node:crypto'
import type { Response } from 'express'
import { browserIncident } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { Database } from '../db'
import { authorizePlatform } from '../platform/access'
import { parse } from '../validation'
import { Tracker } from './tracker'

@Injectable()
class Readiness {
  private pending?: Promise<boolean>
  constructor(@Inject(Database) private db: Database) {}
  async check() {
    // A stalled database must not accumulate another query per probe.
    this.pending ??= this.db.$queryRaw`SELECT 1`
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        this.pending = undefined
      })
    let timer: NodeJS.Timeout | undefined
    try {
      return await Promise.race([
        this.pending,
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), 2000)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}

@Controller()
class MonitoringController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(Tracker) private tracker: Tracker,
    @Inject(Readiness) private readiness: Readiness,
  ) {}
  @Get('health')
  health() {
    return { status: 'ok' }
  }

  @Get('ready')
  async ready() {
    if (!(await this.readiness.check())) throw new ServiceUnavailableException()
    return { status: 'ok' }
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async metrics(@Headers('authorization') authorization?: string) {
    const token = process.env.MONITORING_TOKEN
    if (!token || token.length < 32) throw new NotFoundException()
    const expected = Buffer.from('Bearer ' + token)
    const actual = Buffer.from(authorization ?? '')
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new UnauthorizedException()
    return this.tracker.metrics(await this.readiness.check())
  }

  @Get('platform/monitoring')
  @UseGuards(SessionGuard)
  async summary(@Actor() actor: string) {
    await authorizePlatform(this.db, actor)
    return this.tracker.snapshot(await this.readiness.check())
  }

  @Post('monitoring/browser')
  @UseGuards(SessionGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(204)
  async report(
    @Actor() actor: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const event = parse(browserIncident, body)
    if (event.portal === 'Platform') await authorizePlatform(this.db, actor)
    this.tracker.browser(event, res.locals.reference)
  }
}
@Module({
  imports: [AuthModule],
  providers: [Readiness],
  controllers: [MonitoringController],
})
export class MonitoringModule {}
