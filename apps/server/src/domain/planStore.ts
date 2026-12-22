import { randomBytes } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** D-38: plan images up to 15 MB and 8192 px a side (the web app sends at most 4096). */
export const PLAN_MAX_BYTES = 15 * 1024 * 1024;
export const PLAN_MAX_SIDE = 8192;
export const PLAN_MIN_SIDE = 16;

export const planSizeOk = (i: { width: number; height: number }) =>
  Math.min(i.width, i.height) >= PLAN_MIN_SIDE && Math.max(i.width, i.height) <= PLAN_MAX_SIDE;

/** Plan images as files; the key in the database is the file name. */
export function planStore(dir: string) {
  const file = (key: string) => path.join(dir, key);
  return {
    file,
    /** Random name: nothing about the house or the file name ends up on disk. */
    async save(body: Buffer): Promise<string> {
      const key = randomBytes(16).toString('hex');
      await writeFile(`${file(key)}.part`, body, { mode: 0o600 });
      await rename(`${file(key)}.part`, file(key));
      return key;
    },
    remove: (key: string | null | undefined) => (key ? rm(file(key), { force: true }) : Promise.resolve()),
  };
}
