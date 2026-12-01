import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, RolesGuard } from '../../common/guards/roles.guard';
import type { Viewer } from '../../common/investor-scope';
import { StockTransfersService } from './stock-transfers.service';
import { CycleRemainderService } from './cycle-remainder.service';
import {
  CreateStockTransferDto,
  KeepOpenDto,
  PreviewStockTransferDto,
  UndoStockTransferDto,
} from './dto/stock-transfer.dto';
import { TRANSFER_WRITE_ROLES } from './stock-transfer-roles';

/**
 * A cycle's remainder (BUSINESS_LOGIC §8, owner 2026-12-01): keep the rest
 * open while the main part settles, and undo it. Reads are scoped like the
 * cycle (R1); every write is a core partner's (spec 17, CLAUDE.md rule 12).
 */
@ApiTags('Stock transfers')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('cycles')
export class CycleRemainderController {
  constructor(private remainders: CycleRemainderService) {}

  @Get(':id/remainder')
  @ApiOperation({ summary: "This cycle's open remainder, or null" })
  forParent(@Param('id') id: string, @CurrentUser() user: Viewer) {
    return this.remainders.forParent(id, user);
  }

  @Post(':id/remainder/preview')
  @Roles(...TRANSFER_WRITE_ROLES)
  @ApiOperation({
    summary: 'What keeping these goods open would be — nothing written',
  })
  preview(@Param('id') id: string, @Body() body: PreviewStockTransferDto) {
    return this.remainders.preview(id, body);
  }

  @Post(':id/remainder')
  @Roles(...TRANSFER_WRITE_ROLES)
  @ApiOperation({
    summary: 'Keep the rest of this cycle open as its remainder',
  })
  create(
    @Param('id') id: string,
    @Body() body: KeepOpenDto,
    @CurrentUser() user: Viewer,
  ) {
    return this.remainders.create(id, body, user.id);
  }

  @Post(':id/remainder/undo')
  @Roles(...TRANSFER_WRITE_ROLES)
  @ApiOperation({ summary: 'Undo keep open, while nothing happened on it' })
  undo(
    @Param('id') id: string,
    @Body() body: UndoStockTransferDto,
    @CurrentUser() user: Viewer,
  ) {
    return this.remainders.undo(id, body.reason, user.id);
  }
}

/**
 * Leftover stock moved to another cycle at its cost (BUSINESS_LOGIC §8, L5).
 *
 * Reads are scoped like the cycle (an investor: his own cycles, another's is
 * 404 — R1). Every write moves a cycle's cost and is a core partner's
 * (CLAUDE.md rule 12).
 */
@ApiTags('Stock transfers')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('cycles')
export class CycleTransfersController {
  constructor(private transfers: StockTransfersService) {}

  @Get(':id/transfers')
  @ApiOperation({ summary: 'Leftovers moved out of and into this cycle' })
  forCycle(@Param('id') id: string, @CurrentUser() user: Viewer) {
    return this.transfers.forCycle(id, user);
  }

  @Get(':id/transfers/movable')
  @ApiOperation({
    summary: 'What this cycle could move to another cycle now, per product',
  })
  movable(@Param('id') id: string, @CurrentUser() user: Viewer) {
    return this.transfers.movable(id, user);
  }

  @Post(':id/transfers/preview')
  @Roles(...TRANSFER_WRITE_ROLES)
  @ApiOperation({
    summary:
      'What moving these leftovers would be — lines, cost and the costs carried — nothing written',
  })
  preview(@Param('id') id: string, @Body() body: PreviewStockTransferDto) {
    return this.transfers.preview(id, body);
  }

  @Post(':id/transfers')
  @Roles(...TRANSFER_WRITE_ROLES)
  @ApiOperation({
    summary: "Move this cycle's leftovers to another cycle at cost",
  })
  create(
    @Param('id') id: string,
    @Body() body: CreateStockTransferDto,
    @CurrentUser() user: Viewer,
  ) {
    return this.transfers.create(id, body, user.id);
  }
}

@ApiTags('Stock transfers')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('stock-transfers')
export class StockTransfersController {
  constructor(private transfers: StockTransfersService) {}

  @Post(':id/undo')
  @Roles(...TRANSFER_WRITE_ROLES)
  @ApiOperation({
    summary: 'Undo a move of leftovers, while none of it has sold',
  })
  undo(
    @Param('id') id: string,
    @Body() body: UndoStockTransferDto,
    @CurrentUser() user: Viewer,
  ) {
    return this.transfers.undo(id, body.reason, user.id);
  }
}
