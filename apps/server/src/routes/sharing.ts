import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type {
  AcceptedInvite,
  CreatedInvite,
  HouseRole,
  InvitePreview,
  InviteSummary,
  Member,
  Sharing,
} from '@hb/shared';
import type postgres from 'postgres';
import type { Config } from '../config.js';
import type { Sql, Tx } from '../db/index.js';
import { randomToken, sha256 } from '../auth/crypto.js';
import { HttpError, notFound, parse } from '../http.js';
import { atLeast, requireHouse, requireProcess } from '../domain/access.js';

const uuid = z.string().uuid();

const inviteBody = z.object({
  role: z.enum(['editor', 'viewer']),
  processId: uuid.nullish(),
  maxUses: z.number().int().min(1).max(20).default(1),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

const houseRoleBody = z.object({ role: z.enum(['owner', 'editor', 'viewer']) });
const processRoleBody = z.object({ role: z.enum(['editor', 'viewer']) });

const RANK: Record<HouseRole, number> = { viewer: 1, editor: 2, owner: 3 };

function id(value: string): string {
  if (!uuid.safeParse(value).success) throw notFound();
  return value;
}

interface InviteRow {
  id: string;
  houseId: string;
  processId: string | null;
  processName: string | null;
  houseName: string;
  role: HouseRole;
  uses: number;
  maxUses: number;
  expiresAt: Date;
  createdByName: string | null;
}

const summary = (r: InviteRow): InviteSummary => ({
  id: r.id,
  role: r.role,
  processId: r.processId,
  processName: r.processName,
  uses: r.uses,
  maxUses: r.maxUses,
  expiresAt: r.expiresAt.toISOString(),
  createdByName: r.createdByName,
});

/** Invites with their house resolved (a process invite belongs to the process's house). */
function inviteQuery(sql: Tx, where: postgres.PendingQuery<postgres.Row[]>, lock = false) {
  return sql<InviteRow[]>`
    SELECT i.id, coalesce(i.house_id, p.house_id) AS house_id, i.process_id, p.name AS process_name,
           h.name AS house_name, i.role, i.uses, i.max_uses, i.expires_at, u.display_name AS created_by_name
    FROM invites i
    LEFT JOIN balancing_processes p ON p.id = i.process_id
    JOIN houses h ON h.id = coalesce(i.house_id, p.house_id) AND h.archived_at IS NULL
    LEFT JOIN users u ON u.id = i.created_by
    WHERE ${where}
    ${lock ? sql`FOR UPDATE OF i` : sql``}`;
}

/** The access someone already has that an invite would grant: house role, or that process's share. */
async function currentRole(sql: Tx, userId: string, houseId: string, processId: string | null): Promise<HouseRole | null> {
  const rows = await sql<{ role: HouseRole }[]>`
    SELECT role FROM house_memberships WHERE house_id = ${houseId} AND user_id = ${userId}
    UNION ALL
    SELECT role::text::house_role FROM process_shares WHERE process_id = ${processId} AND user_id = ${userId}`;
  if (rows.length === 0) return null;
  return rows.map((r) => r.role).reduce((a, b) => (RANK[a] >= RANK[b] ? a : b));
}

function inviteStatus(r: InviteRow, now: Date): InvitePreview['status'] {
  if (r.expiresAt <= now) return 'expired';
  if (r.uses >= r.maxUses) return 'used_up';
  return 'valid';
}

/** D-33: house members, process shares and invite links. */
export async function sharingRoutes(app: FastifyInstance, { sql, cfg }: { sql: Sql; cfg: Config }): Promise<void> {
  const user = (req: FastifyRequest) => req.userId!;

  /** Owners always see their own house; an owner may only step down while another owner remains. */
  async function assertOtherOwner(houseId: string, userId: string) {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM house_memberships WHERE house_id = ${houseId} AND role = 'owner' AND user_id <> ${userId}`;
    if (!row || row.n === 0) throw new HttpError(409, 'last_owner');
  }

  async function sharing(houseId: string, me: string, role: HouseRole): Promise<Sharing> {
    const members = await sql<Omit<Member, 'isMe'>[]>`
      SELECT m.user_id, u.display_name, u.email, m.role, NULL::uuid AS process_id, NULL::text AS process_name
      FROM house_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.house_id = ${houseId}
      UNION ALL
      SELECT s.user_id, u.display_name, u.email, s.role::text::house_role, p.id, p.name
      FROM process_shares s JOIN balancing_processes p ON p.id = s.process_id JOIN users u ON u.id = s.user_id
      WHERE p.house_id = ${houseId}
      ORDER BY process_name NULLS FIRST, role, display_name`;
    const invites = atLeast(role, 'owner')
      ? await inviteQuery(sql, sql`coalesce(i.house_id, p.house_id) = ${houseId} AND i.uses < i.max_uses AND i.expires_at > now()
          ORDER BY i.created_at DESC`)
      : [];
    return {
      // Email addresses only for owners (who manage access) and for the person themselves.
      members: members.map((m) => ({
        ...m,
        email: atLeast(role, 'owner') || m.userId === me ? m.email : null,
        isMe: m.userId === me,
      })),
      invites: invites.map(summary),
    };
  }

  // ------------------------------------------------------------ members

  app.get('/houses/:id/sharing', async (req: FastifyRequest<{ Params: { id: string } }>): Promise<Sharing> => {
    const houseId = id(req.params.id);
    // Everyone with access sees who else has it (viewers read everything); only owners manage it.
    const role = await requireHouse(sql, user(req), houseId, 'viewer');
    return sharing(houseId, user(req), role);
  });

  app.patch('/houses/:id/members/:userId', async (req: FastifyRequest<{ Params: { id: string; userId: string } }>) => {
    const houseId = id(req.params.id);
    const target = id(req.params.userId);
    await requireHouse(sql, user(req), houseId, 'owner');
    const { role } = parse(houseRoleBody, req.body);
    const [cur] = await sql<{ role: HouseRole }[]>`
      SELECT role FROM house_memberships WHERE house_id = ${houseId} AND user_id = ${target}`;
    if (!cur) throw notFound();
    if (cur.role === 'owner' && role !== 'owner') await assertOtherOwner(houseId, target);
    await sql`UPDATE house_memberships SET role = ${role} WHERE house_id = ${houseId} AND user_id = ${target}`;
    return sharing(houseId, user(req), 'owner');
  });

  /** Owners remove anyone; everyone may leave. */
  app.delete('/houses/:id/members/:userId', async (req: FastifyRequest<{ Params: { id: string; userId: string } }>, reply) => {
    const houseId = id(req.params.id);
    const target = id(req.params.userId);
    const self = target === user(req);
    await requireHouse(sql, user(req), houseId, self ? 'viewer' : 'owner');
    const [cur] = await sql<{ role: HouseRole }[]>`
      SELECT role FROM house_memberships WHERE house_id = ${houseId} AND user_id = ${target}`;
    if (!cur) throw notFound();
    if (cur.role === 'owner') await assertOtherOwner(houseId, target);
    await sql`DELETE FROM house_memberships WHERE house_id = ${houseId} AND user_id = ${target}`;
    return reply.code(204).send();
  });

  app.patch('/processes/:pid/shares/:userId', async (req: FastifyRequest<{ Params: { pid: string; userId: string } }>) => {
    const pid = id(req.params.pid);
    const target = id(req.params.userId);
    const { houseId } = await requireProcess(sql, user(req), pid, 'owner');
    const { role } = parse(processRoleBody, req.body);
    const res = await sql`UPDATE process_shares SET role = ${role} WHERE process_id = ${pid} AND user_id = ${target}`;
    if (res.count === 0) throw notFound();
    return sharing(houseId, user(req), 'owner');
  });

  app.delete('/processes/:pid/shares/:userId', async (req: FastifyRequest<{ Params: { pid: string; userId: string } }>, reply) => {
    const pid = id(req.params.pid);
    const target = id(req.params.userId);
    await requireProcess(sql, user(req), pid, target === user(req) ? 'viewer' : 'owner');
    const res = await sql`DELETE FROM process_shares WHERE process_id = ${pid} AND user_id = ${target}`;
    if (res.count === 0) throw notFound();
    return reply.code(204).send();
  });

  // ------------------------------------------------------------ invites

  app.post('/houses/:id/invites', async (req: FastifyRequest<{ Params: { id: string } }>, reply): Promise<CreatedInvite> => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = parse(inviteBody, req.body);
    if (b.processId) {
      const [p] = await sql`SELECT 1 FROM balancing_processes WHERE id = ${b.processId} AND house_id = ${houseId}`;
      if (!p) throw new HttpError(400, 'invalid_reference', { field: 'processId' });
    }
    const token = randomToken();
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO invites (token_hash, house_id, process_id, role, max_uses, expires_at, created_by)
      VALUES (${sha256(token)}, ${b.processId ? null : houseId}, ${b.processId ?? null}, ${b.role}, ${b.maxUses},
              now() + make_interval(days => ${b.expiresInDays}), ${user(req)})
      RETURNING id`;
    const [invite] = await inviteQuery(sql, sql`i.id = ${row!.id}`);
    reply.code(201);
    return { invite: summary(invite!), url: `${cfg.PUBLIC_URL}/einladung/${token}` };
  });

  app.delete('/invites/:id', async (req: FastifyRequest<{ Params: { id: string } }>, reply) => {
    const inviteId = id(req.params.id);
    const [invite] = await inviteQuery(sql, sql`i.id = ${inviteId}`);
    if (!invite) throw notFound();
    await requireHouse(sql, user(req), invite.houseId, 'owner');
    await sql`DELETE FROM invites WHERE id = ${inviteId}`;
    return reply.code(204).send();
  });

  app.get('/invites/:token', async (req: FastifyRequest<{ Params: { token: string } }>): Promise<InvitePreview> => {
    const [invite] = await inviteQuery(sql, sql`i.token_hash = ${sha256(req.params.token)}`);
    if (!invite) throw notFound();
    const have = await currentRole(sql, user(req), invite.houseId, invite.processId);
    return {
      houseName: invite.houseName,
      processName: invite.processName,
      role: invite.role,
      invitedByName: invite.createdByName,
      expiresAt: invite.expiresAt.toISOString(),
      status: inviteStatus(invite, new Date()),
      alreadyMember: have != null && RANK[have] >= RANK[invite.role],
    };
  });

  /**
   * Accepting grants the invite's role, never less than what the person has: an
   * existing stronger role stays and the invite is not used up by it.
   */
  app.post('/invites/:token/accept', async (req: FastifyRequest<{ Params: { token: string } }>): Promise<AcceptedInvite> => {
    const me = user(req);
    return sql.begin(async (tx) => {
      const [invite] = await inviteQuery(tx, tx`i.token_hash = ${sha256(req.params.token)}`, true);
      if (!invite) throw notFound();
      const result = { houseId: invite.houseId, processId: invite.processId };
      const have = await currentRole(tx, me, invite.houseId, invite.processId);
      if (have != null && RANK[have] >= RANK[invite.role]) return result;
      const status = inviteStatus(invite, new Date());
      if (status !== 'valid') throw new HttpError(410, status === 'expired' ? 'invite_expired' : 'invite_used_up');
      if (invite.processId) {
        await tx`
          INSERT INTO process_shares (process_id, user_id, role, invited_by)
          SELECT ${invite.processId}, ${me}, ${invite.role}::text::process_role, created_by FROM invites WHERE id = ${invite.id}
          ON CONFLICT (process_id, user_id) DO UPDATE SET role = EXCLUDED.role`;
      } else {
        await tx`
          INSERT INTO house_memberships (house_id, user_id, role, invited_by)
          SELECT ${invite.houseId}, ${me}, ${invite.role}, created_by FROM invites WHERE id = ${invite.id}
          ON CONFLICT (house_id, user_id) DO UPDATE SET role = EXCLUDED.role`;
      }
      await tx`UPDATE invites SET uses = uses + 1 WHERE id = ${invite.id}`;
      return result;
    });
  });
}
