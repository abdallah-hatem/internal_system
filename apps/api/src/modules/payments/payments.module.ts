import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { CustomerBalanceController } from './customer-balance.controller';
import { CustomerBalanceService } from './customer-balance.service';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [AuditModule, NotificationsModule],
  controllers: [PaymentsController, CustomerBalanceController],
  providers: [PaymentsService, CustomerBalanceService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
