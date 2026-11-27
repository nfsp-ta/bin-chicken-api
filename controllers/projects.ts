import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { Page } from 'playwright';
import { withSitePage } from '../site.js';
import type { Project, Role, WorkType } from '../models/index.js';

export const projectsRouter = Router();

projectsRouter.param('projectId', (req: Request, res: Response, next: NextFunction, val: string) => {
  req.projectId = parseInt(val, 10) || undefined;
  next();
});

// Reads the options of a <select> on the page as { [idField]: number, description }.
const readOptions = async <T>(page: Page, selector: string, idField: string): Promise<T[]> => {
  const options = await page.locator(`${selector} > option`).evaluateAll(elements =>
    elements.map(el => ({
      id: Number.parseInt((el as HTMLOptionElement).value) || 0,
      description: el.textContent,
    })));
  return options
    .filter(x => x.id)
    .map(({ id, description }) => ({ [idField]: id, description }) as T);
};

projectsRouter.get('/projects', withSitePage(async (req, page) => {
  // #swagger.responses[200] = { description: 'OK', schema: [{ $ref: '#/definitions/Project' }] }
  return readOptions<Project>(page, '#ddlProject', 'projectId');
}));

projectsRouter.get('/projects/:projectId/roles', withSitePage(async (req, page) => {
  // #swagger.responses[200] = { description: 'OK', schema: [{ $ref: '#/definitions/Role' }] }
  await page.locator('#ddlProject').selectOption(`${req.projectId}`);
  return readOptions<Role>(page, '#ddlRole', 'roleId');
}));

projectsRouter.get('/projects/:projectId/work-types', withSitePage(async (req, page) => {
  // #swagger.responses[200] = { description: 'OK', schema: [{ $ref: '#/definitions/WorkType' }] }
  await page.locator('#ddlProject').selectOption(`${req.projectId}`);
  return readOptions<WorkType>(page, '#ddlWorkType', 'workTypeId');
}));
