import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { baseCookieOptions, clearAuthCookies, setAuthCookies } from './cookies';

const config = (env: Record<string, string>) => new ConfigService(env);

describe('baseCookieOptions', () => {
  it('is lax and non-secure for local development', () => {
    expect(baseCookieOptions(config({ COOKIE_SECURE: 'false' }))).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      domain: undefined,
      path: '/',
    });
  });

  it('is secure + SameSite=None (cross-site FE/BE) when COOKIE_SECURE=true', () => {
    expect(
      baseCookieOptions(
        config({ COOKIE_SECURE: 'true', COOKIE_DOMAIN: '.petpod.app' }),
      ),
    ).toMatchObject({ secure: true, sameSite: 'none', domain: '.petpod.app' });
  });
});

describe('setAuthCookies / clearAuthCookies', () => {
  const fakeResponse = () => {
    const cookie = jest.fn();
    const clearCookie = jest.fn();
    const res = { cookie, clearCookie } as {
      cookie: typeof cookie;
      clearCookie: typeof clearCookie;
    } & Response;
    return { res, cookie, clearCookie };
  };

  it('scopes the refresh cookie to /auth', () => {
    const { res, cookie } = fakeResponse();
    const accessExpiresAt = new Date('2030-01-01T00:15:00Z');
    const refreshExpiresAt = new Date('2030-01-31T00:00:00Z');
    setAuthCookies(res, config({}), {
      accessToken: 'a',
      refreshToken: 'r',
      accessExpiresAt,
      refreshExpiresAt,
    });

    expect(cookie).toHaveBeenCalledWith(
      'pp_access',
      'a',
      expect.objectContaining({ path: '/', expires: accessExpiresAt }),
    );
    expect(cookie).toHaveBeenCalledWith(
      'pp_refresh',
      'r',
      expect.objectContaining({ path: '/auth', expires: refreshExpiresAt }),
    );
  });

  it('clears both cookies on the same paths they were set on', () => {
    const { res, clearCookie } = fakeResponse();
    clearAuthCookies(res, config({}));
    expect(clearCookie).toHaveBeenCalledWith(
      'pp_access',
      expect.objectContaining({ path: '/' }),
    );
    expect(clearCookie).toHaveBeenCalledWith(
      'pp_refresh',
      expect.objectContaining({ path: '/auth' }),
    );
  });
});
