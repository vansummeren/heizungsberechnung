import { describe, expect, it } from 'vitest';
import { TRANSFER_FORMAT, TRANSFER_VERSION } from '@hb/shared';
import { readTransfer } from './transfer';

const file = (x: unknown) => new Blob([typeof x === 'string' ? x : JSON.stringify(x)]);
const good = {
  format: TRANSFER_FORMAT,
  version: TRANSFER_VERSION,
  exportedAt: '2026-12-22T10:00:00.000Z',
  houses: [{ house: { name: 'Haus' }, tables: { rooms: [{}, {}], floors: [{ plan: 'AA==' }, { plan: null }], balancing_processes: [{}] } }],
};

describe('reading a transfer file (D-47)', () => {
  it('counts what is in it', async () => {
    expect(await readTransfer(file(good))).toEqual({
      exportedAt: good.exportedAt,
      houses: [{ name: 'Haus', rooms: 2, plans: 1, processes: 1 }],
    });
  });
  it('names the problem', async () => {
    expect(await readTransfer(file('%PDF-1.7'))).toBe('not_a_transfer');
    expect(await readTransfer(file({ format: 'heizungsabgleich-export', version: 1 }))).toBe('not_a_transfer');
    expect(await readTransfer(file({ ...good, version: TRANSFER_VERSION + 1 }))).toBe('transfer_newer');
  });
});
