import { z } from 'zod';

export const TimeEntrySchema = z.object({
  timeEntryId: z.number().int(),
  projectId: z.number().int(),
  projectName: z.string(),
  roleId: z.number().int().nullable(),
  roleName: z.string().nullable(),
  workTypeId: z.number().int().nullable(),
  workTypeName: z.string().nullable(),
  taskId: z.number().int().nullable(),
  date: z.iso.date().describe('The requested day, as YYYY-MM-DD.'),
  startTime: z.string().describe('24-hour HH:mm, e.g. "08:45".'),
  endTime: z.string().describe('24-hour HH:mm, e.g. "17:30".'),
  allDay: z.boolean(),
  hours: z.number(),
  billableHours: z.number(),
  billable: z.boolean(),
  publicNotes: z.string(),
  privateNotes: z.string(),
});
export type TimeEntry = z.infer<typeof TimeEntrySchema>;
