import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import { WebsiteService } from './website.service';

@ApiTags('Website CMS')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER')
@Controller('website')
export class WebsiteController {
  constructor(private website: WebsiteService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Read B2B website CMS settings (CORE_PARTNER)' })
  getSettings() {
    return this.website.getSettings();
  }

  @Put('settings')
  @ApiOperation({ summary: 'Update B2B website CMS settings (CORE_PARTNER)' })
  updateSettings(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return this.website.updateSettings(body, user.id);
  }

  @Get('products')
  @ApiOperation({
    summary: 'List active products with website publishing state',
  })
  listProducts(@Query() query: { search?: string; published?: string }) {
    return this.website.listProductsForCms(query);
  }

  @Put('products/:id')
  @ApiOperation({
    summary:
      'Update website visibility, badge, order, and gallery for a product',
  })
  updateProduct(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return this.website.updateProductWebsite(id, body, user.id);
  }

  @Get('inquiries')
  @ApiOperation({ summary: 'List B2B website inquiries (CORE_PARTNER)' })
  listInquiries(@Query() query: { status?: string; search?: string }) {
    return this.website.listInquiries(query);
  }

  @Patch('inquiries/:id')
  @ApiOperation({
    summary: 'Update B2B website inquiry status or internal note',
  })
  updateInquiry(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return this.website.updateInquiry(id, body, user.id);
  }
}
