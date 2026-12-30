import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ShipmentLineDto } from './delivery.dto';

/** Shape only; the service refuses what makes no sense (rule 3). */
export class MissingDetailsDto {
  @IsIn(['SHIPPING_PROVIDER', 'SUPPLIER'])
  holder: 'SHIPPING_PROVIDER' | 'SUPPLIER';

  @IsOptional()
  @IsDateString()
  missingSince?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @IsOptional()
  @IsInt()
  @Type(() => Number)
  remindEveryDays?: number | null;
}

export class MarkMissingDto extends MissingDetailsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ShipmentLineDto)
  lines: ShipmentLineDto[];
}

class MissingDecisionDto {
  /** How many of them; all when left out. */
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  qty?: number;

  /** Which handover they were in, when several are open. */
  @IsOptional()
  @IsUUID('all')
  handoverId?: string;
}

export class MissingArrivedDto extends MissingDecisionDto {
  @IsOptional()
  @IsDateString()
  arrivedOn?: string;
}

export class MissingLostDto extends MissingDecisionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class MissingPaidDto extends MissingDecisionDto {
  @IsNumber()
  @Type(() => Number)
  amount: number;

  @IsString()
  @MaxLength(3)
  currency: string;

  @IsNumber()
  @Type(() => Number)
  fxRateToEgp: number;

  @IsOptional()
  @IsDateString()
  recordedOn?: string;

  @IsOptional()
  @IsIn(['SHIPPING_PROVIDER', 'SUPPLIER'])
  payer?: 'SHIPPING_PROVIDER' | 'SUPPLIER';

  /** More money is expected for them. */
  @IsOptional()
  @IsBoolean()
  more?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
