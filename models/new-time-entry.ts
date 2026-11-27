import { z } from 'zod';

const time24Hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a 24-hour time in HH:mm format');
const id = z.number().int().positive();

const newTimeEntryFields = z.object({
  date: z.iso.date().describe('Day to enter the time on, as YYYY-MM-DD.'),
  startTime: time24Hour.describe('24-hour HH:mm, e.g. "08:45".'),
  endTime: time24Hour.describe('24-hour HH:mm, e.g. "17:30". Must be after startTime on the same day.'),
  projectId: id.describe('From GET /projects.'),
  roleId: id.describe('From GET /projects/{projectId}/roles.'),
  workTypeId: id.describe('From GET /projects/{projectId}/work-types.'),
  publicNotes: z.string().trim().min(1).describe('Notes shown on the time entry. Required, must not be blank.'),
});

// HH:mm strings compare correctly as text.
export const NewTimeEntrySchema = newTimeEntryFields.refine(e => e.endTime > e.startTime, {
  path: ['endTime'],
  message: 'must be after startTime',
});
export type NewTimeEntry = z.infer<typeof NewTimeEntrySchema>;

export const CreatedTimeEntrySchema = newTimeEntryFields.extend({
  timeEntryId: z.number().int().nullable().describe('The id the site gave the saved entry, or null if it could not be found after saving.'),
});
export type CreatedTimeEntry = z.infer<typeof CreatedTimeEntrySchema>;
