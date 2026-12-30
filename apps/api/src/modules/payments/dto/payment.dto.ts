import {
  IsUUID,
  IsNumber,
  IsString,
  IsOptional,
  IsDateString,
  IsPositive,
  IsBoolean,
  MaxLength,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';

/** More than any payment, and well inside what the column holds. */
const MAX_AMOUNT = 999_999_999_999;

export class CreatePaymentDto {
  @IsUUID('all')
  customerId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  @Type(() => Number)
  amount: number;

  @IsString()
  currency: string;

  /** Defaults to today when the caller does not say otherwise. */
  @IsOptional()
  @IsDateString()
  receivedOn?: string;

  @IsOptional()
  @IsString()
  method?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  /**
   * Put the money on this order (BUSINESS_LOGIC §7, 2026-10-10): the payer's
   * own, confirmed, still owing, and no more than it owes. Without it the
   * payment is recorded unallocated, as before.
   */
  @IsOptional()
  @IsUUID('all')
  orderId?: string;

  /**
   * Without `orderId`, put the money on the shop's unpaid orders oldest first
   * in the same transaction (§7). Ignored with `orderId`.
   */
  @IsOptional()
  @IsBoolean()
  applyOldestFirst?: boolean;

  /**
   * Pay one branch (BUSINESS_LOGIC §7, 2026-10-25): oldest first across that
   * branch's orders only, never more than the branch owes. Without it the
   * money goes across all the customer's orders, whatever their branch.
   */
  @IsOptional()
  @IsUUID('all')
  branchId?: string;

  /**
   * Keep what is more than the customer owes as his balance (§7c, owner
   * 2026-12-30): what he owes is paid first. Without it, more than he owes is
   * refused.
   */
  @IsOptional()
  @IsBoolean()
  keepExtra?: boolean;

  /** What the money is for ("deposit for the 400 headsets"). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Pay what he owes from the money he has with us: one order, or oldest first. */
export class UseBalanceDto {
  @IsOptional()
  @IsUUID('all')
  orderId?: string;
}

/** Hand some of his balance back to him. */
export class GiveBackDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  @Type(() => Number)
  amount: number;

  @IsOptional()
  @IsDateString()
  givenOn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  method?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UndoGiveBackDto {
  @IsString()
  @MaxLength(500)
  reason: string;
}

export class AllocatePaymentDto {
  @IsUUID('all')
  saleOrderId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  @Type(() => Number)
  amount: number;
}
