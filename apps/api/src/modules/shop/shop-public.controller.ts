import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { Surface } from '../../common/surface';
import {
  RateLimit,
  RateLimitGuard,
  takeBackAttempt,
} from '../../common/guards/rate-limit.guard';
import { isRefusal } from '../../common/api-error';
import { SHOP_PROOF_MAX_BYTES } from '../../shared-contract/shop';
import { SHOP_VISIT_HEADER } from '../../shared-contract/shop-stats';
import { shopperFor } from './shop-identity';
import { ShopSavedDetailsService } from './shop-saved-details.service';
import { ShopShoppersService } from './shop-shoppers.service';
import { apiBase } from './api-base';
import { ProofSizeInterceptor } from './proof-size.interceptor';
import { ShopConfirmService } from './shop-confirm.service';
import { ShopCatalogueService } from './shop-catalogue.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopSettingsService } from './shop-settings.service';
import { ShopVisitsService } from './shop-visits.service';
import { placeOf } from './visit-words';

const TEN_MINUTES = 10 * 60 * 1000;

/**
 * The public shop (BUSINESS_LOGIC §24; contract: plan §10 and
 * packages/shared/src/shop.ts). Guest checkout or a verified shopper. Writes are rate-limited per address.
 */
@ApiTags('Public Shop')
@Surface('public')
@UseGuards(RateLimitGuard)
@Controller('public/shop')
export class ShopPublicController {
  constructor(
    private config: ConfigService,
    private settings: ShopSettingsService,
    private catalogue: ShopCatalogueService,
    private orders: ShopOrdersService,
    private confirm: ShopConfirmService,
    private visits: ShopVisitsService,
    private shoppers: ShopShoppersService,
    private savedDetails: ShopSavedDetailsService,
  ) {}

  @Get('banners/:id')
  @Header('Content-Type', 'image/webp')
  @Header('Cache-Control', 'public, max-age=86400')
  async banner(@Param('id') id: string) {
    return new StreamableFile(await this.settings.bannerImage(id), {
      type: 'image/webp',
    });
  }

  @Get('config')
  @Header('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120')
  @ApiOperation({
    summary: 'Brand, InstaPay, delivery fees and pages for the shop',
  })
  async getConfig() {
    return { data: await this.settings.publicConfig() };
  }

  @Get('categories')
  @Header('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300')
  @ApiOperation({ summary: 'Categories with at least one product for sale' })
  async categories(@Req() req: Request) {
    return {
      data: await this.catalogue.categories(apiBase(this.config, req)),
    };
  }

  @Get('products')
  @Header('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120')
  @ApiOperation({
    summary: 'Products for sale: B2C price and a stock band, never a count',
  })
  products(@Query() query: Record<string, unknown>, @Req() req: Request) {
    // `z.coerce.boolean` reads the string "false" as true.
    const q = { ...query };
    if (q.featured === 'false' || q.featured === '') delete q.featured;
    return this.catalogue.list(q, apiBase(this.config, req));
  }

  @Get('products/:slug')
  @Header('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120')
  @ApiOperation({ summary: 'One product for sale, by its slug' })
  async product(@Param('slug') slug: string, @Req() req: Request) {
    return {
      data: await this.catalogue.bySlug(slug, apiBase(this.config, req)),
    };
  }

  /** Asked by the store on every account and checkout page of someone signed in, so also where a sign-in is noted. */
  @Get('account')
  @Header('Cache-Control', 'private, no-store')
  async account(@Req() req: Request) {
    const shopper = shopperFor(
      req.get('x-shop-ticket'),
      'history',
      this.config.get('SHOP_TICKET_SECRET'),
    );
    await this.shoppers.seen(shopper);
    return { data: await this.orders.history(shopper.id) };
  }

  /** POST, not PUT and DELETE: the gateway in front of the store lets nothing else through (deploy/contabo/gate.mjs). */
  @Post('account/details')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RateLimit(20, TEN_MINUTES)
  @ApiOperation({ summary: 'Keep delivery details for the next order' })
  async saveDetails(@Body() body: unknown, @Req() req: Request) {
    const who = this.owner(req);
    await this.savedDetails.save(who, body);
    return this.nextDelivery(who.id);
  }

  @Post('account/details/remove')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RateLimit(20, TEN_MINUTES)
  @ApiOperation({ summary: 'Remove the delivery details kept' })
  async removeDetails(@Req() req: Request) {
    const who = this.owner(req);
    await this.savedDetails.remove(who);
    return this.nextDelivery(who.id);
  }

  /** What their next checkout opens with: theirs, or once removed the last order's again. */
  private async nextDelivery(shopper: string) {
    const { delivery, kept } = await this.orders.history(shopper);
    return { data: { delivery, kept } };
  }

