import 'express';

declare module 'express-serve-static-core' {
  interface Request {
    projectId?: number;
    date?: { year: number; month: number; day: number };
  }
}
