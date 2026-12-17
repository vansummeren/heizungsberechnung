import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { safeReturnTo } from '../src/auth/routes.js';
import { cookieFrom, testConfig, testSql } from './helpers.js';
import { startMockIdp, type MockIdp } from './mock-idp.js';

const sql = testSql();
let idp: MockIdp;
let app: FastifyInstance;

beforeAll(async () => {
  idp = await startMockIdp('client', 'secret');
  app = await buildApp({ cfg: testConfig({ OIDC_ISSUER: idp.issuer, OIDC_ALLOW_INSECURE: 'true' }), sql });
});
afterAll(async () => {
  await app.close();
  await idp.close();
  await sql.end();
});

/** Runs login → IdP → callback and returns the session cookie. */
async function login(claims: Record<string, unknown> = {}, returnTo = '/haus/1') {
  const start = await app.inject(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
  expect(start.statusCode).toBe(302);
  const authorizeUrl = new URL(start.headers.location as string);
  const loginCookie = cookieFrom(start.headers['set-cookie'], 'hb_login')!;
  const code = idp.authorize(authorizeUrl, claims);
  const state = authorizeUrl.searchParams.get('state')!;
  const cb = await app.inject({
    url: `/auth/callback?code=${code}&state=${state}`,
    headers: { cookie: loginCookie },
  });
  return { start, authorizeUrl, cb, session: cookieFrom(cb.headers['set-cookie'], 'hb_session') };
}

describe('OIDC login', () => {
  it('rejects API calls without a session', async () => {
    const res = await app.inject('/api/v1/me');
    expect(res.statusCode).toBe(401);
  });

  it('sends the user to the IdP with PKCE, state and nonce', async () => {
    const { authorizeUrl } = await login();
    expect(authorizeUrl.origin + '/').toBe(idp.issuer);
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe('http://app.test/auth/callback');
    expect(authorizeUrl.searchParams.get('scope')).toBe('openid profile email');
    expect(authorizeUrl.searchParams.get('state')).toBeTruthy();
    expect(authorizeUrl.searchParams.get('nonce')).toBeTruthy();
  });

  it('creates the user on first login and updates it on the next (JIT)', async () => {
    const first = await login({ sub: 'jit-1', name: 'Anna', picture: 'https://img.example/a.png' });
    expect(first.cb.statusCode).toBe(302);
    expect(first.cb.headers.location).toBe('/haus/1');
    expect(first.session).toBeTruthy();

    const me = await app.inject({ url: '/api/v1/me', headers: { cookie: first.session! } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email: 'anna@example.ch', displayName: 'Anna', pictureUrl: 'https://img.example/a.png' });

    const second = await login({ sub: 'jit-1', name: 'Anna Muster' });
    const me2 = await app.inject({ url: '/api/v1/me', headers: { cookie: second.session! } });
    expect(me2.json().id).toBe(me.json().id);
    expect(me2.json().displayName).toBe('Anna Muster');

    const rows = await sql`SELECT 1 FROM users WHERE oidc_subject = 'jit-1'`;
    expect(rows.length).toBe(1);
  });

  it('stores only a hash of the session token', async () => {
    const { session } = await login({ sub: 'hash-1' });
    const token = session!.split('=')[1]!;
    const rows = await sql`SELECT 1 FROM sessions WHERE token_hash = ${token}`;
    expect(rows.length).toBe(0);
  });

  it('rejects a callback with a wrong state', async () => {
    const start = await app.inject('/auth/login');
    const authorizeUrl = new URL(start.headers.location as string);
    const code = idp.authorize(authorizeUrl);
    const res = await app.inject({
      url: `/auth/callback?code=${code}&state=forged`,
      headers: { cookie: cookieFrom(start.headers['set-cookie'], 'hb_login')! },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/?loginError=login_failed');
    expect(cookieFrom(res.headers['set-cookie'], 'hb_session')).toBeNull();
  });

  it('rejects a callback without the login cookie', async () => {
    const res = await app.inject('/auth/callback?code=x&state=y');
    expect(res.headers.location).toBe('/?loginError=login_expired');
  });

  it('explains an access_denied answer from the IdP', async () => {
    const res = await app.inject('/auth/callback?error=access_denied&state=y');
    expect(res.headers.location).toBe('/?loginError=access_denied');
  });

  it('sends the user back with a message when the IdP is unreachable', async () => {
    const down = await buildApp({ cfg: testConfig({ OIDC_ISSUER: 'http://127.0.0.1:1/', OIDC_ALLOW_INSECURE: 'true' }), sql });
    const res = await down.inject('/auth/login');
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/?loginError=idp_unavailable');
    await down.close();
  });

  it('logs out locally and returns the IdP end-session URL', async () => {
    const { session } = await login({ sub: 'logout-1' });
    const res = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: session! } });
    expect(res.statusCode).toBe(200);
    expect(res.json().redirectTo).toMatch(new RegExp(`^${idp.issuer}logout\\?`));
    const me = await app.inject({ url: '/api/v1/me', headers: { cookie: session! } });
    expect(me.statusCode).toBe(401);
  });

  it('refuses state-changing requests from another origin', async () => {
    const { session } = await login({ sub: 'csrf-1' });
    const res = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie: session!, origin: 'https://evil.example' },
    });
    expect(res.statusCode).toBe(403);
    const me = await app.inject({ url: '/api/v1/me', headers: { cookie: session! } });
    expect(me.statusCode).toBe(200);
  });
});

describe('returnTo', () => {
  it.each([
    ['/raum/2', '/raum/2'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['https://evil.example', '/'],
    [undefined, '/'],
  ])('%s -> %s', (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });
});

describe('config guards', () => {
  const base = { DATABASE_URL: 'postgres://x', PUBLIC_URL: 'https://a.example', SESSION_SECRET: 'x'.repeat(40) };

  it('refuses the development login outside NODE_ENV=development', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', DEV_LOGIN_EMAIL: 'a@b.ch' })).toThrow(/DEV_LOGIN_EMAIL/);
  });

  it('requires OIDC settings in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/OIDC_ISSUER/);
  });

  it('refuses insecure OIDC in production', () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        OIDC_ISSUER: 'http://idp',
        OIDC_CLIENT_ID: 'a',
        OIDC_CLIENT_SECRET: 'b',
        OIDC_ALLOW_INSECURE: 'true',
      }),
    ).toThrow(/OIDC_ALLOW_INSECURE/);
  });
});