  /** Whose details: only ever the ticket says it, never the body. A ticket for reading or for an order does not do. */
  private owner(req: Request) {
    return shopperFor(
      req.get('x-shop-ticket'),
      'details',
      this.config.get('SHOP_TICKET_SECRET'),
    );
  }

  /** 201 for a new order; 200 with the same order when the idempotency key already placed one. */
  @Post('orders')
  @RateLimit(10, TEN_MINUTES)
  @ApiOperation({ summary: 'Place an order (InstaPay or cash on delivery)' })
  async place(
    @Body() body: unknown,
    @Req() req: Request,
    // The one status @HttpCode cannot say: 200 for a key that already placed
    // the order, 201 for a new one (plan §10).
    // eslint-disable-next-line no-restricted-syntax
    @Res({ passthrough: true }) res: Response,
  ) {
    const ticket = req.get('x-shop-ticket');
    const key = (body as { idempotencyKey?: unknown } | null)?.idempotencyKey;
    const shopper =
      ticket === undefined
        ? undefined
        : shopperFor(
            ticket,
            'checkout:' + (typeof key === 'string' ? key : ''),
            this.config.get('SHOP_TICKET_SECRET'),
          );
    const { order, created } = await this.orders
      .place(body, apiBase(this.config, req), shopper)
      .catch((e: unknown) => {
        // Our price moved, not the buyer: asking again is not spam (§24).
        if (isRefusal(e, 'PRICE_CHANGED')) takeBackAttempt(req);
        throw e;
      });
    if (created) {
      // Not waited for: the buyer's answer does not depend on a statistic, and it never throws (§25).
      void this.visits.ordered(req.get(SHOP_VISIT_HEADER), order, {
        language: (body as { locale?: unknown }).locale === 'en' ? 'en' : 'ar',
        userAgent: req.get('user-agent'),
      });
    }
    // eslint-disable-next-line no-restricted-syntax -- see the parameter above
    res.status(created ? 201 : 200);
    return { data: order };
  }

  /**
   * The store's own statistics (§25): what was done in a visit, by a random number. The limit is wide because many phones
   * share one address on Egypt's mobile networks; it stops a script, not a busy evening.
   */
  @Post('visits')
  @HttpCode(202)
  @RateLimit(1200, TEN_MINUTES)
  @ApiOperation({ summary: 'Count what was done in a visit to the store' })
  async visit(@Body() body: unknown, @Req() req: Request) {
    return {
      data: await this.visits.receive(
        body,
        req.get('user-agent'),
        placeOf(req.get('cf-ipcountry'), req.get('cf-ipcity')),
      ),
    };
  }

  @Get('orders/:number')
  @RateLimit(60, TEN_MINUTES)
  @ApiOperation({
    summary: 'An order, by its number and the phone it was placed with',
  })
  async read(
    @Param('number') number: string,
    @Query('phone') phone: string,
    @Req() req: Request,
  ) {
    return {
      data: await this.orders.readPublic(
        number,
        phone,
        apiBase(this.config, req),
      ),
    };
  }

  /** A POST, so the key is in no address and no log. It changes nothing. */
  @Post('orders/:number/confirmation/open')
  @HttpCode(200)
  @RateLimit(60, TEN_MINUTES)
  @ApiOperation({
    summary: 'A cash order, by the private link its buyer was sent on WhatsApp',
  })
  async openConfirmation(
    @Param('number') number: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    return {
      data: await this.confirm.open(number, body, apiBase(this.config, req)),
    };
  }

  @Post('orders/:number/confirmation')
  @HttpCode(200)
  @RateLimit(20, TEN_MINUTES)
  @ApiOperation({
    summary: 'The buyer confirms the cash order, or cancels it, in that link',
  })
  async answerConfirmation(
    @Param('number') number: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    return {
      data: await this.confirm.answer(number, body, apiBase(this.config, req)),
    };
  }

  @Post('orders/:number/payment-proof')
  @HttpCode(200)
  @RateLimit(10, TEN_MINUTES)
  @UseInterceptors(
    // Outermost, so multer's own refusal of a file over the limit comes back
    // as the coded PROOF_TOO_LARGE rather than a bare 413.
    ProofSizeInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: SHOP_PROOF_MAX_BYTES, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Send the InstaPay transfer screenshot (image or PDF, 5 MB)',
  })
  async proof(
    @Param('number') number: string,
    @Body() fields: Record<string, unknown>,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    return {
      data: await this.orders.addProof(
        number,
        fields,
        file,
        apiBase(this.config, req),
      ),
    };
  }
}
