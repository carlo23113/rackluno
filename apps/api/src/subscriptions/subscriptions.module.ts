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
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Throttle } from '@nestjs/throttler'
import type { Screenshot } from './proofs'
import { renewalRequest, proofSize, proofFields } from '@rackluno/shared'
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
  @Post('invoices/:invoiceId/proofs')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(
    FileInterceptor('screenshot', {
      limits: {
        fileSize: proofSize,
        files: 1,
        fields: 3,
        fieldSize: 256,
        parts: 5,
      },
    }),
  )
  @HttpCode(204)
  upload(
    @Actor() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() body: unknown,
    @UploadedFile() file?: Screenshot,
  ) {
    return this.service.upload(
      actor,
      id,
      invoiceId,
      parse(proofFields, body),
      file,
    )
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
