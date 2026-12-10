import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';

export interface IsoDate {
  year: number;
  month: number;
  day: number;
}

// Parses a YYYY-MM-DD string into { year, month, day }, or returns undefined
// if it isn't a real calendar date (e.g. 2026-02-30).
export const parseIsoDate = (value: unknown): IsoDate | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value == null ? '' : String(value));
  if (!match) return undefined;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return { year, month, day };
};

// The site's calendar control identifies a day by the number of days since 2000-01-01.
export const toCalendarDayNumber = ({ year, month, day }: IsoDate): number =>
  (Date.UTC(year, month - 1, day) - Date.UTC(2000, 0, 1)) / 86_400_000;

// { year: 2026, month: 10, day: 7 } -> "10/07/2026", the date format the site uses.
export const toSiteDate = ({ year, month, day }: IsoDate): string =>
  `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}/${year}`;

// { year: 2026, month: 10, day: 7 } -> "2026-10-07"
export const toIsoDate = ({ year, month, day }: IsoDate): string =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

// "8:45 AM" -> "08:45"
export const to24HourTime = (value: string): string => {
  const match = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(value?.trim() ?? '');
  if (!match) return value;
  let hours = Number.parseInt(match[1]!, 10) % 12;
  if (match[3]!.toUpperCase() === 'PM') hours += 12;
  return `${String(hours).padStart(2, '0')}:${match[2]}`;
};

// "13:05" -> "1:05 PM", the format of the site's time drop-downs.
export const toSiteTime = (value: string): string => {
  const [hours, minutes] = value.split(':').map(Number) as [number, number];
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
};

// Express middleware that validates req.body against a zod schema before any
// browser is launched. On success req.body becomes the parsed value; on failure
// the response is a 400 naming the first problem.
export const validateBody =
  (schema: z.ZodType) => (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const issue = result.error.issues[0]!;
      const field = issue.path.join('.');
      return res.status(400).send({ error: field ? `"${field}": ${issue.message}` : issue.message });
    }
    req.body = result.data;
    next();
  };
