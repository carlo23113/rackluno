import {
  Global,
  Module,
  Injectable,
  type OnModuleDestroy,
} from '@nestjs/common'
import { PrismaClient } from '@rackluno/database'

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect()
  }
}
@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
