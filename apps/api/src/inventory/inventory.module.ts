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
import { historyPages, inventoryCommand } from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { FloorModule } from '../floor/floor.module'
import { parse } from '../validation'
import { InventoryService } from './inventory.service'

@Controller('businesses/:businessId/branches/:branchId/inventory')
@UseGuards(SessionGuard)
class InventoryController {
  constructor(@Inject(InventoryService) private service: InventoryService) {}
  @Get('alerts')
  alerts(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.service.alerts(actor, { businessId, branchId })
  }
  @Get()
  read(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query() pages: unknown,
  ) {
    return this.service.read(
      actor,
      { businessId, branchId },
      parse(historyPages, pages),
    )
  }
  @Post()
  @HttpCode(200)
  write(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: unknown,
  ) {
    return this.service.execute(
      actor,
      { businessId, branchId },
      parse(inventoryCommand, body),
    )
  }
}
@Module({
  imports: [AuthModule, FloorModule],
  controllers: [InventoryController],
  providers: [InventoryService],
})
export class InventoryModule {}
