import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PurchasesService } from './purchases.service';
import {
  RecordSupplierRefundDto,
  ReverseSupplierRefundDto,
} from './dto/refund.dto';
import { ChangeOrderRateDto } from './dto/change-rate.dto';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import type { ListQuery } from '../../common/list-query';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import type { Viewer } from '../../common/investor-scope';

@ApiTags('Purchases')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'))
@Controller('purchases')
export class PurchasesController {
  constructor(private purchasesService: PurchasesService) {}

  // Reads are scoped to the caller's cycles (common/investor-scope, R1).
  @Get()
  @ApiOperation({
    summary: 'List purchase orders (an investor: their cycles only)',
  })
  findAll(
    @Query() query: ListQuery & { cycleId?: string; status?: string },
    @CurrentUser() user: Viewer,
  ) {
    return this.purchasesService.findAll(query, user);
  }

  /**
   * Undo a supplier or loss refund: the money was handed back (§6, §9).
   * Declared before `:id` routes so `refunds` is never read as an order id.
   */
  @Post('refunds/:id/reverse')
  @UseGuards(RolesGuard)
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Undo a supplier refund (balancing ledger entry)' })
  reverseRefund(
    @Param('id') id: string,
    @Body() body: ReverseSupplierRefundDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.reverseRefund(id, body, user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get purchase order details' })
  findById(@Param('id') id: string, @CurrentUser() user: Viewer) {
    return this.purchasesService.findById(id, user);
  }

  @Post('items')
  @UseGuards(RolesGuard)
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Add item to a purchase order' })
  addItem(
    @Body()
    body: {
      purchaseOrderId: string;
      productId: string;
      orderedQty: number;
      unitPrice: number;
      discount?: number;
    },
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.addItem(body.purchaseOrderId, body, user.id);
  }

  @Put('items/:id')
  @UseGuards(RolesGuard)
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Update purchase order item (received qty)' })
  updateItem(
    @Param('id') id: string,
    @Body() body: { receivedQty?: number },
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.updateItem(id, body, user.id);
  }

  @Put(':id/rate')
  @UseGuards(RolesGuard)
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Change the rate of an order still in draft' })
  changeRate(
    @Param('id') id: string,
    @Body() body: ChangeOrderRateDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.changeRate(id, body.fxRateToEgp, user.id);
  }

  @Post(':id/refunds')
  @UseGuards(RolesGuard)
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Record a supplier refund' })
  recordRefund(
    @Param('id') id: string,
    @Body() body: RecordSupplierRefundDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.recordRefund(id, body, user.id);
  }
}

@ApiTags('Cycle Purchases')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'))
@Controller('cycles')
export class CyclePurchasesController {
  constructor(private purchasesService: PurchasesService) {}

  @Post(':cycleId/purchases')
  @UseGuards(RolesGuard)
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Create purchase order for a cycle' })
  create(
    @Param('cycleId') cycleId: string,
    @Body() body: CreatePurchaseOrderDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.create(cycleId, body, user.id);
  }

  @Get(':cycleId/purchases')
  @ApiOperation({ summary: 'List purchase orders for a cycle' })
  findByCycle(@Param('cycleId') cycleId: string, @CurrentUser() user: Viewer) {
    return this.purchasesService.findByCycle(cycleId, user);
  }
}
