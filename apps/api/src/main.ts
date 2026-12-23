import 'reflect-metadata'
import { SubscriptionsModule } from './subscriptions/subscriptions.module'
import { PlatformModule } from './platform/platform.module'
import { PricingModule } from './pricing/pricing.module'
import { BookingsModule } from './bookings/bookings.module'
import { AuditModule } from './audit/audit.module'
import { ReportsModule } from './reports/reports.module'
import { InventoryModule } from './inventory/inventory.module'
import { PosModule } from './pos/pos.module'
import { DisplayModule } from './display/display.module'
import { FloorModule } from './floor/floor.module'
import { FloorEvents } from './floor/floor.events'
import { Global, Module } from '@nestjs/common'
import { NestFactory, APP_GUARD, HttpAdapterHost } from '@nestjs/core'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import cookieParser from 'cookie-parser'
import type { Request, Response, NextFunction } from 'express'
import { AuthModule } from './auth/auth.module'
import { BranchModule } from './branches/branches.module'
import { DatabaseModule } from './db'

import { MonitoringModule } from './monitoring/monitoring.module'
import { SafeExceptionFilter, observe } from './monitoring/http'
import { Tracker } from './monitoring/tracker'

@Global()
@Module({ providers: [Tracker], exports: [Tracker] })
class TrackerModule {}
@Module({
  imports: [
    DatabaseModule,
    TrackerModule,
    MonitoringModule,
    DisplayModule,
    PlatformModule,
    SubscriptionsModule,
    PricingModule,
    AuthModule,
    BranchModule,
    FloorModule,
    PosModule,
    InventoryModule,
    ReportsModule,
    AuditModule,
    BookingsModule,
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class AppModule {}

async function main() {
  const origin = process.env.WEB_ORIGIN
  if (!origin) throw new Error('Set WEB_ORIGIN')
  const app = await NestFactory.create(AppModule, {
    // A polling client can keep an old watch process alive across a rebuild.
    forceCloseConnections: process.env.NODE_ENV !== 'production',
  })
  app.use(observe(app.get(Tracker)))
  app.useGlobalFilters(
    new SafeExceptionFilter(app.get(HttpAdapterHost).httpAdapter),
  )
  app.enableCors({
    origin,
    credentials: true,
    exposedHeaders: ['X-Request-ID'],
  })
  app.use(cookieParser())
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store')
    if (
      req.method === 'POST' &&
      (req.headers.origin !== origin || req.headers['x-rackluno'] !== '1')
    ) {
      res.sendStatus(403)
      return
    }
    next()
  })
  app.get(FloorEvents).attach(app.getHttpServer(), origin)
  app.enableShutdownHooks()
  await app.listen(Number(process.env.API_PORT ?? 3001))
}
void main()
