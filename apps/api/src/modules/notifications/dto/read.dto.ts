import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsUUID } from 'class-validator';
import { MAX_PAGE_SIZE } from '../../../common/dto/pagination.dto';

/** The notifications ticked on one page of the inbox. */
export class ReadNotificationsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_PAGE_SIZE)
  @IsUUID(undefined, { each: true })
  ids!: string[];
}
