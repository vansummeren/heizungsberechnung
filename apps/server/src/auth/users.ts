import type { Me } from '@hb/shared';
import type { Sql } from '../db/index.js';

export interface IdentityClaims {
  issuer: string;
  subject: string;
  email?: string | null;
  displayName?: string | null;
  pictureUrl?: string | null;
}

/** JIT provisioning: create the user on first login, refresh display data afterwards. */
export async function upsertUser(sql: Sql, c: IdentityClaims): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO users (oidc_issuer, oidc_subject, email, display_name, picture_url)
    VALUES (${c.issuer}, ${c.subject}, ${c.email ?? null}, ${c.displayName ?? null}, ${c.pictureUrl ?? null})
    ON CONFLICT (oidc_issuer, oidc_subject) DO UPDATE SET
      email         = EXCLUDED.email,
      display_name  = EXCLUDED.display_name,
      picture_url   = EXCLUDED.picture_url,
      last_login_at = now()
    RETURNING id`;
  return row!.id;
}

export async function getMe(sql: Sql, userId: string): Promise<Me | null> {
  const [row] = await sql<{ id: string; email: string | null; display_name: string | null; picture_url: string | null }[]>`
    SELECT id, email, display_name, picture_url FROM users WHERE id = ${userId}`;
  if (!row) return null;
  return { id: row.id, email: row.email, displayName: row.display_name, pictureUrl: row.picture_url };
}
