import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { ReturnsModule } from '../returns/returns.module';
import { SalesModule } from '../sales/sales.module';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ShopConfirmService } from './shop-confirm.service';
import { ShopCatalogueService } from './shop-catalogue.service';
import { ShopDetailsService } from './shop-details.service';
import { ShopEmailService } from './shop-email.service';
import { ShopFollowUpService } from './shop-follow-up.service';
import { ShopOfficeController } from './shop-office.controller';
import { ShopOfficeService } from './shop-office.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopPublicController } from './shop-public.controller';
import { ShopScheduler } from './shop.scheduler';
import { ShopSettingsService } from './shop-settings.service';

/** The public B2C shop and its Online orders (BUSINESS_LOGIC §24). */
@Module({
  imports: [
    AuditModule,
    NotificationsModule,
    SalesModule,
    PaymentsModule,
    ReturnsModule,
  ],
  controllers: [ShopPublicController, ShopOfficeController],
  providers: [
    ShopSettingsService,
    ShopCatalogueService,
    ShopOrdersService,
    ShopOfficeService,
    ShopConfirmService,
    ShopDetailsService,
    ShopEmailService,
    ShopFollowUpService,
    ShopScheduler,
    RateLimitGuard,
  ],
  exports: [ShopSettingsService, ShopScheduler],
})
export class ShopModule {}
