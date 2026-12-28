import { Module } from '@nestjs/common';
import { CurrencyRatesController } from './currency-rates.controller';
import { CurrencyRatesService } from './currency-rates.service';
import { AuditModule } from '../audit/audit.module';
import { DailyRatesService } from './daily-rates.service';

@Module({
  imports: [AuditModule],
  controllers: [CurrencyRatesController],
  providers: [CurrencyRatesService, DailyRatesService],
  exports: [CurrencyRatesService, DailyRatesService],
})
export class CurrencyRatesModule {}
