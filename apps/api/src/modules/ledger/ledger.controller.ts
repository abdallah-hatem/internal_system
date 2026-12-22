import {
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { LedgerService, type LedgerFilters } from './ledger.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  CreateLedgerEntryDto,
  ReverseTransactionDto,
  UpdateLedgerEntryDto,
} from './dto/ledger.dto';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';

@ApiTags('Ledger')
@ApiBearerAuth()
/**
 * The ledger is readable by the office and correctable only by a partner.
 *
 * No role guard existed here, so any logged-in account could raise an entry or
 * reverse one — the two things that make the books say something different.
 */
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('CORE_PARTNER', 'ADMIN_SUPPORT')
@Controller('ledger')
export class LedgerController {
  constructor(private ledgerService: LedgerService) {}

  @Get()
  @ApiOperation({
    summary: 'List financial transactions with filtering and pagination',
  })
  findAll(@Query() query: LedgerFilters) {
    return this.ledgerService.findAll(query);
  }

  @Get('statement')
  statement(@Query() query: LedgerFilters) {
    return this.ledgerService.statement(query);
  }

  @Get('cycles')
  cycles() {
    return this.ledgerService.cycles();
  }

  /** Every category the ledger holds, for the list's filter. */
  @Get('categories')
  @ApiOperation({ summary: 'Every ledger category in use' })
  categories() {
    return this.ledgerService.categories();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a financial transaction by ID' })
  findOne(@Param('id') id: string) {
    return this.ledgerService.findOne(id);
  }

  /**
   * Record money in or out by hand: an expense or other income from the one
   * list (BUSINESS_LOGIC §9, L6). Core partners only — the office reads the
   * ledger and does not write it.
   */
  @Post()
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Record an expense or other income by hand' })
  create(@Body() body: CreateLedgerEntryDto, @CurrentUser() user: any) {
    return this.ledgerService.create(body, user.id);
  }

  /** Correct what an entry was for, or its note (§9, 2026-12-22). */
  @Patch(':id')
  @Roles('CORE_PARTNER')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateLedgerEntryDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.ledgerService.update(id, dto, user.id);
  }

  @Post(':id/reverse')
  @Roles('CORE_PARTNER')
  @ApiOperation({ summary: 'Reverse a financial transaction' })
  reverse(
    @Param('id') id: string,
    @Body() body: ReverseTransactionDto,
    @CurrentUser() user: any,
  ) {
    return this.ledgerService.reverse(id, body.reason, user.id);
  }
}
