import { afterAll, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { testSql } from './helpers.js';

const sql = testSql();
afterAll(() => sql.end());

async function seedHouse() {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO users (oidc_issuer, oidc_subject) VALUES ('t', gen_random_uuid()::text) RETURNING id`;
  const [h] = await sql<{ id: string }[]>`
    INSERT INTO houses (name, created_by) VALUES ('Haus', ${u!.id}) RETURNING id`;
  return { userId: u!.id, houseId: h!.id };
}

describe('migrations', () => {
  it('are idempotent', async () => {
    expect((await migrate(sql)).applied).toEqual([]);
  });

  it('allow only one active balancing process per house (D-04)', async () => {
    const { userId, houseId } = await seedHouse();
    await sql`INSERT INTO balancing_processes (house_id, name, status, created_by)
              VALUES (${houseId}, 'Winter 1', 'active', ${userId})`;
    await sql`INSERT INTO balancing_processes (house_id, name, status, created_by)
              VALUES (${houseId}, 'Alt', 'completed', ${userId})`;
    await expect(
      sql`INSERT INTO balancing_processes (house_id, name, status, created_by)
          VALUES (${houseId}, 'Winter 2', 'active', ${userId})`,
    ).rejects.toThrow(/balancing_processes_one_active/);
  });

  it('keeps several emitters per room and rejects a setting above the scale (D-01)', async () => {
    const { houseId } = await seedHouse();
    const [room] = await sql<{ id: string }[]>`
      INSERT INTO rooms (house_id, name) VALUES (${houseId}, 'Bad OG') RETURNING id`;
    await sql`INSERT INTO heat_emitters (room_id, type, setting, scale_max) VALUES
              (${room!.id}, 'underfloor_loop', null, null), (${room!.id}, 'radiator', 6, 6)`;
    const [{ n }] = (await sql`SELECT count(*)::int AS n FROM heat_emitters WHERE room_id = ${room!.id}`) as unknown as [
      { n: number },
    ];
    expect(n).toBe(2);
    await expect(
      sql`INSERT INTO heat_emitters (room_id, type, setting, scale_max) VALUES (${room!.id}, 'radiator', 7, 6)`,
    ).rejects.toThrow(/check/i);
  });

  it('requires exactly one start and one end node on a pipe run', async () => {
    const { houseId } = await seedHouse();
    const [c] = await sql<{ id: string }[]>`
      INSERT INTO circuits (house_id, name) VALUES (${houseId}, 'Heizkörper') RETURNING id`;
    await expect(sql`INSERT INTO pipe_runs (circuit_id) VALUES (${c!.id})`).rejects.toThrow(/check/i);
  });
});
