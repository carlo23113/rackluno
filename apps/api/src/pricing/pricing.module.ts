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
import { saveBusinessPricing } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { FloorModule } from '../floor/floor.module'
import { parse } from '../validation'
import { PricingService } from './pricing.service'

@Controller('businesses/:businessId/pricing')
@UseGuards(SessionGuard)
class PricingController {
  constructor(@Inject(PricingService) private pricing: PricingService) {}
  @Get()
  read(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
  ) {
    return this.pricing.read(actor, businessId)
  }
  @Post()
  @HttpCode(204)
  save(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() body: unknown,
  ) {
    return this.pricing.save(
      actor,
      businessId,
      parse(saveBusinessPricing, body),
    )
  }
}
@Module({
  imports: [AuthModule, FloorModule],
  controllers: [PricingController],
  providers: [PricingService],
})
export class PricingModule {}
