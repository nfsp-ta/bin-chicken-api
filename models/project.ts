import { z } from 'zod';

export const ProjectSchema = z.object({
  projectId: z.number().int(),
  description: z.string().nullable(),
});
export type Project = z.infer<typeof ProjectSchema>;
