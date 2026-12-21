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
import { renewalRequest } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { SubscriptionsService } from './subscriptions.service'

// Billing and finishing existing work remain available when the workspace is locked.
@Controller('subscriptions/:id')
@UseGuards(SessionGuard)
class SubscriptionsController {
  constructor(
    @Inject(SubscriptionsService) private service: SubscriptionsService,
  ) {}
  @Get()
  read(@Actor() actor: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.read(actor, id)
  }
  @Post('renew')
  @HttpCode(204)
  renew(
    @Actor() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.service.request(actor, id, parse(renewalRequest, body))
  }
  @Get('closeout')
  closeout(@Actor() actor: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.unfinished(actor, id)
  }
}
@Module({
  imports: [AuthModule],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsService],
})
export class SubscriptionsModule {}
