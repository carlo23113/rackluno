import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { displayCommand } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { DisplayService } from './display.service'

@Controller('businesses/:businessId/branches/:branchId/display')
@UseGuards(SessionGuard)
class DisplaySettingsController {
  constructor(@Inject(DisplayService) private service: DisplayService) {}
  @Get()
  settings(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.service.settings(actor, { businessId, branchId })
  }
  @Post()
  @HttpCode(200)
  change(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: unknown,
  ) {
    return this.service.settings(
      actor,
      { businessId, branchId },
      parse(displayCommand, body),
    )
  }
}

@Controller('display')
class DisplayController {
  constructor(@Inject(DisplayService) private service: DisplayService) {}
  @Get()
  read(@Headers('x-display-key') key?: string) {
    return this.service.snapshot(key)
  }
}
@Module({
  imports: [AuthModule],
  controllers: [DisplaySettingsController, DisplayController],
  providers: [DisplayService],
})
export class DisplayModule {}
