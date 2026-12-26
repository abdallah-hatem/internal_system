import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  StreamableFile,
  Header,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import { apiBase } from './api-base';
import { ShopConfirmService } from './shop-confirm.service';
import { ShopDetailsService } from './shop-details.service';
import { ShopOfficeService } from './shop-office.service';
import { ShopOrdersService } from './shop-orders.service';

/**
 * Online orders, in the office (BUSINESS_LOGIC §24). Core partners only: every
 * one of these moves stock or money (CLAUDE.md §12).
 */
@ApiTags('Shop orders')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER')
@Controller('shop/orders')
export class ShopOfficeController {
  constructor(
    private config: ConfigService,
    private office: ShopOfficeService,
    private orders: ShopOrdersService,
    private asking: ShopConfirmService,
    private details: ShopDetailsService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Online orders, needing action first (?status, ?payment, ?period, ?search, ?page)',
  })
  list(@Query() query: Record<string, unknown>, @Req() req: Request) {
    return this.office.list(query, apiBase(this.config, req));
  }

  /** Declared before `:id`, or "summary" would be read as an order id. */
  @Get('summary')
  @ApiOperation({
    summary:
      "Today's online sales: the goods of orders that became a sale today (Cairo)",
  })
  async summary() {
    return { data: await this.office.todaySummary() };
  }

  @Get(':id')
  @ApiOperation({ summary: 'One online order with its proofs and history' })
  async detail(@Param('id') id: string, @Req() req: Request) {
    return { data: await this.asking.detail(id, apiBase(this.config, req)) };
  }

  /** The proof's bytes, behind the login. Never cached by anything shared. */
  @Get(':id/proofs/:proofId')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'A payment proof the buyer sent' })
  async proof(@Param('id') id: string, @Param('proofId') proofId: string) {
    const { buffer, mimeType } = await this.orders.proofFile(id, proofId);
    return new StreamableFile(buffer, { type: mimeType });
  }

  @Post(':id/payment-received')
  @HttpCode(200)
  @ApiOperation({
    summary: 'The InstaPay money arrived: the sale, paid in full',
  })
  async paymentReceived(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.paymentReceived(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  @Post(':id/payment-not-found')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'The money was not found: awaiting payment again for 20 minutes (a late one: expired again)',
  })
  async paymentNotFound(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.paymentNotFound(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  @Post(':id/confirm-asked')
  @HttpCode(200)
  @ApiOperation({
    summary: 'The WhatsApp message asking the buyer to confirm was sent',
  })
  async confirmAsked(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.asking.asked(id, user.id, apiBase(this.config, req)),
    };
  }

  @Post(':id/details')
  @HttpCode(200)
  @ApiOperation({
    summary: "The buyer's name, phone and address corrected before it ships",
  })
  async editDetails(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.details.edit(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cash on delivery confirmed by the office: the sale, unpaid',
  })
  async confirm(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.confirm(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  @Post(':id/ship')
  @HttpCode(200)
  @ApiOperation({ summary: 'Shipped' })
  async ship(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.ship(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  @Post(':id/deliver')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Delivered (cash on delivery: the cash is recorded)',
  })
  async deliver(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.deliver(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  @Post(':id/returned')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Cash on delivery refused at the door: units back, and the delivery fee if the courier took it',
  })
  async returned(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.returned(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  /** Answers what to send back for these units; writes nothing. A POST because the units are its body. */
  @Post(':id/return-quote')
  @HttpCode(200)
  @ApiOperation({
    summary: 'The money to send back for the units that came back',
  })
  async returnQuote(@Param('id') id: string, @Body() body: unknown) {
    return { data: await this.office.returnQuote(id, body) };
  }

  @Post(':id/return')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Goods of a delivered order came back, or an InstaPay parcel did: the return, its refund, and the delivery fee if given back',
  })
  async return(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.return(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Cancel with a reason (after payment: refunded: true records the refund)',
  })
  async cancel(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    return {
      data: await this.office.cancel(
        id,
        body,
        user.id,
        apiBase(this.config, req),
      ),
    };
  }
}
