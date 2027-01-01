import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { CostPaymentsController } from './cost-payments.controller';
import { CostPaymentsService } from './cost-payments.service';

/** What the business paid for goods and shipping, by day (BUSINESS_LOGIC §9). */
@Module({
  imports: [AuditModule],
  controllers: [CostPaymentsController],
  providers: [CostPaymentsService],
  exports: [CostPaymentsService],
})
export class CostPaymentsModule {}
