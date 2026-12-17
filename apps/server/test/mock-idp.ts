import { createHash, randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

export interface MockIdp {
  issuer: string;
  /** Issues an authorization code for the given authorize URL (as if the user logged in). */
  authorize(url: URL, claims?: Record<string, unknown>): string;
  close(): Promise<void>;
}

interface Grant {
  challenge: string;
  nonce: string;
  redirectUri: string;
  claims: Record<string, unknown>;
}

/** Minimal OIDC provider: discovery, JWKS, token endpoint with PKCE (S256). */
export async function startMockIdp(clientId: string, clientSecret: string): Promise<MockIdp> {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const grants = new Map<string, Grant>();
  const app: FastifyInstance = Fastify();
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  let issuer = '';
  app.get('/.well-known/openid-configuration', async () => ({
    issuer,
    authorization_endpoint: `${issuer}authorize`,
    token_endpoint: `${issuer}token`,
    jwks_uri: `${issuer}jwks`,
    end_session_endpoint: `${issuer}logout`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
  }));
  app.get('/jwks', async () => ({ keys: [jwk] }));
  app.post('/token', async (req, reply) => {
    const body = req.body as Record<string, string>;
    const auth = req.headers.authorization;
    let id = body.client_id;
    let secret = body.client_secret;
    if (auth?.startsWith('Basic ')) {
      [id, secret] = Buffer.from(auth.slice(6), 'base64').toString().split(':').map(decodeURIComponent);
    }
    if (id !== clientId || secret !== clientSecret) {
      return reply.code(401).send({ error: 'invalid_client' });
    }
    const grant = grants.get(body.code ?? '');
    grants.delete(body.code ?? '');
    const challenge = createHash('sha256').update(body.code_verifier ?? '').digest('base64url');
    if (!grant || grant.challenge !== challenge || grant.redirectUri !== body.redirect_uri) {
      return reply.code(400).send({ error: 'invalid_grant' });
    }
    const idToken = await new SignJWT({ nonce: grant.nonce, ...grant.claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    return { access_token: randomUUID(), token_type: 'Bearer', expires_in: 300, id_token: idToken };
  });

  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('no address');
  issuer = `http://127.0.0.1:${addr.port}/`;

  return {
    issuer,
    authorize(url, claims = {}) {
      const code = randomUUID();
      grants.set(code, {
        challenge: url.searchParams.get('code_challenge')!,
        nonce: url.searchParams.get('nonce')!,
        redirectUri: url.searchParams.get('redirect_uri')!,
        claims: { sub: 'user-1', email: 'anna@example.ch', name: 'Anna Muster', ...claims },
      });
      return code;
    },
    close: () => app.close(),
  };
}
