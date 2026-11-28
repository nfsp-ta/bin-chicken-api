import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { Scalar } from '@scalar/express-api-reference';
import swaggerDocument from './swagger-output.json' with { type: 'json' };
import { projectsRouter } from './controllers/projects.js';
import { timeEntriesRouter } from './controllers/time-entries.js';

const port = Number(process.env.PORT) || 3000;

// The committed spec points at localhost:3000. Behind a reverse proxy, set PUBLIC_HOST
// (e.g. bin-chicken.example.com) so the Scalar "Try it" requests go to the public https URL.
const publicHost = process.env.PUBLIC_HOST;
const spec = publicHost ? { ...swaggerDocument, host: publicHost, schemes: ['https'] } : swaggerDocument;

const app = express();

app.use(express.json());

app.use(
  '/scalar',
  Scalar({
    spec: {
      content: spec,
    },
  })
);

app.use(projectsRouter);
app.use(timeEntriesRouter);

app.use((err: Error & { type?: string }, req: Request, res: Response, next: NextFunction) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).send({ error: 'Request body must be valid JSON.' });
  }
  next(err);
});

app.listen(port, () => {
  console.log(`listening on port ${port}...`);
});
