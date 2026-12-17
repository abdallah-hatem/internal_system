import { z } from 'zod';

/** Paginated<T> as the API sends it ({ data, meta }); packages/shared types it but has no schema for it. */
export const paginatedSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    data: z.array(item),
    meta: z.object({ page: z.number().int(), pageSize: z.number().int(), total: z.number().int(), totalPages: z.number().int() }),
  });
