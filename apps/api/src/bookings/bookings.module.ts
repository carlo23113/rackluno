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
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  availabilityQuery,
  bookingCommand,
  calendarQuery,
} from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { BookingsService } from './bookings.service'
import { FloorModule } from '../floor/floor.module'

@Controller('businesses/:businessId/branches/:branchId/bookings')
@UseGuards(SessionGuard)
class BookingsController {
  constructor(@Inject(BookingsService) private bookings: BookingsService) {}
  @Get('availability')
  availability(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query() query: unknown,
  ) {
    return this.bookings.availability(
      actor,
      { businessId, branchId },
      parse(availabilityQuery, query),
    )
  }
  @Get('calendar')
  calendar(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query() query: unknown,
  ) {
    return this.bookings.calendar(
      actor,
      { businessId, branchId },
      parse(calendarQuery, query).date,
    )
  }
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
