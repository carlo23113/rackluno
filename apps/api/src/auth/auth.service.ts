import { Inject, Injectable, UnauthorizedException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { createHash, randomBytes } from 'node:crypto'
import { hash, verify } from 'argon2'
import { Database } from '../db'

export const lifetime = 7 * 24 * 60 * 60 * 1000
const token = () => randomBytes(48).toString('base64url')
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')
@Injectable()
export class AuthService {
  private readonly dummy = hash(token())
  constructor(
    @Inject(Database) private db: Database,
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
    const session = await this.db.authSession.create({
      data: {
        userId: user.id,
        digest: digest(refresh),
        expiresAt: new Date(Date.now() + lifetime),
      },
    })
    return this.issue(session.id, user.id, refresh, session.expiresAt)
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
    return session.userId
  }
}
