import {
  Body,
  Post,
  UploadedFile,
  UseInterceptors,
  Controller,
  Get,
  Param,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_UPLOAD_BYTES } from '../files/image-pipeline';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import { WebsiteService } from './website.service';
import { ShopSettingsService } from '../shop/shop-settings.service';

@ApiTags('Website CMS')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER')
@Controller('website')
export class WebsiteController {
  constructor(
    private website: WebsiteService,
    private shopSettings: ShopSettingsService,
  ) {}

  @Get('banner-targets')
  async bannerTargets() {
    return { data: await this.shopSettings.bannerTargets() };
  }

  @Post('banner-images')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }),
  )
  async bannerImage(@UploadedFile() file?: { buffer: Buffer }) {
    return { data: await this.shopSettings.uploadBanner(file?.buffer) };
  }

  @Get('shop-settings')
  @ApiOperation({
    summary: 'The shop: InstaPay, cash on delivery, fees, pages (CORE_PARTNER)',
  })
  async getShopSettings() {
    return { data: await this.shopSettings.read() };
  }

  @Put('shop-settings')
  @ApiOperation({ summary: 'Update the shop settings (CORE_PARTNER)' })
  async updateShopSettings(
    @Body() body: unknown,
    @CurrentUser() user: { id: string },
  ) {
    return { data: await this.shopSettings.update(body, user.id) };
  }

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
  listProducts(
    @Query()
    query: {
      search?: string;
      published?: string;
      featured?: string;
      stock?: string;
    },
  ) {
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

  @Put('products/:id/offer')
  @ApiOperation({
    summary: "Set or end a product's offer: price and old price",
  })
  setOffer(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return this.website.setOffer(id, body, user.id);
  }

  @Get('categories')
  @ApiOperation({ summary: 'Categories, and whether the shop offers each' })
  async listCategories() {
    return { data: await this.website.listCategoriesForCms() };
  }

  @Patch('categories/:id')
  @ApiOperation({ summary: 'Offer a category on the shop, or keep it off' })
  async updateCategory(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return { data: await this.website.updateCategoryShop(id, body, user.id) };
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
