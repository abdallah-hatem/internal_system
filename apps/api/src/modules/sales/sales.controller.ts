import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  Headers,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import {
  SalesService,
  type CreateSaleOrderInput,
  type PriceCheckInput,
  type SamplesConversionInput,
  type SamplesReturnInput,
} from './sales.service';
import type { ListQuery } from '../../common/list-query';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { badRequest } from '../../common/api-error';
import {
  CONFIRM_AND_PAY_ROLES,
  SALES_PARTNER_ROLES,
  SALES_ROLES,
} from './sales-roles';
import { OrderHistoryService } from './order-history.service';
import {
  PriceAdjustmentsService,
  type PriceAdjustmentInput,
} from './price-adjustments.service';

@ApiTags('Sales')
@ApiBearerAuth()
/**
 * Selling is day-to-day office work; cancelling a confirmed order is not.
 *
 * No role guard existed here, so any logged-in account could cancel an order.
 */
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(...SALES_ROLES)
@Controller('sales/orders')
export class SalesController {
  constructor(
    private salesService: SalesService,
    private priceAdjustments: PriceAdjustmentsService,
    private orderHistory: OrderHistoryService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List sale orders: page/pageSize/search/sort, customerId (or walk-in), branchId (or none, with a customerId), status, from/to',
  })
  findAll(
    @Query()
    query: ListQuery & {
      customerId?: string;
      branchId?: string;
      status?: string;
      channel?: string;
      from?: string;
      to?: string;
    },
  ) {
    return this.salesService.findAll(query);
  }

  // Before `:id`, which would otherwise take "samples-at-shop" for an order id.
  @Get('samples-at-shop')
  @ApiOperation({
    summary:
      'What a shop holds as samples: its open samples orders, each product and its units (§4, owner 2026-10-25). A hint for New Order; never refuses a sale.',
  })
  samplesAtShop(@Query('customerId') customerId?: string) {
    return this.salesService.samplesAtShop(customerId);
  }

  @Get(':id/invoice')
  @ApiOperation({
    summary:
      'A confirmed sale as an invoice / delivery note: lines, totals, paid, still owed, and the shop balance before and after it. Refused for a draft or a cancelled order.',
  })
  invoice(@Param('id') id: string) {
    return this.salesService.invoice(id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get sale order details with allocations' })
  findById(@Param('id') id: string) {
    return this.salesService.findById(id);
  }

  @Post()
  @ApiOperation({
    summary:
      'Create a draft sale order, or with `confirm: true` create and confirm it in one transaction (idempotent via Idempotency-Key header)',
  })
  create(
    @Body() body: CreateSaleOrderInput,
    @CurrentUser() user: any,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.salesService.create(body, user.id, idempotencyKey);
  }

  @Post(':id/confirm')
  @ApiOperation({ summary: 'Confirm order and perform FIFO stock allocation' })
  confirmOrder(
    @Param('id') id: string,
    @Body()
    body: { version?: number; payFromBalance?: boolean } | undefined,
    @CurrentUser() user: any,
  ) {
    // `@Body()` is undefined when the request carries none, so `body.version`
    // threw and every caller that forgot it got a 500 reading "An unexpected
    // error occurred". The version is how two people editing one order are
    // kept from overwriting each other, so it is required — and saying so is
    // the whole job of this check.
    if (body?.version === undefined) {
      throw badRequest(
        'VERSION_REQUIRED',
        'Confirming an order requires the version it was read at.',
      );
    }
    return this.salesService.confirmOrder(
      id,
      user.id,
      body.version,
      body.payFromBalance,
    );
  }

  @Post(':id/confirm-and-pay')
  @Roles(...CONFIRM_AND_PAY_ROLES)
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Confirm & paid (§4, owner 2026-10-27): confirm a draft and record a payment of its full total on it, dated the sale’s day, in one transaction — refused for anything Confirm refuses, samples and the walk-in record. `payment.method` defaults to cash.',
  })
  confirmAndPay(
    @Param('id') id: string,
    @Body()
    body:
      | {
          version?: number;
          payment?: { method?: string };
          payFromBalance?: boolean;
        }
      | undefined,
    @CurrentUser() user: { id: string },
  ) {
    // The same rule as Confirm: the version it was read at, or nothing.
    if (body?.version === undefined) {
      throw badRequest(
        'VERSION_REQUIRED',
        'Confirming an order requires the version it was read at.',
      );
    }
    return this.salesService.confirmAndPay(
      id,
      user.id,
      body.version,
      body.payment,
      body.payFromBalance,
    );
  }

  @Get(':id/history')
  @ApiOperation({
    summary:
      'The order’s full history, oldest first: lines, returns, price changes, payments, samples, cancellation — with what it owed after each (§4, 2026-10-22).',
  })
  history(@Param('id') id: string) {
    return this.orderHistory.history(id);
  }

  @Post(':id/price-adjustments/preview')
  @Roles(...SALES_PARTNER_ROLES)
  @HttpCode(200)
  @ApiOperation({
    summary:
      'What lowering a confirmed line’s price would take off what the order owes — nothing written (§4, 2026-10-22).',
  })
  previewPriceAdjustment(
    @Param('id') id: string,
    @Body() body: PriceAdjustmentInput,
  ) {
    return this.priceAdjustments.preview(id, body);
  }

  @Post(':id/price-adjustments')
  @Roles(...SALES_PARTNER_ROLES)
  @ApiOperation({
    summary:
      'Lower a confirmed line’s price for the units the shop still holds, counted on the adjustment’s day (§4, 2026-10-22).',
  })
  adjustPrice(
    @Param('id') id: string,
    @Body() body: PriceAdjustmentInput,
    @CurrentUser() user: { id: string },
  ) {
    return this.priceAdjustments.create(id, body, user.id);
  }

  @Post(':id/cancel')
  @Roles(...SALES_PARTNER_ROLES)
  @ApiOperation({
    summary:
      'Cancel a sale order and release allocations. On samples still at a shop it is "Returned".',
  })
  cancelOrder(@Param('id') id: string, @CurrentUser() user: any) {
    return this.salesService.cancelOrder(id, user.id);
  }

  // ─── Samples at shops (BUSINESS_LOGIC §4, owner 2026-10-18) ──────────

  @Post(':id/samples/convert')
  @HttpCode(200)
  @ApiOperation({
    summary:
      "They're buying: the samples order becomes a confirmed sale, in place, with exactly these lines (as a new order sends them). Sample units kept come from what went out; units not kept go back to their batches; anything more is drawn from the shelf. With `keepAsSample`, units of those products not on the sale stay at the shop and the sale is a new order made from the samples (idempotent via Idempotency-Key header).",
  })
  convertSamples(
    @Param('id') id: string,
    @Body() body: SamplesConversionInput,
    @CurrentUser() user: { id: string },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.salesService.convertSamples(id, body, user.id, idempotencyKey);
  }

  @Post(':id/samples/return')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'The samples came back: with no `lines`, every unit back on the shelf (the order ends returned); with `lines`, only those units, each to the batch it left, and the rest stay samples on the order. `customerId` and `version` are what the screen showed.',
  })
  returnSamples(
    @Param('id') id: string,
    @Body() body: SamplesReturnInput | undefined,
    @CurrentUser() user: { id: string },
  ) {
    return this.salesService.returnSamples(id, user.id, body);
  }

  /** The units are gone for good and their cost lands on their cycles: a partner's call. */
  @Post(':id/samples/write-off')
  @HttpCode(200)
  @Roles(...SALES_PARTNER_ROLES)
  @ApiOperation({
    summary:
      'The shop kept the samples or they were lost: their landed cost becomes a cost of the cycles they came from.',
  })
  writeOffSamples(
    @Param('id') id: string,
    @Body() body: { reason?: string } | undefined,
    @CurrentUser() user: { id: string },
  ) {
    return this.salesService.writeOffSamples(id, body, user.id);
  }
}

/**
 * Would these lines sell below cost? (BUSINESS_LOGIC §4, 2026-10-11.)
 *
 * Its own path, beside the orders rather than under them: it is not an order
 * and writes nothing, and a screen watching for "the order was sent" must not
 * count every check the form makes as the user types. The roles are the
 * sales roles — the people who already read landed costs — named here rather
 * than left to the guard's default, which is to allow (rule 12).
 */
@ApiTags('Sales')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(...SALES_ROLES)
@Controller('sales')
export class PriceCheckController {
  constructor(private salesService: SalesService) {}

  @Post('price-check')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Would these lines sell below cost? Each line against the FIFO cost of the units it would draw, after its discount. A warning only — nothing is refused and nothing is written (BUSINESS_LOGIC §4).',
  })
  priceCheck(@Body() body: PriceCheckInput) {
    return this.salesService.priceCheck(body);
  }
}
