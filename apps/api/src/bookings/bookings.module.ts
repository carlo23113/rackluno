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
import { bookingCommand } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { BookingsService } from './bookings.service'
import { FloorModule } from '../floor/floor.module'

@Controller('businesses/:businessId/branches/:branchId/bookings')
@UseGuards(SessionGuard)
class BookingsController {
  constructor(@Inject(BookingsService) private bookings: BookingsService) {}
  @Get()
  read(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.bookings.read(actor, { businessId, branchId })
  }
  @Post()
  @HttpCode(204)
  execute(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: unknown,
  ) {
    return this.bookings.execute(
      actor,
      { businessId, branchId },
      parse(bookingCommand, body),
    )
  }
}
@Module({
  imports: [AuthModule, FloorModule],
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
