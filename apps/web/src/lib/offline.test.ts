import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PendingEntry } from '@hb/shared';
import { api, OfflineError, reconnect, syncOutbox } from './api';
import { offline } from './offline';

const reading = (id: string): PendingEntry => ({
  kind: 'reading',
  processId: 'p1',
  body: { id, tempC: 1, recordedAt: '2027-01-10T10:00:00.000Z' },
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('outbox (D-35)', () => {
  beforeEach(() => {
    localStorage.clear();
    offline.clearAll();
    offline.setUser('u1');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends entries in order, keeps a refused one with its error and goes on', async () => {
    ['a', 'b', 'c'].forEach((id) => offline.enqueue(reading(id)));
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const id = (JSON.parse(String(init.body)) as { id: string }).id;
      sent.push(id);
      return id === 'b' ? json(409, { error: 'conflict', details: { currentValue: 3 } }) : json(201, { process: { id: 'p1' } });
    });
    await syncOutbox();
    expect(sent).toEqual(['a', 'b', 'c']);
    expect(offline.get().queue.map((q) => [q.entry.body.id, q.error?.code ?? null])).toEqual([['b', 'conflict']]);
    expect(offline.pending()).toEqual([]);
    expect(offline.get().revision).toBeGreaterThan(0);
  });

  it('stops without a connection and keeps everything for later', async () => {
    ['a', 'b'].forEach((id) => offline.enqueue(reading(id)));
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await syncOutbox();
    expect(offline.pending().map((e) => e.body.id)).toEqual(['a', 'b']);
    expect(offline.get().online).toBe(false);
  });

  it('waits for a new login when the session has ended', async () => {
    offline.enqueue(reading('a'));
    vi.stubGlobal('fetch', async () => json(401, { error: 'unauthorized' }));
    await syncOutbox();
    expect(offline.pending()).toHaveLength(1);
    expect(offline.get().loginNeeded).toBe(true);
  });

  it("sends only the current person's entries and drops a previous person's cache", async () => {
    offline.enqueue(reading('a'));
    offline.cache('/houses', []);
    offline.setUser('u2');
    expect(offline.cached('/houses')).toBeNull();
    expect(offline.pending()).toEqual([]);
  });
});

describe('switched off and reconnecting (D-46)', () => {
  beforeEach(() => {
    localStorage.clear();
    offline.setEnabled(true);
    offline.clearAll();
    offline.setUser('u1');
    offline.reachable();
  });
  afterEach(() => {
    offline.setEnabled(true);
    vi.unstubAllGlobals();
  });

  it('names the reason and finds the server again without another request', async () => {
    vi.stubGlobal('fetch', async () => new Response('<h1>Bad gateway</h1>', { status: 502 }));
    await expect(api.houses()).rejects.toBeInstanceOf(OfflineError);
    expect(offline.get()).toMatchObject({ online: false, failure: { kind: 'http', status: 502, path: '/api/v1/houses' } });

    await reconnect();
    expect(offline.get().online).toBe(false);

    const { revision } = offline.get();
    vi.stubGlobal('fetch', async () => json(200, { id: 'u1' }));
    await reconnect();
    expect(offline.get()).toMatchObject({ online: true, failure: null, revision: revision + 1 });
  });

  it('shows no saved data and queues nothing when switched off, but still sends what waits', async () => {
    offline.cache('/houses', [{ id: 'h1' }]);
    offline.enqueue(reading('a'));
    offline.setEnabled(false);
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(api.houses()).rejects.toBeInstanceOf(OfflineError);
    await expect(api.addReading('p1', { id: 'b', tempC: 2 })).rejects.toBeInstanceOf(OfflineError);
    expect(offline.pending().map((e) => e.body.id)).toEqual(['a']);

    vi.stubGlobal('fetch', async () => json(201, { process: { id: 'p1' } }));
    await syncOutbox();
    expect(offline.pending()).toEqual([]);
    offline.setEnabled(true);
    expect(offline.cached('/houses')).toBeNull();
  });
});
