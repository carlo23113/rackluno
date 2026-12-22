import {
  Global,
  Module,
  Injectable,
  type OnApplicationShutdown,
} from '@nestjs/common'
import { PrismaClient } from '@rackluno/database'

@Injectable()
export class Database extends PrismaClient implements OnApplicationShutdown {
  // Keep Prisma available until Nest has closed the HTTP listener.
  async onApplicationShutdown() {
    await this.$disconnect()
  }
}
@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
