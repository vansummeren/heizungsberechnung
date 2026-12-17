import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as oidc from 'openid-client';
import type { LoginError } from '@hb/shared';
import type { Config } from '../config.js';
import type { Sql } from '../db/index.js';
import { SESSION_COOKIE, type SessionStore } from './sessions.js';
import { upsertUser } from './users.js';

const LOGIN_COOKIE = 'hb_login';
const LOGIN_COOKIE_PATH = '/auth';

interface LoginState {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
}

/** Failed logins land on the login screen, which explains the error. */
function loginErrorUrl(code: LoginError): string {
  return `/?loginError=${code}`;
}

/** Only same-site relative paths, so the login cannot be turned into an open redirect. */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/';
  }
  return value;
}

/**
 * Discovery is lazy and retried: the app (and /readyz) must come up even while the
 * IdP is unreachable; only the login itself fails then.
 */
function oidcClient(cfg: Config) {
  let pending: Promise<oidc.Configuration> | null = null;
  return (): Promise<oidc.Configuration> => {
    pending ??= oidc
      .discovery(new URL(cfg.OIDC_ISSUER!), cfg.OIDC_CLIENT_ID!, cfg.OIDC_CLIENT_SECRET!, undefined, {
        execute: cfg.OIDC_ALLOW_INSECURE ? [oidc.allowInsecureRequests] : [],
      })
      .catch((err: unknown) => {
        pending = null;
        throw err;
      });
    return pending;
  };
}

export async function authRoutes(
  app: FastifyInstance,
  opts: { cfg: Config; sql: Sql; sessions: SessionStore },
): Promise<void> {
  const { cfg, sql, sessions } = opts;
  const secure = cfg.PUBLIC_URL.startsWith('https://');
  const redirectUri = `${cfg.PUBLIC_URL}/auth/callback`;
  const getClient = oidcClient(cfg);

  const startSession = async (reply: FastifyReply, userId: string, idToken: string | null) => {
    const token = await sessions.create(userId, idToken);
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      secure,
      sameSite: 'lax',
      maxAge: sessions.ttlSeconds,
    });
  };

  app.get('/auth/login', async (req: FastifyRequest<{ Querystring: { returnTo?: string } }>, reply) => {
    const returnTo = safeReturnTo(req.query.returnTo);

    if (cfg.DEV_LOGIN_EMAIL) {
      const userId = await upsertUser(sql, {
        issuer: 'dev',
        subject: cfg.DEV_LOGIN_EMAIL,
        email: cfg.DEV_LOGIN_EMAIL,
        displayName: cfg.DEV_LOGIN_EMAIL.split('@')[0] ?? 'dev',
      });
      await startSession(reply, userId, null);
      return reply.redirect(returnTo);
    }

    let client: oidc.Configuration;
    try {
      client = await getClient();
    } catch (err) {
      req.log.error({ err }, 'OIDC discovery failed');
      return reply.redirect(loginErrorUrl('idp_unavailable'));
    }
    const verifier = oidc.randomPKCECodeVerifier();
    const state: LoginState = {
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      verifier,
      returnTo,
    };
    const url = oidc.buildAuthorizationUrl(client, {
      redirect_uri: redirectUri,
      scope: cfg.OIDC_SCOPES,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      state: state.state,
      nonce: state.nonce,
    });
    reply.setCookie(LOGIN_COOKIE, JSON.stringify(state), {
      path: LOGIN_COOKIE_PATH,
      httpOnly: true,
      secure,
      sameSite: 'lax',
      signed: true,
      maxAge: 600,
    });
    return reply.redirect(url.href);
  });

  app.get('/auth/callback', async (req: FastifyRequest<{ Querystring: { error?: string } }>, reply) => {
    const raw = req.cookies[LOGIN_COOKIE];
    const unsigned = raw ? req.unsignCookie(raw) : null;
    reply.clearCookie(LOGIN_COOKIE, { path: LOGIN_COOKIE_PATH });
    // e.g. access_denied when the IdP does not let this user into the application
    if (req.query.error === 'access_denied') return reply.redirect(loginErrorUrl('access_denied'));
    if (!unsigned?.valid || !unsigned.value) return reply.redirect(loginErrorUrl('login_expired'));
    const state = JSON.parse(unsigned.value) as LoginState;

    let client: oidc.Configuration;
    try {
      client = await getClient();
    } catch (err) {
      req.log.error({ err }, 'OIDC discovery failed');
      return reply.redirect(loginErrorUrl('idp_unavailable'));
    }
    // Behind the tunnel/proxy the request URL must be rebuilt from PUBLIC_URL.
    const currentUrl = new URL(req.url, cfg.PUBLIC_URL);
    let tokens: Awaited<ReturnType<typeof oidc.authorizationCodeGrant>>;
    try {
      tokens = await oidc.authorizationCodeGrant(client, currentUrl, {
        pkceCodeVerifier: state.verifier,
        expectedState: state.state,
        expectedNonce: state.nonce,
        idTokenExpected: true,
      });
    } catch (err) {
      req.log.warn({ err }, 'OIDC callback rejected');
      return reply.redirect(loginErrorUrl('login_failed'));
    }

    const claims = tokens.claims()!;
    const str = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);
    const userId = await upsertUser(sql, {
      issuer: claims.iss,
      subject: claims.sub,
      email: str(claims.email),
      displayName: str(claims.name) ?? str(claims.preferred_username),
      pictureUrl: str(claims.picture),
    });
    await startSession(reply, userId, tokens.id_token ?? null);
    return reply.redirect(state.returnTo);
  });

  // POST + JSON answer instead of a redirect: a browser form POST that redirects to the
  // IdP would be blocked by CSP form-action.
  app.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    let idToken: string | null = null;
    if (token) {
      idToken = (await sessions.lookup(token))?.idToken ?? null;
      await sessions.destroy(token);
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });

    let redirectTo = '/';
    if (!cfg.DEV_LOGIN_EMAIL && idToken) {
      try {
        const client = await getClient();
        if (client.serverMetadata().end_session_endpoint) {
          redirectTo = oidc.buildEndSessionUrl(client, {
            id_token_hint: idToken,
            post_logout_redirect_uri: `${cfg.PUBLIC_URL}/`,
          }).href;
        }
      } catch (err) {
        req.log.warn({ err }, 'IdP unreachable during logout; local session ended only');
      }
    }
    return { redirectTo };
  });
}
