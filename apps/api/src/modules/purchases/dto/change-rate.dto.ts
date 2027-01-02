import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber } from 'class-validator';

export class ChangeOrderRateDto {
  /** Shape only: the service says what is wrong with a rate, with a code. */
  @ApiProperty({ example: 14.5242 })
  @IsNumber()
  @Type(() => Number)
  fxRateToEgp!: number;
}
