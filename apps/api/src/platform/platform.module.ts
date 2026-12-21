import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Module,
  Post,
  UseGuards,
} from '@nestjs/common'
import { platformCommand } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { PlatformService } from './platform.service'

@Controller('platform')
@UseGuards(SessionGuard)
class PlatformController {
  constructor(@Inject(PlatformService) private service: PlatformService) {}
  @Get()
  list(@Actor() actor: string) {
    return this.service.list(actor)
  }
  @Post()
  @HttpCode(204)
  execute(@Actor() actor: string, @Body() body: unknown) {
    return this.service.execute(actor, parse(platformCommand, body))
  }
}
@Module({
  imports: [AuthModule],
  controllers: [PlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
