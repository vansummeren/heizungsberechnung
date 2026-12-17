import type { Sql } from '../db/index.js';
import { randomToken, sha256, type Sealer } from './crypto.js';

export const SESSION_COOKIE = 'hb_session';

export interface SessionUser {
  userId: string;
  idToken: string | null;
}

// Sliding expiry is only extended when the stored timestamp is this old, so a busy
// page does not write on every request.
const TOUCH_AFTER_MS = 5 * 60 * 1000;

export class SessionStore {
  constructor(
    private readonly sql: Sql,
    private readonly sealer: Sealer,
    private readonly ttlDays: number,
  ) {}

  get ttlSeconds(): number {
    return this.ttlDays * 24 * 3600;
  }

  async create(userId: string, idToken: string | null): Promise<string> {
    const token = randomToken();
    await this.sql`
      INSERT INTO sessions (token_hash, user_id, id_token_enc, expires_at)
      VALUES (${sha256(token)}, ${userId}, ${idToken ? this.sealer.seal(idToken) : null},
              now() + make_interval(days => ${this.ttlDays}))`;
    return token;
  }

  async lookup(token: string): Promise<SessionUser | null> {
    const hash = sha256(token);
    const [row] = await this.sql<{ user_id: string; id_token_enc: string | null; last_seen_at: Date }[]>`
      SELECT user_id, id_token_enc, last_seen_at FROM sessions
      WHERE token_hash = ${hash} AND expires_at > now()`;
    if (!row) return null;
    if (Date.now() - row.last_seen_at.getTime() > TOUCH_AFTER_MS) {
      await this.sql`
        UPDATE sessions SET last_seen_at = now(), expires_at = now() + make_interval(days => ${this.ttlDays})
        WHERE token_hash = ${hash}`;
    }
    return { userId: row.user_id, idToken: row.id_token_enc ? this.sealer.open(row.id_token_enc) : null };
  }

  async destroy(token: string): Promise<void> {
    await this.sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
  }

  async purgeExpired(): Promise<number> {
    const res = await this.sql`DELETE FROM sessions WHERE expires_at <= now()`;
    return res.count;
  }
}
