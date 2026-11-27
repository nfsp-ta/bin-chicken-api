import { ProjectSchema } from './project.js';
import { RoleSchema } from './role.js';
import { WorkTypeSchema } from './work-type.js';
import { TimeEntrySchema } from './time-entry.js';
import { NewTimeEntrySchema, CreatedTimeEntrySchema } from './new-time-entry.js';

export { ProjectSchema, RoleSchema, WorkTypeSchema, TimeEntrySchema, NewTimeEntrySchema, CreatedTimeEntrySchema };
export type { Project } from './project.js';
export type { Role } from './role.js';
export type { WorkType } from './work-type.js';
export type { TimeEntry } from './time-entry.js';
export type { NewTimeEntry, CreatedTimeEntry } from './new-time-entry.js';

// Every model, by the name it gets in the OpenAPI spec (see swagger.ts).
export const modelSchemas = {
  Project: ProjectSchema,
  Role: RoleSchema,
  WorkType: WorkTypeSchema,
  TimeEntry: TimeEntrySchema,
  NewTimeEntry: NewTimeEntrySchema,
  CreatedTimeEntry: CreatedTimeEntrySchema,
};
