import type { Response } from 'supertest';

/** Raw Set-Cookie headers of a response, always as an array. */
export function setCookies(res: Response): string[] {
  const raw = res.headers['set-cookie'] as unknown;
  if (!raw) return [];
  return Array.isArray(raw) ? (raw as string[]) : [raw as string];
}

/** The full Set-Cookie header for one cookie, or undefined. */
export function setCookieFor(res: Response, name: string): string | undefined {
  return setCookies(res).find((c) => c.startsWith(`${name}=`));
}

/** Just the value of one cookie from Set-Cookie, or undefined. */
export function cookieValue(res: Response, name: string): string | undefined {
  const header = setCookieFor(res, name);
  return header
    ? decodeURIComponent(header.split(';')[0].split('=')[1])
    : undefined;
}
