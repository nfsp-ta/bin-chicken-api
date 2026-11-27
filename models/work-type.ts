import { z } from 'zod';

export const WorkTypeSchema = z.object({
  workTypeId: z.number().int(),
  description: z.string().nullable(),
});
export type WorkType = z.infer<typeof WorkTypeSchema>;
