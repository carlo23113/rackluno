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
import { historyPage, floorCommand } from '@rackluno/shared'
import {
  Actor,
  AuthModule,
  SessionGuard,
  ChecksSubscriptionInTransaction,
} from '../auth/auth.module'
import { parse } from '../validation'
import { FloorService } from './floor.service'
import { FloorEvents } from './floor.events'

@Controller('businesses/:businessId/branches/:branchId/floor')
@UseGuards(SessionGuard)
class FloorController {
  constructor(@Inject(FloorService) private floor: FloorService) {}
  @Get()
  read(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.floor.read(actor, { businessId, branchId })
  }
  @Get(':tableId/history')
  history(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('tableId', ParseUUIDPipe) tableId: string,
    @Query('page') page?: string,
  ) {
    return this.floor.history(
      actor,
      { businessId, branchId },
      tableId,
      parse(historyPage, page),
    )
  }
  @ChecksSubscriptionInTransaction(true)
  @Post()
  @HttpCode(204)
  execute(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: unknown,
  ) {
    return this.floor.execute(
      actor,
      { businessId, branchId },
      parse(floorCommand, body),
    )
  }
}
@Module({
  imports: [AuthModule],
  controllers: [FloorController],
  providers: [FloorService, FloorEvents],
  exports: [FloorEvents],
})
export class FloorModule {}
