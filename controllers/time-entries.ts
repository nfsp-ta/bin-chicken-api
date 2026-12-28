import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { postBack, withSitePage } from '../site.js';
import type { Page } from 'playwright';
import type { IsoDate } from '../utils.js';
import { NewTimeEntrySchema } from '../models/index.js';
import type { CreatedTimeEntry, NewTimeEntry, TimeEntry } from '../models/index.js';
import { parseIsoDate, toCalendarDayNumber, toIsoDate, toSiteDate, toSiteTime, to24HourTime, validateBody } from '../utils.js';

// Globals defined by the time tracking site's own page script; only referenced
// inside page.evaluate() callbacks, which run in the browser.
declare const arrTimeEntries: string[][] | undefined;
declare const arrRoles: string[][] | undefined;
declare const arrWorkType: string[][] | undefined;

export const timeEntriesRouter = Router();

// Shows the calendar week containing the given day. Selecting a day in the
// calendar posts the form back with the day's number as the event argument.
const showWeekOf = (page: Page, date: IsoDate) =>
  postBack(page, 'ctl00$MPContent$calTimeEntry', String(toCalendarDayNumber(date)));

// Reads the time entries for one day. Shows that day's week first, then reads the
// entries the page embeds, with role and work type lookups, as global arrays.
// See the "// N = field" comments in the page's inline script.
const readTimeEntries = async (page: Page, date: IsoDate): Promise<TimeEntry[]> => {
  await showWeekOf(page, date);

  const siteDate = toSiteDate(date);
  const rows = await page.evaluate((siteDate: string) => {
    const entries = typeof arrTimeEntries === 'undefined' ? [] : arrTimeEntries;
    const roles = typeof arrRoles === 'undefined' ? [] : arrRoles;
    const workTypes = typeof arrWorkType === 'undefined' ? [] : arrWorkType;
    const nameFor = (list: string[][], id: string, projectId: string) =>
      list.find(x => String(x[0]) === String(id) && String(x[2]) === String(projectId))?.[1]
      ?? list.find(x => String(x[0]) === String(id))?.[1]
      ?? null;

    return entries
      .filter(e => e[6] === siteDate)
      .map((e): Omit<TimeEntry, 'date'> => ({
        timeEntryId: Number.parseInt(e[0], 10),
        projectId: Number.parseInt(e[3], 10),
        projectName: e[15],
        roleId: Number.parseInt(e[17], 10) || null,
        roleName: nameFor(roles, e[17], e[3]),
        workTypeId: Number.parseInt(e[2], 10) || null,
        workTypeName: nameFor(workTypes, e[2], e[3]),
        taskId: Number.parseInt(e[4], 10) || null,
        startTime: e[7],
        endTime: e[8],
        allDay: e[9] === 'True',
        hours: Number.parseFloat(e[10]),
        billableHours: Number.parseFloat(e[11]),
        billable: e[12] === 'True',
        publicNotes: e[13],
        privateNotes: e[14],
      }));
  }, siteDate);

  return rows
    .map(row => ({
      ...row,
      date: toIsoDate(date),
      startTime: to24HourTime(row.startTime),
      endTime: to24HourTime(row.endTime),
    }))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
};

// Rejects a missing or invalid ?date= before a browser is launched.
const requireDateQuery = (req: Request, res: Response, next: NextFunction) => {
  req.date = parseIsoDate(req.query.date);
  if (!req.date) {
    return res.status(400).send({ error: 'Query parameter "date" is required and must be a valid date in YYYY-MM-DD format.' });
  }
  next();
};

timeEntriesRouter.get('/time-entries', requireDateQuery, withSitePage(async (req, page) => {
  // #swagger.responses[200] = { description: 'OK', schema: [{ $ref: '#/definitions/TimeEntry' }] }
  // #swagger.parameters['date'] = { in: 'query', required: true, type: 'string', format: 'date', description: 'Day to list time entries for, as YYYY-MM-DD.' }
  return readTimeEntries(page, req.date!);
}));

