import { z } from 'zod';

export const RoleSchema = z.object({
  roleId: z.number().int(),
  description: z.string().nullable(),
});
export type Role = z.infer<typeof RoleSchema>;
