import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { ReturnsModule } from '../returns/returns.module';
import { SalesModule } from '../sales/sales.module';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ShopConfirmService } from './shop-confirm.service';
import { ShopCatalogueService } from './shop-catalogue.service';
import { ShopCustomersController } from './shop-customers.controller';
import { ShopCustomersService } from './shop-customers.service';
import { ShopDetailsService } from './shop-details.service';
import { ShopEmailService } from './shop-email.service';
import { ShopFollowUpService } from './shop-follow-up.service';
import { ShopOfficeController } from './shop-office.controller';
import { ShopOfficeService } from './shop-office.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopPublicController } from './shop-public.controller';
import { ShopScheduler } from './shop.scheduler';
import { ShopSettingsService } from './shop-settings.service';
import { ShopSavedDetailsService } from './shop-saved-details.service';
import { ShopShoppersService } from './shop-shoppers.service';
import { ShopStatsController } from './shop-stats.controller';
import { ShopStatsService } from './shop-stats.service';
import { ShopVisitsService } from './shop-visits.service';

/** The public B2C shop, its Online orders (BUSINESS_LOGIC §24) and its statistics (§25). */
@Module({
  imports: [
    AuditModule,
    NotificationsModule,
    SalesModule,
    PaymentsModule,
    ReturnsModule,
  ],
  controllers: [
    ShopPublicController,
    ShopOfficeController,
    ShopCustomersController,
    ShopStatsController,
  ],
  providers: [
    ShopSettingsService,
    ShopCatalogueService,
    ShopOrdersService,
    ShopOfficeService,
    ShopConfirmService,
    ShopDetailsService,
    ShopEmailService,
    ShopFollowUpService,
    ShopVisitsService,
    ShopStatsService,
    ShopSavedDetailsService,
    ShopShoppersService,
    ShopCustomersService,
    ShopScheduler,
    RateLimitGuard,
  ],
  exports: [ShopSettingsService, ShopScheduler],
})
export class ShopModule {}
