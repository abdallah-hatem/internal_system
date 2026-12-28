import {
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

/** What the business paid of an order or a leg (§9, 2026-12-28). */
export class CreateCostPaymentDto {
  /** In the order's or the leg's own currency. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'amount must be greater than 0' })
  @Type(() => Number)
  amount: number;

  /** The Cairo day it was paid, YYYY-MM-DD. */
  @IsString()
  paidOn: string;

  /** Shape only: the service says what is wrong with a rate, with a code. */
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  rateToEgp?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
