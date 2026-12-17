import type { z } from 'zod';

import { badRequest } from '../../common/api-error';

/**
 * A body checked against the shared contract's zod schema, refused the way
 * every other refusal is (CLAUDE.md §9).
 *
 * A schema that names its own code as the message (`PHONE_INVALID` in
 * `egMobileSchema`) is refused with that code, so the buyer reads "that is not
 * an Egyptian mobile number" rather than "phone is not valid". Anything else is
 * VALIDATION_FAILED with the fields, as `validationRefusal` says it.
 */
export function parseOrRefuse<S extends z.ZodType>(
  schema: S,
  body: unknown,
): z.infer<S> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const issues = result.error.issues;
  const fields = [...new Set(issues.map((i) => i.path.join('.') || 'body'))];
  // Spelled out rather than thrown from the message: the code is a literal the
  // error-messages test can find, and a schema cannot invent a code.
  if (issues.some((i) => i.message === 'PHONE_INVALID')) {
    throw badRequest(
      'PHONE_INVALID',
      'That is not an Egyptian mobile number (010, 011, 012 or 015 and eight digits).',
    );
  }
  throw badRequest(
    'VALIDATION_FAILED',
    issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
    { fields: fields.join(', ') },
  );
}
