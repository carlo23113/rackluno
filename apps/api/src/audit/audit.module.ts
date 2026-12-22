import {
  Controller,
  Get,
  Inject,
  Module,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common'
import { auditQuery } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { AuditService } from './audit.service'

@Controller()
@UseGuards(SessionGuard)
class AuditController {
  constructor(@Inject(AuditService) private audit: AuditService) {}

  @Get('businesses/:businessId/audit')
  business(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query() raw: unknown,
  ) {
    return this.audit.business(actor, businessId, parse(auditQuery, raw))
  }

  @Get('platform/audit')
  platform(@Actor() actor: string, @Query() raw: unknown) {
    return this.audit.platform(actor, parse(auditQuery, raw))
  }
}

@Module({
  imports: [AuthModule],
  controllers: [AuditController],
  providers: [AuditService],
})
export class AuditModule {}
