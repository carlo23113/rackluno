import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { Subject } from 'rxjs'
import type { Prisma } from '@rackluno/database'
import { JwtService } from '@nestjs/jwt'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { PasswordMail, resetMinutes } from './password-mail'
import { argon2id, hash, verify } from 'argon2'
import { Tracker } from '../monitoring/tracker'
import { Database } from '../db'

export const lifetime = 7 * 24 * 60 * 60 * 1000
const token = () => randomBytes(48).toString('base64url')
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')
@Injectable()
export class AuthService {
  private readonly revoked = new Subject<readonly string[]>()
  readonly revokedSessions = this.revoked.asObservable()
  private readonly dummy = hash(token())
  constructor(
    @Inject(Tracker) private tracker: Tracker,
    @Inject(Database) private db: Database,
    @Inject(PasswordMail) private mail: PasswordMail,
    @Inject(JwtService) private jwt: JwtService,
  ) {}
  private issue(id: string, userId: string, refresh: string, expiresAt: Date) {
    return {
      accessToken: this.jwt.sign({ sub: userId, sid: id }),
      refresh,
      expiresAt,
    }
  }
  async login(email: string, password: string) {
    const user = await this.db.user.findUnique({ where: { email } })
    const valid = await verify(
      user?.passwordHash ?? (await this.dummy),
      password,
    )
    if (!valid || !user) throw new UnauthorizedException()
    const refresh = token()
    // Serialize session creation with a password change after verification.
    const session = await this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "User" WHERE id=${user.id} AND "passwordHash"=${user.passwordHash} FOR UPDATE`
      if (!locked.length) throw new UnauthorizedException()
      if (
        !user.platformOwner &&
        !(await tx.membership.findFirst({
          where: { userId: user.id, active: true },
        }))
      )
        throw new UnauthorizedException()
      return tx.authSession.create({
        data: {
          userId: user.id,
          digest: digest(refresh),
          expiresAt: new Date(Date.now() + lifetime),
        },
      })
    })
    return this.issue(session.id, user.id, refresh, session.expiresAt)
  }
  forgot(email: string) {
    this.mail.check()
    // Respond independently of account presence and SMTP latency.
    void this.sendReset(email).catch(() =>
      this.tracker.mailFailure(randomUUID()),
    )
  }
  private async sendReset(email: string) {
    const value = token()
    const resetDigest = digest(value)
    const now = Date.now()
    const resetExpiresAt = new Date(now + resetMinutes * 60000)
    const updated = await this.db.user.updateMany({
      where: {
        email,
        AND: {
          OR: [
            { platformOwner: true },
            { memberships: { some: { active: true } } },
          ],
        },
        OR: [
          { resetExpiresAt: null },
          {
            resetExpiresAt: { lte: new Date(resetExpiresAt.getTime() - 60000) },
          },
        ],
      },
      data: { resetDigest, resetExpiresAt },
    })
    if (!updated.count) return
    try {
      await this.mail.reset(email, value)
    } catch {
      await this.db.user.updateMany({
        where: { resetDigest },
        data: { resetDigest: null, resetExpiresAt: null },
      })
      throw new Error('Email delivery failed')
    }
  }
  async change(userId: string, current: string, password: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    })
    if (!user || !(await verify(user.passwordHash, current)))
      throw new ForbiddenException()
    if (password === current) throw new BadRequestException()
    await this.replace(userId, user.passwordHash, password)
  }
  async reset(value: string, password: string) {
    const resetDigest = digest(value)
    const user = await this.db.user.findUnique({
      where: { resetDigest },
      select: { id: true, passwordHash: true, resetExpiresAt: true },
    })
    if (!user?.resetExpiresAt || user.resetExpiresAt <= new Date())
      throw new BadRequestException()
    if (await verify(user.passwordHash, password))
      throw new ForbiddenException()
    await this.replace(user.id, user.passwordHash, password, resetDigest)
  }
  private async replace(
    userId: string,
    previous: string,
    password: string,
    resetDigest?: string,
  ) {
    const passwordHash = await hash(password, { type: argon2id })
    const revoked = await this.db.$transaction(async (tx) => {
      const now = new Date()
      const result = await tx.user.updateMany({
        where: {
          id: userId,
          passwordHash: previous,
          ...(resetDigest ? { resetDigest, resetExpiresAt: { gt: now } } : {}),
        },
        data: { passwordHash, resetDigest: null, resetExpiresAt: null },
      })
      if (!result.count) throw new BadRequestException()
      await tx.accountEvent.create({
        data: {
          userId,
          action: resetDigest ? 'PASSWORD_RESET' : 'PASSWORD_CHANGE',
          at: now,
        },
      })
      return this.revokeSessions(tx, userId, now)
    })
    this.revoked.next(revoked)
  }
  private async revokeSessions(
    tx: Prisma.TransactionClient,
    userId: string,
    revokedAt: Date,
  ) {
    const rows = await tx.authSession.updateManyAndReturn({
      where: { userId, revokedAt: null },
      data: { revokedAt },
      select: { id: true },
    })
    return rows.map((row) => row.id)
  }
  async logoutAll(
    userId: string,
    authorizeAndAudit?: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    const revoked = await this.db.$transaction(async (tx) => {
      // Both paths lock the user against concurrent sign-in before revocation.
      if (authorizeAndAudit) await authorizeAndAudit(tx)
      else {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`
        await tx.accountEvent.create({ data: { userId, action: 'LOGOUT_ALL' } })
      }
      return this.revokeSessions(tx, userId, new Date())
    })
    this.revoked.next(revoked)
  }
  async rotate(value?: string) {
    if (!value) throw new UnauthorizedException()
    const refresh = token()
    // Compare and swap so concurrent uses of the same cookie cannot both succeed.
    const [session] = await this.db.authSession.updateManyAndReturn({
      where: {
        digest: digest(value),
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { digest: digest(refresh) },
    })
    if (!session) throw new UnauthorizedException()
    return this.issue(session.id, session.userId, refresh, session.expiresAt)
  }
  async revoke(value?: string) {
    if (value)
      await this.db.authSession.updateMany({
        where: { digest: digest(value), revokedAt: null },
        data: { revokedAt: new Date() },
      })
  }
  async authenticate(header?: string) {
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException()
    let claims: { sub: string; sid: string }
    try {
      claims = this.jwt.verify(header.slice(7), { algorithms: ['HS256'] })
    } catch {
      throw new UnauthorizedException()
    }
    if (!claims.sub || !claims.sid) throw new UnauthorizedException()
    const session = await this.db.authSession.findFirst({
      where: {
        id: claims.sid,
        userId: claims.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    })
    if (!session) throw new UnauthorizedException()
    return { userId: session.userId, sessionId: session.id }
  }
}
