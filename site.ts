import type { Request, Response } from 'express';
import { chromium, type Page } from 'playwright';

const BIN_CHICKEN_URL = process.env.BIN_CHICKEN_URL!;

interface Credentials {
  username: string;
  password: string;
}

// Responds 401 with a WWW-Authenticate header so the browser prompts for credentials again.
export const requestAuthentication = (res: Response, message: string) => {
  res.setHeader('WWW-Authenticate', 'Basic realm="Secure Area"');
  return res.status(401).send(message);
};

// Reads "Authorization: Basic <base64>" into { username, password }, or undefined.
// Only the first ":" separates the two, so passwords may contain colons.
const parseBasicAuth = (authHeader: string | undefined): Credentials | undefined => {
  const match = /^Basic\s+(.+)$/i.exec(authHeader ?? '');
  if (!match) return undefined;
  const decoded = Buffer.from(match[1]!, 'base64').toString('utf-8');
  const separator = decoded.indexOf(':');
  if (separator < 0) return undefined;
  return { username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
};

// Wraps a route handler with the shared boilerplate: Basic auth from the request,
// a headless browser signed in to the time tracking site, and cleanup.
//
// The handler gets (req, page) with the site's home page already loaded, and
// returns the value to send as the response body. Credentials live only in this
// request's closure, so concurrent requests can't see each other's.
export const withSitePage =
  <T>(handler: (req: Request, page: Page) => Promise<T>) =>
  async (req: Request, res: Response) => {
    const credentials = parseBasicAuth(req.headers.authorization);
    if (!credentials) {
      return requestAuthentication(res, 'Authentication required.');
    }

    let browser;
    try {
      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({ httpCredentials: credentials });
      const page = await context.newPage();
      const response = await page.goto(BIN_CHICKEN_URL, { waitUntil: 'networkidle' });
      if (response?.status() === 401) {
        return requestAuthentication(res, 'Invalid credentials.');
      }

      res.send(await handler(req, page));
    } catch (error) {
      console.log(error);
      res.status(500).send({ error: 'Failed to read from the time tracking site.' });
    } finally {
      await browser?.close();
    }
  };
