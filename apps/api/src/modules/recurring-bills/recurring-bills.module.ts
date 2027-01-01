import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { CostPaymentsModule } from '../cost-payments/cost-payments.module';
import { LedgerModule } from '../ledger/ledger.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ComingPaymentsController } from './coming-payments.controller';
import { ComingPaymentsService } from './coming-payments.service';
import { RecurringBillsController } from './recurring-bills.controller';
import { RecurringBillsService } from './recurring-bills.service';

/** Bills that repeat (§9), and everything still to pay (§12). */
@Module({
  imports: [AuditModule, LedgerModule, NotificationsModule, CostPaymentsModule],
  controllers: [RecurringBillsController, ComingPaymentsController],
  providers: [RecurringBillsService, ComingPaymentsService],
  exports: [RecurringBillsService],
})
export class RecurringBillsModule {}
