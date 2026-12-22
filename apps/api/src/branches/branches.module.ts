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
import { FloorModule } from '../floor/floor.module'
import {
  saveStoreSettings,
  forceLogout,
  accountStatus,
  updateAccess,
  assignment,
  createBranch,
  createEmployee,
} from '@rackluno/shared'
import { Actor, AuthModule, SessionGuard } from '../auth/auth.module'
import { parse } from '../validation'
import { BranchService } from './branches.service'

const Business = () => Param('businessId', ParseUUIDPipe)
const Branch = () => Param('branchId', ParseUUIDPipe)

@Controller()
@UseGuards(SessionGuard)
class BranchController {
  constructor(@Inject(BranchService) private service: BranchService) {}
  @Get('me')
  me(@Actor() actor: string) {
    return this.service.me(actor)
  }
  @Get('businesses/:businessId/settings')
  settings(@Actor() actor: string, @Business() business: string) {
    return this.service.settings(actor, business)
  }
  @Post('businesses/:businessId/settings')
  @HttpCode(204)
  saveSettings(
    @Actor() actor: string,
    @Business() business: string,
    @Body() body: unknown,
  ) {
    return this.service.saveSettings(
      actor,
      business,
      parse(saveStoreSettings, body),
    )
  }
  @Get('businesses/:businessId/branches')
  list(@Actor() actor: string, @Business() business: string) {
    return this.service.list(actor, business)
  }
  @Get('businesses/:businessId/branches/:branchId')
  read(
    @Actor() actor: string,
    @Business() business: string,
    @Branch() branch: string,
  ) {
    return this.service.read(actor, business, branch)
  }
  @Get('businesses/:businessId/users')
  users(@Actor() actor: string, @Business() business: string) {
    return this.service.directory(actor, business)
  }
  @Post('businesses/:businessId/users')
  createEmployee(
    @Actor() actor: string,
    @Business() business: string,
    @Body() body: unknown,
  ) {
    return this.service.createEmployee(
      actor,
      business,
      parse(createEmployee, body),
    )
  }
  @Post('businesses/:businessId/users/logout-all')
  @HttpCode(204)
  logoutAll(
    @Actor() actor: string,
    @Business() business: string,
    @Body() body: unknown,
  ) {
    const { userId, reason } = parse(forceLogout, body)
    return this.service.forceLogout(actor, business, userId, reason)
  }
  @Post('businesses/:businessId/users/status')
  @HttpCode(204)
  changeStatus(
    @Actor() actor: string,
    @Business() business: string,
    @Body() body: unknown,
  ) {
    return this.service.changeStatus(
      actor,
      business,
      parse(accountStatus, body),
    )
  }
  @Post('businesses/:businessId/users/access')
  @HttpCode(204)
  updateAccess(
    @Actor() actor: string,
    @Business() business: string,
    @Body() body: unknown,
  ) {
    return this.service.updateAccess(actor, business, parse(updateAccess, body))
  }
  @Get('businesses/:businessId/staff')
  staff(@Actor() actor: string, @Business() business: string) {
    return this.service.directory(actor, business, true)
  }
  @Post('businesses/:businessId/branches')
  create(
    @Actor() actor: string,
    @Business() business: string,
    @Body() body: unknown,
  ) {
    return this.service.create(actor, business, parse(createBranch, body))
  }
  @Post('businesses/:businessId/branches/:branchId/assignments')
  @HttpCode(204)
  assign(
    @Actor() actor: string,
    @Business() business: string,
    @Branch() branch: string,
    @Body() body: unknown,
  ) {
    return this.service.assign(actor, business, branch, parse(assignment, body))
  }
}
@Module({
  imports: [AuthModule, FloorModule],
  controllers: [BranchController],
  providers: [BranchService],
})
export class BranchModule {}
