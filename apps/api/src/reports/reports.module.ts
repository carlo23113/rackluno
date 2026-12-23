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
import { reportQuery, closingQuery } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { ReportsService } from './reports.service'

@Controller('businesses/:businessId/reports')
@UseGuards(SessionGuard)
class ReportsController {
  constructor(@Inject(ReportsService) private service: ReportsService) {}
  @Get('closing')
  closing(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query() raw: unknown,
  ) {
    return this.service.closing(actor, businessId, parse(closingQuery, raw))
  }
  @Get()
  read(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query() raw: unknown,
  ) {
    return this.service.read(actor, businessId, parse(reportQuery, raw))
  }
}
@Module({
  imports: [AuthModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
