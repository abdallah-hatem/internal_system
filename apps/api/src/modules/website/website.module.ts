import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ShopModule } from '../shop/shop.module';
import { WebsiteService } from './website.service';
import { WebsiteController } from './website.controller';
import { WebsitePublicController } from './website-public.controller';

@Module({
  imports: [AuditModule, NotificationsModule, ShopModule],
  controllers: [WebsiteController, WebsitePublicController],
  providers: [WebsiteService],
  exports: [WebsiteService],
})
export class WebsiteModule {}
