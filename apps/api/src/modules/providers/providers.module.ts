import { Module } from '@nestjs/common';
import { ProvidersController } from './providers.controller';
import { ProvidersService } from './providers.service';
import { AuditModule } from '../audit/audit.module';
import { CostingModule } from '../costing/costing.module';

@Module({
  imports: [AuditModule, CostingModule],
  controllers: [ProvidersController],
  providers: [ProvidersService],
  exports: [ProvidersService],
})
export class ProvidersModule {}
