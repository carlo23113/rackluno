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
  posCommand,
  productCommand,
  receiptHistoryQuery,
} from '@rackluno/shared'
import {
  Actor,
  AuthModule,
  SessionGuard,
  ChecksSubscriptionInTransaction,
} from '../auth/auth.module'
import { FloorModule } from '../floor/floor.module'
import { parse } from '../validation'
import { PosService } from './pos.service'

@Controller('businesses/:businessId/branches/:branchId/pos')
@UseGuards(SessionGuard)
class PosController {
  constructor(@Inject(PosService) private pos: PosService) {}
  @Get()
  read(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.pos.read(actor, { businessId, branchId })
  }
  @Get('products')
  products(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.pos.products(actor, { businessId, branchId })
  }
  @Post('products')
  @HttpCode(200)
  saveProduct(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() command: unknown,
  ) {
    return this.pos.execute(
      actor,
      { businessId, branchId },
      parse(productCommand, command),
    )
  }
  @Get('receipts')
  history(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query() query: unknown,
  ) {
    return this.pos.history(
      actor,
      { businessId, branchId },
      parse(receiptHistoryQuery, query),
    )
  }
  @Get('receipts/:id')
  receipt(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pos.receipt(actor, { businessId, branchId }, id)
  }
  @ChecksSubscriptionInTransaction(true)
  @Post()
  @HttpCode(200)
  execute(
    @Actor() actor: string,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: unknown,
  ) {
    return this.pos.execute(
      actor,
      { businessId, branchId },
      parse(posCommand, body),
    )
  }
}
@Module({
  imports: [AuthModule, FloorModule],
  controllers: [PosController],
  providers: [PosService],
})
export class PosModule {}
