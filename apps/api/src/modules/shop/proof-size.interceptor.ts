import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Observable, catchError, throwError } from 'rxjs';

import { badRequest } from '../../common/api-error';
import { SHOP_PROOF_MAX_BYTES } from '../../shared-contract/shop';

/**
 * Multer refuses a file over its limit before the service ever sees it, with
 * Nest's bare "Payload Too Large" — no code, so the site could only show a
 * generic error. Placed before the FileInterceptor, this turns that refusal
 * into the coded PROOF_TOO_LARGE the service would have said (§9).
 */
@Injectable()
export class ProofSizeInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((err: unknown) =>
        throwError(() =>
          err instanceof PayloadTooLargeException
            ? badRequest('PROOF_TOO_LARGE', 'The file is larger than 5 MB.', {
                mb: SHOP_PROOF_MAX_BYTES / 1024 / 1024,
              })
            : err,
        ),
      ),
    );
  }
}
