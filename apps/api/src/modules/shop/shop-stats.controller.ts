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
import { ShopStatsService } from './shop-stats.service';

/** The store's statistics, in the office (BUSINESS_LOGIC §25). Core partners only: they show what the store sold. */
@ApiTags('Store stats')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER')
@Controller('shop/stats')
export class ShopStatsController {
  constructor(private stats: ShopStatsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: "The store's visits for one period of Cairo days (?from, ?to)",
  })
  async read(@Query() query: Record<string, unknown>) {
    return { data: await this.stats.stats(query) };
  }

  @Get('left')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Visits that left without ordering (?from, ?to, ?stopped, ?page, ?pageSize)',
  })
  left(@Query() query: Record<string, unknown>) {
    return this.stats.left(query);
  }

  @Get('visits/:id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'One visit, step by step' })
  async visit(@Param('id') id: string) {
    return { data: await this.stats.visit(id) };
  }
}
