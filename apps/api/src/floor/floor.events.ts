import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import type { Server as HttpServer } from 'node:http'
import { Server, type Socket } from 'socket.io'
import { subscription } from '@rackluno/shared'
import { AuthService } from '../auth/auth.service'
import { Database } from '../db'
import { billingAllowed, subscriptionRequired } from '../subscriptions/access'
import { authorize, type Scope } from './access'

const room = ({ businessId, branchId }: Scope) => businessId + '/' + branchId

@Injectable()
export class FloorEvents implements OnModuleDestroy {
  private readonly revocations
  private io?: Server
  constructor(
    @Inject(Database) private db: Database,
    @Inject(AuthService) private auth: AuthService,
  ) {
    this.revocations = auth.revokedSessions.subscribe((ids) => {
      if (!this.io || !ids.length) return
      const revoked = new Set(ids)
      for (const socket of this.io.sockets.sockets.values()) {
        if (revoked.has(socket.data.sessionId)) socket.disconnect(true)
      }
    })
  }
  attach(http: HttpServer, origin: string) {
    const io = (this.io = new Server(http, {
      transports: ['websocket'],
      maxHttpBufferSize: 8192,
      allowRequest: (req, done) => done(null, req.headers.origin === origin),
    }))
    // Each connection subscribes to exactly one room, selected at handshake.
    io.use(async (socket, next) => {
      try {
        const scope = await this.verify(socket)
        socket.data.room = room(scope)
        next()
      } catch {
        next(new Error('Access denied'))
      }
    })
    io.on('connection', async (socket) => {
      // Revocation can commit while a handshake is still in progress.
      try {
        await this.auth.authenticate('Bearer ' + socket.handshake.auth.token)
        if (!socket.connected) return
        await socket.join(socket.data.room)
        socket.emit('ready')
      } catch {
        socket.disconnect(true)
      }
    })
  }
  private async verify(socket: Socket) {
    const { token, ...scope } = subscription.parse(socket.handshake.auth)
    const { userId: actor, sessionId } = await this.auth.authenticate(
      'Bearer ' + token,
    )
    socket.data.sessionId = sessionId
    await authorize(this.db, actor, scope)
    if (!(await billingAllowed(this.db, actor, scope.businessId)))
      subscriptionRequired()
    return scope
  }
  async recheckBusiness(businessId: string) {
    const rooms = this.io?.sockets.adapter.rooms
    if (!rooms) return
    const scopes = [...rooms.keys()]
      .filter((key) => key.startsWith(businessId + '/'))
      .map((key) => ({
        businessId,
        branchId: key.slice(businessId.length + 1),
      }))
    await Promise.all(scopes.map((scope) => this.changed(scope)))
  }
  async changed(scope: Scope) {
    const io = this.io
    if (!io) return
    const ids = io.sockets.adapter.rooms.get(room(scope))
    if (!ids) return
    await Promise.all(
      [...ids].map(async (id) => {
        const socket = io.sockets.sockets.get(id)
        if (!socket) return
        try {
          await this.verify(socket)
          socket.emit('changed')
        } catch {
          socket.disconnect(true)
        }
      }),
    )
  }
  onModuleDestroy() {
    this.revocations.unsubscribe()
    this.io?.close()
  }
}
