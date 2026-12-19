import { Type } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class PushSubscriptionKeysDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  p256dh!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  auth!: string;
}

export class PushSubscribeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  @Matches(/^https?:\/\//)
  endpoint!: string;

  @IsObject()
  @ValidateNested()
  @Type(() => PushSubscriptionKeysDto)
  keys!: PushSubscriptionKeysDto;

  @IsOptional()
  @IsIn(['en', 'ar'])
  locale?: 'en' | 'ar';
}

export class PushUnsubscribeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  @Matches(/^https?:\/\//)
  endpoint!: string;
}
