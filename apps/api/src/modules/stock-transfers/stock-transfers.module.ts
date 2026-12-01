import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import {
  CycleRemainderController,
  CycleTransfersController,
  StockTransfersController,
} from './stock-transfers.controller';
import { StockTransfersService } from './stock-transfers.service';
import { CycleRemainderService } from './cycle-remainder.service';

/**
 * Leftover stock moved to another cycle at its cost (BUSINESS_LOGIC §8, L5),
 * and a cycle's remainder kept open by the same move (§8, 2026-12-01).
 */
@Module({
  imports: [AuditModule],
  controllers: [
    CycleTransfersController,
    StockTransfersController,
    CycleRemainderController,
  ],
  providers: [StockTransfersService, CycleRemainderService],
  exports: [StockTransfersService, CycleRemainderService],
})
export class StockTransfersModule {}
