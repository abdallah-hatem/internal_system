import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import { ComingPaymentsService } from './coming-payments.service';

/** What the business is still to pay, and what the partners' accounts hold (§12): their money, so theirs to read. */
@ApiTags('Coming payments')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER')
@Controller('coming-payments')
export class ComingPaymentsController {
  constructor(private coming: ComingPaymentsService) {}

  @Get()
  read() {
    return this.coming.read();
  }
}
