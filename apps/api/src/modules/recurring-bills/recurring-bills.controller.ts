import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import { BillDto, PayBillDto } from './dto';
import { RecurringBillsService } from './recurring-bills.service';

/** Bills that come again (§9). Paying one writes the ledger, which only a core partner does. */
@ApiTags('Recurring bills')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER')
@Controller('recurring-bills')
export class RecurringBillsController {
  constructor(private bills: RecurringBillsService) {}

  @Get()
  list() {
    return this.bills.list();
  }

  @Post()
  create(@Body() dto: BillDto, @CurrentUser() user: { id: string }) {
    return this.bills.create(dto, user.id);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() dto: BillDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.bills.update(id, dto, user.id);
  }

  @Post(':id/stop')
  @HttpCode(200)
  stop(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.bills.stop(id, user.id);
  }

  @Post(':id/pay')
  pay(
    @Param('id') id: string,
    @Body() dto: PayBillDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.bills.pay(id, dto, user.id);
  }
}
