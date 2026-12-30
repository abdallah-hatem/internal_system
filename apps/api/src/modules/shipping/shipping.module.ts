import { Module } from '@nestjs/common';
import {
  ShippingController,
  CycleShippingController,
} from './shipping.controller';
import { ShippingService } from './shipping.service';
import { InventoryModule } from '../inventory/inventory.module';
import { MissingService } from './missing.service';
import { DeliveriesService } from './deliveries.service';
import { HandoversService } from './handovers.service';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CostingModule } from '../costing/costing.module';
import { PurchasesModule } from '../purchases/purchases.module';
import { CyclesModule } from '../cycles/cycles.module';

@Module({
  imports: [
    AuditModule,
    NotificationsModule,
    CostingModule,
    PurchasesModule,
    CyclesModule,
    InventoryModule,
  ],
  controllers: [ShippingController, CycleShippingController],
  providers: [
    ShippingService,
    DeliveriesService,
    HandoversService,
    MissingService,
  ],
  exports: [
    ShippingService,
    DeliveriesService,
    HandoversService,
    MissingService,
  ],
})
export class ShippingModule {}
