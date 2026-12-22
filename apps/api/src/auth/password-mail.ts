import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import { createTransport } from 'nodemailer'

export const resetMinutes = 15

@Injectable()
export class PasswordMail {
  private readonly production = process.env.NODE_ENV === 'production'
  private readonly origin = process.env.WEB_ORIGIN
  private readonly host =
    process.env.SMTP_HOST || (this.production ? '' : '127.0.0.1')
  private readonly from =
    process.env.SMTP_FROM || (this.production ? '' : 'no-reply@rackluno.test')
  private readonly port = Number(
    process.env.SMTP_PORT || (this.production ? 587 : 1025),
  )
  private readonly transport = createTransport({
    host: this.host,
    port: this.port,
    secure: this.port === 465,
    requireTLS:
      this.port !== 465 &&
      !['localhost', '127.0.0.1', '::1'].includes(this.host),
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  check() {
    if (
      !this.host ||
      !this.from ||
      !this.origin ||
      !Number.isInteger(this.port) ||
      (this.production &&
        (!this.origin.startsWith('https://') ||
          !process.env.SMTP_USER ||
          !process.env.SMTP_PASSWORD ||
          this.from.endsWith('.test') ||
          ['localhost', '127.0.0.1', '::1'].includes(this.host)))
    )
      throw new ServiceUnavailableException('Password email unavailable')
  }
  async reset(email: string, token: string) {
    const link = new URL('/reset-password', this.origin)
    link.hash = 'reset-' + token
    await this.transport.sendMail({
      from: this.from,
      to: { address: email, name: '' },
      subject: 'Reset your RackLuno password',
      text: [
        'Use this link to choose a new password for your RackLuno account.',
        link.href,
        'The link expires in ' +
          resetMinutes +
          ' minutes and works once. Do not share it.',
        'If you did not request a reset, you can ignore this email. Your password is unchanged.',
      ].join('\n\n'),
    })
  }
}
