import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Surface } from '../../common/surface';
import { WebsiteService } from './website.service';

@ApiTags('Public Website')
@Surface('public')
@Controller('public/website')
export class WebsitePublicController {
  constructor(private website: WebsiteService) {}

  @Get('config')
  @Header('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
  @ApiOperation({ summary: 'Public B2B website settings and hero content' })
  getConfig() {
    return this.website.getSettings();
  }

  @Get('categories')
  @Header('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
  @ApiOperation({ summary: 'Public categories with published products' })
  listCategories() {
    return this.website.listPublicCategories();
  }

  @Get('products')
  @Header('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300')
  @ApiOperation({ summary: 'Public published B2B product catalog' })
  listProducts(
    @Query()
    query: {
      categoryId?: string;
      search?: string;
      featured?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.website.listPublicProducts(query);
  }

  @Get('products/:id')
  @Header('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300')
  @ApiOperation({ summary: 'Public published product detail' })
  getProduct(@Param('id') id: string) {
    return this.website.getPublicProduct(id);
  }

  @Post('inquiries')
  @ApiOperation({ summary: 'Submit a B2B quote or wholesale inquiry' })
  submitInquiry(@Body() body: Record<string, unknown>) {
    return this.website.submitInquiry(body);
  }
}
