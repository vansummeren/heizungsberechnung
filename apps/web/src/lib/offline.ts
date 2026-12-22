import { useSyncExternalStore } from 'react';
import type { PendingEntry } from '@hb/shared';

// D-35: offline use in the boiler room. Two stores in localStorage:
// - the last answer of each cacheable GET, shown when the server cannot be reached;
// - the outbox: entries made offline, in order, sent when the server is back.
// Both belong to the person logged in; logout clears them (the outbox only after
// asking, see Layout).

const GET_PREFIX = 'hb:get:';
const OUTBOX_KEY = 'hb:outbox';
const USER_KEY = 'hb:user';
/** D-46: 'off' switches offline use off on this device; kept on logout, like the theme. */
const MODE_KEY = 'hb.offline';

/** Why the server could not be reached, shown to the person (D-46). */
export interface Failure {
  kind: 'noNetwork' | 'network' | 'timeout' | 'http';
  /** Only for `http`: the status a proxy in front of the app answered with. */
  status?: number;
  path: string;
  at: string;
}

export interface QueuedEntry {
  entry: PendingEntry;
  userId: string;
  queuedAt: string;
  /** Set when the server refused the entry; it then waits for the person to decide. */
  error: { status: number; code: string; details?: Record<string, unknown> } | null;
}

export interface OfflineSnapshot {
  /** D-46: false when offline use is switched off: no saved data, no new outbox entries. */
  enabled: boolean;
  /** The last failed attempt, while not online. */
  failure: Failure | null;
  /** False after a request could not reach the server, true again after one did. */
  online: boolean;
  /** Oldest cached answer shown since the server was last reached. */
  dataFrom: string | null;
  queue: readonly QueuedEntry[];
  syncing: boolean;
  /** The session ended while entries were waiting: they are sent after the next login. */
  loginNeeded: boolean;
  /** Bumped after entries were sent, so screens load the server's state again. */
  revision: number;
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or disabled: the app keeps working online.
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(MODE_KEY) !== 'off';
  } catch {
    return true;
  }
}

let snapshot: OfflineSnapshot = {
  enabled: readEnabled(),
  failure: null,
  online: true,
  dataFrom: null,
  queue: read<QueuedEntry[]>(OUTBOX_KEY) ?? [],
  syncing: false,
  loginNeeded: false,
  revision: 0,
};
const listeners = new Set<() => void>();

function update(patch: Partial<OfflineSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  if (patch.queue) write(OUTBOX_KEY, patch.queue);
  listeners.forEach((l) => l());
}

export const offline = {
  get: () => snapshot,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  reachable() {
    if (!snapshot.online || snapshot.dataFrom) update({ online: true, dataFrom: null, failure: null });
  },
  failed(failure: Failure) {
    update({ online: false, failure });
  },
  unreachable(cachedAt: string | null) {
    const dataFrom = cachedAt && (!snapshot.dataFrom || cachedAt < snapshot.dataFrom) ? cachedAt : snapshot.dataFrom;
    if (snapshot.online || dataFrom !== snapshot.dataFrom) update({ online: false, dataFrom });
  },

  // ------------------------------------------------------------ cache

  cache(path: string, data: unknown): void {
    if (!snapshot.enabled) return;
    write(GET_PREFIX + path, { at: new Date().toISOString(), data });
  },
  cached<T>(path: string): { at: string; data: T } | null {
    return snapshot.enabled ? read<{ at: string; data: T }>(GET_PREFIX + path) : null;
  },

  /**
   * D-46: switches offline use on or off on this device. Off drops the saved answers;
   * entries still waiting are kept and sent as soon as the server answers.
   */
  setEnabled(enabled: boolean): void {
    try {
      if (enabled) localStorage.removeItem(MODE_KEY);
      else localStorage.setItem(MODE_KEY, 'off');
    } catch {
      /* ignore */
    }
    if (!enabled) clearCache();
    update({ enabled, ...(enabled ? {} : { dataFrom: null }) });
  },

  /** Remembers who is logged in; another person's cached data is dropped. */
  setUser(userId: string): void {
    if (localStorage.getItem(USER_KEY) !== userId) {
      clearCache();
      try {
        localStorage.setItem(USER_KEY, userId);
      } catch {
        /* ignore */
      }
    }
  },
  userId: () => localStorage.getItem(USER_KEY),

  // ------------------------------------------------------------ outbox

  enqueue(entry: PendingEntry): void {
    const userId = localStorage.getItem(USER_KEY) ?? '';
    update({ queue: [...snapshot.queue, { entry, userId, queuedAt: new Date().toISOString(), error: null }] });
  },
  /** Entries of the current person not refused by the server, in order. */
  pending(processId?: string): PendingEntry[] {
    const me = localStorage.getItem(USER_KEY);
    return snapshot.queue
      .filter((q) => q.userId === me && !q.error && (!processId || q.entry.processId === processId))
      .map((q) => q.entry);
  },
  isPending: (id: string) => snapshot.queue.some((q) => q.entry.body.id === id && !q.error),
  remove(id: string): void {
    update({ queue: snapshot.queue.filter((q) => q.entry.body.id !== id) });
  },
  fail(id: string, error: QueuedEntry['error']): void {
    update({ queue: snapshot.queue.map((q) => (q.entry.body.id === id ? { ...q, error } : q)) });
  },
  /** Puts a refused entry back in line, optionally changed (e.g. without the version check). */
  retry(id: string, change: (e: PendingEntry) => PendingEntry = (e) => e): void {
    update({ queue: snapshot.queue.map((q) => (q.entry.body.id === id ? { ...q, entry: change(q.entry), error: null } : q)) });
  },
  setSyncing(syncing: boolean, patch: Partial<OfflineSnapshot> = {}): void {
    update({ syncing, ...patch });
  },
  synced(): void {
    update({ revision: snapshot.revision + 1, loginNeeded: false });
  },
  setLoginNeeded(loginNeeded: boolean): void {
    if (snapshot.loginNeeded !== loginNeeded) update({ loginNeeded });
  },

  /** Logout: the device keeps nothing of this person. */
  clearAll(): void {
    clearCache();
    try {
      localStorage.removeItem(USER_KEY);
    } catch {
      /* ignore */
    }
    update({ queue: [], dataFrom: null });
  },
};

function clearCache(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(GET_PREFIX)) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function useOffline(): OfflineSnapshot {
  return useSyncExternalStore(offline.subscribe, offline.get, offline.get);
}