timeEntriesRouter.post('/time-entries', validateBody(NewTimeEntrySchema), withSitePage(async (req, page) => {
  // #swagger.parameters['body'] = { in: 'body', required: true, description: 'The time entry to create.', schema: { $ref: '#/definitions/NewTimeEntry' } }
  // #swagger.responses[201] = { description: 'Created', schema: { $ref: '#/definitions/CreatedTimeEntry' } }
  // #swagger.responses[400] = { description: 'Missing or invalid request body' }
  // #swagger.responses[401] = { description: 'Missing or invalid credentials' }
  // #swagger.responses[409] = { description: 'The site did not save the entry, e.g. it overlaps an existing time entry' }
  const entry: NewTimeEntry = req.body;
  const siteDate = toSiteDate(parseIsoDate(entry.date)!);
  const startTime = toSiteTime(entry.startTime);
  const endTime = toSiteTime(entry.endTime);

  await page.locator('#txtDate').focus();
  await page.locator('#txtDate').pressSequentially(siteDate);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.waitForLoadState('networkidle');
  await page.locator('#ddlStartTime').selectOption(startTime);
  await page.locator('#ddlEndTime').selectOption(endTime);
  await page.locator('#ddlProject').selectOption(`${entry.projectId}`);
  await page.locator('#ddlRole').selectOption(`${entry.roleId}`);
  await page.locator('#ddlWorkType').selectOption(`${entry.workTypeId}`);
  await page.locator('#txtPublicNotes').fill(entry.publicNotes);

  // The site rejects some saves (such as an entry that overlaps an existing one)
  // by redisplaying the page, not by returning an HTTP error, so a save only
  // counts if a new entry id appears. Remember the ids present before saving.
  const readEntryIds = () =>
    page.evaluate(() => {
      const entries = typeof arrTimeEntries === 'undefined' ? [] : arrTimeEntries;
      return entries.map(e => Number.parseInt(e[0], 10));
    });
  const idsBefore = new Set(await readEntryIds());

  await page.getByRole('link', { name: 'Save Changes' }).click();
  await page.waitForLoadState('networkidle');

  // Look the saved entry up in the page's embedded entries to report its id.
  const newIds = await page.evaluate(
    ({ siteDate, startTime, endTime, projectId, idsBefore }) => {
      const entries = typeof arrTimeEntries === 'undefined' ? [] : arrTimeEntries;
      return entries
        .filter(e => e[6] === siteDate && e[7]?.trim() === startTime && e[8]?.trim() === endTime && String(e[3]) === String(projectId))
        .map(e => Number.parseInt(e[0], 10))
        .filter(id => !idsBefore.includes(id));
    },
    { siteDate, startTime, endTime, projectId: entry.projectId, idsBefore: [...idsBefore] },
  );

  if (!newIds.length) {
    // Nothing new was saved. Surface any message the site displayed, e.g. an overlap error.
    const siteMessage = await page.evaluate(() => {
      // The site shows e.g. "The time entry you are trying to save overlaps with another time."
      const text = document.querySelector('#lblErrorMessage')?.textContent?.replace(/\s+/g, ' ').trim();
      return text || null;
    });
    req.res!.status(409);
    return {
      error: siteMessage ?? 'The omnipotent Bin Chicken rejects your time entry forthwith! Dare not to anger it a second time.',
    };
  }

  req.res!.status(201);
  const created: CreatedTimeEntry = { ...entry, timeEntryId: Math.max(...newIds) };
  return created;
}));


timeEntriesRouter.param('timeEntryId', (req: Request, res: Response, next: NextFunction, val: string) => {
  req.timeEntryId = /^\d+$/.test(val) ? Number.parseInt(val, 10) : undefined;
  if (!req.timeEntryId) {
    return res.status(400).send({ error: 'Path parameter "timeEntryId" must be a positive whole number.' });
  }
  next();
});

timeEntriesRouter.delete('/time-entries/:timeEntryId', requireDateQuery, withSitePage(async (req, page) => {
  // #swagger.parameters['timeEntryId'] = { in: 'path', required: true, type: 'integer', description: 'From GET /time-entries.' }
  // #swagger.parameters['date'] = { in: 'query', required: true, type: 'string', format: 'date', description: 'Day the time entry is on, as YYYY-MM-DD. The site only shows one week at a time, so it needs the day to find the entry.' }
  // #swagger.responses[200] = { description: 'Deleted. The body is the entry as it was before deleting.', schema: { $ref: '#/definitions/TimeEntry' } }
  // #swagger.responses[400] = { description: 'Invalid time entry id or date' }
  // #swagger.responses[401] = { description: 'Missing or invalid credentials' }
  // #swagger.responses[404] = { description: 'No time entry with that id on that day' }
  // #swagger.responses[409] = { description: 'The site did not delete the entry' }
  const date = req.date!;
  const timeEntryId = req.timeEntryId!;

  const entry = (await readTimeEntries(page, date)).find(e => e.timeEntryId === timeEntryId);
  if (!entry) {
    req.res!.status(404);
    return { error: `No time entry ${timeEntryId} on ${toIsoDate(date)}.` };
  }

  // Do what clicking the entry and then "Delete This Entry" does: populatetimeentry()
  // loads the entry into the form (and sets #txtEntryID, which says which entry to
  // delete), and the button posts the form back. The button's ConfirmDelete()
  // dialog is skipped because the postback is sent directly.
  await page.evaluate((id: number) => {
    (window as unknown as { populatetimeentry: (id: string) => void }).populatetimeentry(String(id));
  }, timeEntryId);
  await postBack(page, 'ctl00$MPContent$btnDeleteEntry', '');

  // The site reports problems by redisplaying the page, not with an HTTP error,
  // so read any message now, then check the entry is really gone.
  const siteMessage = await page.evaluate(() =>
    document.querySelector('#lblErrorMessage')?.textContent?.replace(/\s+/g, ' ').trim() || null);
  const stillThere = (await readTimeEntries(page, date)).some(e => e.timeEntryId === timeEntryId);
  if (stillThere) {
    req.res!.status(409);
    return { error: siteMessage ?? 'The Bin Chicken clutches this time entry and will not let it go.' };
  }

  return entry;
}));

