import type { ConfigService } from '@nestjs/config';

import { API_PREFIX } from '../../common/api-prefix';
import { publicBaseUrl } from '../../common/public-base-url';

type Headers = Record<string, string | string[] | undefined>;

/** This API's own address with its prefix, for the absolute image and proof URLs the contract carries. */
export function apiBase(
  config: ConfigService,
  req: { headers: Headers; protocol?: string },
): string {
  return `${publicBaseUrl(config.get<string>('PUBLIC_BASE_URL'), req)}/${API_PREFIX}`;
}
