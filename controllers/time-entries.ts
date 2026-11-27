import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { withSitePage } from '../site.js';
import { NewTimeEntrySchema } from '../models/index.js';
import type { CreatedTimeEntry, NewTimeEntry, TimeEntry } from '../models/index.js';
import { parseIsoDate, toCalendarDayNumber, toSiteDate, toSiteTime, to24HourTime, validateBody } from '../utils.js';

// Globals defined by the time tracking site's own page script; only referenced
// inside page.evaluate() callbacks, which run in the browser.
declare const arrTimeEntries: string[][] | undefined;
declare const arrRoles: string[][] | undefined;
declare const arrWorkType: string[][] | undefined;

export const timeEntriesRouter = Router();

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
  const date = req.date!;

  // Selecting a day in the calendar posts the form back to show the week
  // containing that day. The site's own __doPostBack goes through the MS Ajax
  // PageRequestManager, whose caller inspection throws under Playwright's
  // strict-mode evaluate wrapper (and fails silently from a timer). So fill in
  // the standard WebForms hidden fields and submit the form directly, which is
  // what the plain __doPostBack does, and gives a real navigation to wait on.
  await Promise.all([
    // The POST response arrives before the new document is in place, so wait
    // for the new page's load event, not the response, or later evaluate()
    // calls can run in the old page's context as it is torn down.
    page.waitForEvent('load'),
    page.evaluate(
      (dayNumber: number) => {
        const form = document.forms[0]!;
        const field = (name: string) => {
          let input = form.elements.namedItem(name) as HTMLInputElement | null;
          if (!input) {
            input = document.createElement('input');
            input.type = 'hidden';
            input.name = name;
            form.appendChild(input);
          }
          return input;
        };
        field('__EVENTTARGET').value = 'ctl00$MPContent$calTimeEntry';
        field('__EVENTARGUMENT').value = String(dayNumber);
        form.submit();
      },
      toCalendarDayNumber(date),
    ),
  ]);
  await page.waitForLoadState('networkidle');

  // The page embeds the week's entries, plus role and work type lookups, as
  // global arrays. See the "// N = field" comments in the page's inline script.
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

  const timeEntries: TimeEntry[] = rows
    .map(row => ({
      ...row,
      date: req.query.date as string,
      startTime: to24HourTime(row.startTime),
      endTime: to24HourTime(row.endTime),
    }))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  return timeEntries;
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