timeEntriesRouter.put('/time-entries/:timeEntryId', requireDateQuery, validateBody(NewTimeEntrySchema), withSitePage(async (req, page) => {
  // #swagger.parameters['timeEntryId'] = { in: 'path', required: true, type: 'integer', description: 'From GET /time-entries.' }
  // #swagger.parameters['date'] = { in: 'query', required: true, type: 'string', format: 'date', description: 'Day the time entry is currently on, as YYYY-MM-DD. The site only shows one week at a time, so it needs the day to find the entry. To move the entry to another day, put the new day in the body.' }
  // #swagger.parameters['body'] = { in: 'body', required: true, description: 'The new values. Replaces every field of the time entry, so send all of them.', schema: { $ref: '#/definitions/NewTimeEntry' } }
  // #swagger.responses[200] = { description: 'Updated. The body is the entry as the site now shows it.', schema: { $ref: '#/definitions/TimeEntry' } }
  // #swagger.responses[400] = { description: 'Invalid time entry id, date or request body' }
  // #swagger.responses[401] = { description: 'Missing or invalid credentials' }
  // #swagger.responses[404] = { description: 'No time entry with that id on that day' }
  // #swagger.responses[409] = { description: 'The site did not save the changes, e.g. the entry would overlap another time entry' }
  const timeEntryId = req.timeEntryId!;
  const update: NewTimeEntry = req.body;

  const existing = (await readTimeEntries(page, req.date!)).find(e => e.timeEntryId === timeEntryId);
  if (!existing) {
    req.res!.status(404);
    return { error: `No time entry ${timeEntryId} on ${toIsoDate(req.date!)}.` };
  }

  // Load the entry into the form as clicking it does; populatetimeentry() sets
  // #txtEntryID, so "Save Changes" updates that entry instead of adding one.
  await page.evaluate((id: number) => {
    (window as unknown as { populatetimeentry: (id: string) => void }).populatetimeentry(String(id));
  }, timeEntryId);

  const newDate = parseIsoDate(update.date)!;
  // Set the date without pressing Enter: Enter posts the page back, which would
  // forget the entry loaded above.
  await page.locator('#txtDate').fill(toSiteDate(newDate));
  await page.locator('#ddlStartTime').selectOption(toSiteTime(update.startTime));
  await page.locator('#ddlEndTime').selectOption(toSiteTime(update.endTime));
  await page.locator('#ddlProject').selectOption(`${update.projectId}`);
  await page.locator('#ddlRole').selectOption(`${update.roleId}`);
  await page.locator('#ddlWorkType').selectOption(`${update.workTypeId}`);
  await page.locator('#txtPublicNotes').fill(update.publicNotes);

  await page.getByRole('link', { name: 'Save Changes' }).click();
  await page.waitForLoadState('networkidle');

  // The site reports problems (e.g. an overlap) by redisplaying the page, so
  // read the message, then check the entry really has the new values.
  const siteMessage = await page.evaluate(() =>
    document.querySelector('#lblErrorMessage')?.textContent?.replace(/\s+/g, ' ').trim() || null);
  const saved = (await readTimeEntries(page, newDate)).find(e => e.timeEntryId === timeEntryId);
  const applied = saved
    && saved.startTime === update.startTime
    && saved.endTime === update.endTime
    && saved.projectId === update.projectId
    && saved.roleId === update.roleId
    && saved.workTypeId === update.workTypeId
    && saved.publicNotes.trim() === update.publicNotes;
  if (!saved || !applied) {
    req.res!.status(409);
    return { error: siteMessage ?? 'The Bin Chicken refuses to alter this time entry. It is perfect as it is.' };
  }

  return saved;
}));
