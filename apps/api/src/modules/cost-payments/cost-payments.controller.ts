import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import type { Viewer } from '../../common/investor-scope';
import { LENDER_READ_ROLES, LENDER_WRITE_ROLES } from '../lenders/lender-roles';
import { CostPaymentsService } from './cost-payments.service';
import { CreateCostPaymentDto } from './dto/cost-payment.dto';

/**
 * What the business paid its suppliers and shipping companies (§9,
 * 2026-12-28). It moves money: a core partner's to write, the office's to read
 * (CLAUDE.md rule 12), the same people as a friend's payment.
 */
@ApiTags('Cost payments')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller()
export class CostPaymentsController {
  constructor(private payments: CostPaymentsService) {}

  @Get('cycles/:id/cost-payments')
  @Roles(...LENDER_READ_ROLES)
  @ApiOperation({
    summary: 'What was paid of each order and leg, and the rest',
  })
  forCycle(@Param('id') id: string) {
    return this.payments.forCycle(id);
  }

  @Post('purchases/:id/payments')
  @Roles(...LENDER_WRITE_ROLES)
  @ApiOperation({ summary: 'The business paid the supplier' })
  payOrder(
    @Param('id') id: string,
    @Body() body: CreateCostPaymentDto,
    @CurrentUser() user: Viewer,
  ) {
    return this.payments.record({ kind: 'ORDER', id }, body, user.id);
  }

  @Post('shipping/legs/:id/payments')
  @Roles(...LENDER_WRITE_ROLES)
  @ApiOperation({ summary: 'The business paid the shipping company' })
  payLeg(
    @Param('id') id: string,
    @Body() body: CreateCostPaymentDto,
    @CurrentUser() user: Viewer,
  ) {
    return this.payments.record({ kind: 'LEG', id }, body, user.id);
  }

  @Post('cost-payments/:id/undo')
  @Roles(...LENDER_WRITE_ROLES)
  @ApiOperation({ summary: 'Undo a payment, once' })
  undo(@Param('id') id: string, @CurrentUser() user: Viewer) {
    return this.payments.undo(id, user.id);
  }
}
