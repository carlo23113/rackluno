import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { FloorModule } from '../floor/floor.module'
import { platformCommand, savePlan } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { PlatformService } from './platform.service'

@Controller('platform')
@UseGuards(SessionGuard)
class PlatformController {
  constructor(@Inject(PlatformService) private service: PlatformService) {}
  @Get('proofs/:id')
  proof(@Actor() actor: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.proof(actor, id)
  }
  @Get('plans')
  plans(@Actor() actor: string) {
    return this.service.plans(actor)
  }
  @Post('plans')
  @HttpCode(204)
  savePlan(@Actor() actor: string, @Body() body: unknown) {
    return this.service.savePlan(actor, parse(savePlan, body))
  }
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
  imports: [AuthModule, FloorModule],
  controllers: [PlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
