import { Database } from '../db'
import { billingAllowed, subscriptionRequired } from '../subscriptions/access'
import { Reflector } from '@nestjs/core'
import { Throttle } from '@nestjs/throttler'
import {
  Body,
  UseGuards,
  Controller,
  createParamDecorator,
  type ExecutionContext,
  HttpCode,
  Inject,
  Injectable,
  Module,
  Post,
  Req,
  Res,
} from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import type { Request, Response } from 'express'
import { PasswordMail } from './password-mail'
import {
  logoutAll,
  forgotPassword,
  resetPassword,
  changePassword,
  credentials,
  session,
} from '@rackluno/shared'
import { parse } from '../validation'
import { AuthService } from './auth.service'

const cookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/auth',
}
type AuthRequest = Request & { userId: string }
export const Actor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<AuthRequest>().userId,
)

// These handlers enforce access inside the branch transaction to allow only closeout commands.
export const ChecksSubscriptionInTransaction =
  Reflector.createDecorator<boolean>()
@Injectable()
export class SessionGuard {
  constructor(
    @Inject(AuthService) private auth: AuthService,
    @Inject(Database) private db: Database,
    @Inject(Reflector) private reflector: Reflector,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthRequest>()
    req.userId = (
      await this.auth.authenticate(req.headers.authorization)
    ).userId
    const businessId = req.params.businessId
    if (
      typeof businessId === 'string' &&
      !this.reflector.get(ChecksSubscriptionInTransaction, ctx.getHandler()) &&
      !(await billingAllowed(this.db, req.userId, businessId))
    )
      subscriptionRequired()
    return true
  }
}

@Controller('auth')
class AuthController {
  constructor(@Inject(AuthService) private auth: AuthService) {}
  private respond(
    res: Response,
    result: Awaited<ReturnType<AuthService['login']>>,
  ) {
    res.cookie('refresh', result.refresh, {
      ...cookie,
      expires: result.expiresAt,
    })
    return session.parse(result)
  }
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { email, password } = parse(credentials, body)
    return this.respond(res, await this.auth.login(email, password))
  }
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('forgot-password')
  @HttpCode(202)
  forgot(@Body() body: unknown) {
    this.auth.forgot(parse(forgotPassword, body).email)
    return { accepted: true }
  }
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('reset-password')
  @HttpCode(204)
  async reset(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(resetPassword, body)
    await this.auth.reset(input.token, input.newPassword)
    res.clearCookie('refresh', cookie)
  }
  @UseGuards(SessionGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('change-password')
  @HttpCode(204)
  async change(
    @Actor() userId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(changePassword, body)
    await this.auth.change(userId, input.currentPassword, input.newPassword)
    res.clearCookie('refresh', cookie)
  }
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.rotate(req.cookies.refresh))
  }
  @UseGuards(SessionGuard)
  @Post('logout-all')
  @HttpCode(204)
  async logoutEverywhere(
    @Actor() userId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    parse(logoutAll, body)
    await this.auth.logoutAll(userId)
    res.clearCookie('refresh', cookie)
  }
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.revoke(req.cookies.refresh)
    res.clearCookie('refresh', cookie)
  }
}
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET
        if (!secret || secret.length < 32)
          throw new Error('Set a strong JWT_SECRET')
        return { secret, signOptions: { expiresIn: 300 } }
      },
    }),
  ],
  providers: [AuthService, SessionGuard, PasswordMail],
  controllers: [AuthController],
  exports: [SessionGuard, AuthService],
})
export class AuthModule {}
