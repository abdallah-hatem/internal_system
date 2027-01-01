import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { BILL_EVERY, BILL_REMIND_BEFORE } from '../../common/recurring-bills';

/** A bill that repeats (§9, owner 2027-01-01). What may be said is the service's to check. */
export class BillDto {
  @IsString()
  @MaxLength(80)
  name: string;

  /** An expense category (`MANUAL_EXPENSE_CATEGORIES`). */
  @IsString()
  @MaxLength(64)
  category: string;

  @IsNumber()
  amount: number;

  @IsString()
  currency: string;

  @IsIn(BILL_EVERY)
  every: string;

  /** The next day it is to be paid, YYYY-MM-DD. */
  @IsString()
  nextDueOn: string;

  @IsInt()
  @IsIn(BILL_REMIND_BEFORE)
  remindDaysBefore: number;
}

export class PayBillDto {
  /** The day being paid: refused once it no longer is the bill's next one. */
  @IsString()
  dueOn: string;

  /** What was really paid, which need not be the usual amount. */
  @IsNumber()
  amount: number;

  @IsString()
  currency: string;

  @IsOptional()
  @IsNumber()
  fxRateToEgp?: number;

  /** The day it was paid; today when left out. */
  @IsOptional()
  @IsString()
  paidOn?: string;

  /** A partner who paid it from his own pocket (§9 "Paid by"). Left out, the business. */
  @IsOptional()
  @IsString()
  paidByUserId?: string | null;
}
