import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import { CustomerBalanceService } from './customer-balance.service';
import { GiveBackDto, UndoGiveBackDto, UseBalanceDto } from './dto/payment.dto';
import { GIVE_BACK_ROLES, PAYMENT_ROLES } from './payment-roles';

/** The money a customer has with us (§7c). Giving it back is a partner's. */
@ApiTags('Payments')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(...PAYMENT_ROLES)
@Controller('customers/:id/balance')
export class CustomerBalanceController {
  constructor(private balance: CustomerBalanceService) {}

  @Get()
  @ApiOperation({
    summary:
      'His balance with us, the payments it is made of, what was given back, and what he holds with no price yet',
  })
  view(@Param('id') id: string) {
    return this.balance.view(id);
  }

  @Post('use')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Pay what he owes from his balance: one order, or oldest first',
  })
  use(
    @Param('id') id: string,
    @Body() body: UseBalanceDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.balance.use(id, body.orderId, user.id);
  }

  @Post('give-back')
  @Roles(...GIVE_BACK_ROLES)
  @ApiOperation({
    summary:
      'Give some of his balance back to him, never more than it (idempotent via Idempotency-Key header)',
  })
  giveBack(
    @Param('id') id: string,
    @Body() body: GiveBackDto,
    @CurrentUser() user: { id: string },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.balance.giveBack(id, body, user.id, idempotencyKey);
  }

  @Post('give-back/:giveBackId/undo')
  @HttpCode(200)
  @Roles(...GIVE_BACK_ROLES)
  @ApiOperation({ summary: 'Undo money given back by mistake' })
  undo(
    @Param('id') id: string,
    @Param('giveBackId') giveBackId: string,
    @Body() body: UndoGiveBackDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.balance.undoGiveBack(id, giveBackId, body.reason, user.id);
  }
}
