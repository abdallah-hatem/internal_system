import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import { ShopCustomersService } from './shop-customers.service';

/** Store customers, in the office (BUSINESS_LOGIC §24, 2026-12-31): names, phones and addresses, so core partners only. */
@ApiTags('Shop customers')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER')
@Controller('shop/customers')
export class ShopCustomersController {
  constructor(private customers: ShopCustomersService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Who signed in to the store or ordered from it (?kind, ?ordered, ?search, ?sort, ?page)',
  })
  list(@Query() query: Record<string, unknown>) {
    return this.customers.list(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'One of them with their orders, by sign-in or by any of their orders',
  })
  async detail(@Param('id') id: string) {
    return { data: await this.customers.detail(id) };
  }
}
