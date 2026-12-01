import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Shape only. Zero, negative, too many, a product twice, no lines and a blank
 * reason are refused by the service with their own codes (rule 9), so the
 * assistant — planned, §16 — calling the service directly is held to the same
 * rules as the form.
 */
export class TransferLineDto {
  @IsUUID('all')
  productId: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Type(() => Number)
  qty: number;
}

/** Units out at a shop to move with the leftovers (§8, owner 2026-12-01). */
export class TransferSampleLineDto {
  /** The open samples order the units are on. */
  @IsUUID('all')
  orderId: string;

  @IsUUID('all')
  productId: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Type(() => Number)
  qty: number;
}

/**
 * POST /cycles/:id/transfers/preview — what a move would be, nothing written
 * (§8, 2026-12-01). The lines and the switch only; the server works the rest
 * out, and works it out again when the move is made.
 */
export class PreviewStockTransferDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines: TransferLineDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TransferSampleLineDto)
  samples?: TransferSampleLineDto[];

  /**
   * Carry the leftovers' share of this cycle's costs (§8, owner
   * 2026-12-01). The form's switch is on by default; absent here is off.
   */
  @IsOptional()
  @IsBoolean()
  carryCosts?: boolean;
}

/** POST /cycles/:id/transfers — move this cycle's leftovers to another cycle (§8, L5). */
export class CreateStockTransferDto extends PreviewStockTransferDto {
  @IsUUID('all')
  toCycleId: string;

  /** The Cairo day the units moved; today when not given. */
  @IsOptional()
  @IsDateString()
  movedOn?: string;

  @IsString()
  @MaxLength(500)
  reason: string;
}

/** POST /stock-transfers/:id/undo — a reason travels with every undo (§9). */
export class UndoStockTransferDto {
  @IsString()
  @MaxLength(500)
  reason: string;
}

/**
 * POST /cycles/:id/remainder — keep the rest of a cycle open as its remainder
 * (§8, owner 2026-12-01): the move's lines and switch, the day and why. No
 * target and no amounts: the remainder is made by the call, and its capital
 * and shares are worked out on the server (a body sending its own is
 * refused by the whitelist).
 */
export class KeepOpenDto extends PreviewStockTransferDto {
  /** The Cairo day the goods were kept open; today when not given. */
  @IsOptional()
  @IsDateString()
  movedOn?: string;

  @IsString()
  @MaxLength(500)
  reason: string;
}
