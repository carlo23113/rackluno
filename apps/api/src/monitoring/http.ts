import { Catch, HttpException, type ArgumentsHost } from '@nestjs/common'
import { BaseExceptionFilter } from '@nestjs/core'
import { randomUUID } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import type { Tracker } from './tracker'

export function observe(tracker: Tracker) {
  return (req: Request, res: Response, next: NextFunction) => {
    const started = performance.now()
    const reference = randomUUID()
    res.locals.reference = reference
    res.setHeader('X-Request-ID', reference)
    res.once('finish', () => {
      // Express route templates contain parameter names only. Never fall back to the URL.
      const route = req.route?.path
      const operation = typeof route === 'string' ? route : 'Unmatched'
      tracker.http(
        operation,
        res.statusCode,
        performance.now() - started,
        reference,
        res.locals.failure,
      )
    })
    next()
  }
}

@Catch()
export class SafeExceptionFilter extends BaseExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    if (error instanceof HttpException && error.getStatus() < 500)
      return super.catch(error, host)
    const res = host.switchToHttp().getResponse<Response>()
    const status = error instanceof HttpException ? error.getStatus() : 500
    res.locals.failure =
      status === 503
        ? 'Service unavailable'
        : error instanceof TypeError
          ? 'Type error'
          : 'Server error'
    if (res.headersSent) {
      res.end()
      return
    }
    res
      .status(status)
      .json({
        statusCode: status,
        message: 'Service unavailable',
        requestId: res.locals.reference,
      })
  }
}
