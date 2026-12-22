import type {
  AcceptedInvite,
  Circuit,
  ConsumptionSettings,
  CreatedInvite,
  DueItem,
  Emitter,
  EnvelopeSettings,
  Floor,
  Generator,
  HouseDetail,
  HouseExport,
  HouseRole,
  HouseSummary,
  InsulationGrade,
  InvitePreview,
  Manifold,
  Me,
  NewChange,
  NewInvite,
  NewObservation,
  NewReading,
  PipeRun,
  ProcessState,
  ProcessSummary,
  Room,
  RoomStatus,
  RoomSurface,
  Sharing,
  TransferResult,
} from '@hb/shared';
import { applyPending, ENVELOPE_DEFAULTS, type PendingEntry } from '@hb/shared';
import { offline, type Failure } from './offline';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(`${status} ${code}`);
  }
}

/** The server could not be reached (no network, timeout, or the proxy in front reports it down). */
export class OfflineError extends Error {
  constructor() {
    super('offline');
  }
}

/** A basement connection that hangs is treated like none at all (D-35). */
const TIMEOUT_MS = 10_000;

async function respond(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const failed = (kind: Failure['kind'], status?: number) => {
    offline.failed({ kind, ...(status ? { status } : {}), path, at: new Date().toISOString() });
    return new OfflineError();
  };
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      signal: ctrl.signal,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
  } catch {
    throw failed(ctrl.signal.aborted ? 'timeout' : navigator.onLine ? 'network' : 'noNetwork');
  } finally {
    clearTimeout(timer);
  }
  // 502–504 and Cloudflare's 52x: the proxy answered, the app did not.
  if (res.status >= 502 && res.status <= 530) throw failed('http', res.status);
  const wasOffline = !offline.get().online;
  offline.reachable();
  if (wasOffline) void syncOutbox();
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; details?: Record<string, unknown> };
    throw new ApiError(res.status, body.error ?? 'unknown', body.details);
  }
  return res;
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const res = await respond(path, init, timeoutMs);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** GET answers kept for offline use: the screens of the main flow, not sharing or invites. */
const CACHEABLE = /^\/(me|houses|due|houses\/[^/]+|processes\/[^/]+)$/;

async function get<T>(path: string): Promise<T> {
  const cacheable = CACHEABLE.test(path);
  try {
    const data = normalize(await request<T>(`/api/v1${path}`));
    if (cacheable) offline.cache(path, data);
    return data;
  } catch (e) {
    const cached = e instanceof OfflineError && cacheable ? offline.cached<T>(path) : null;
    if (!cached) throw e;
    offline.unreachable(cached.at);
    return normalize(cached.data);
  }
}
const send = <T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
  request<T>(`/api/v1${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });

/** A house cached by an app version before the plan module has no network lists yet. */
function normalize<T>(data: T): T {
  const fill = (h: Partial<HouseDetail>) => {
    h.floors ??= [];
    // Cached before storey numbers (D-37)
    for (const f of h.floors) f.level ??= null;
    h.manifolds ??= [];
    h.pipeRuns ??= [];
    // Cached before the building envelope (D-42)
    h.surfaces ??= [];
    for (const r of h.rooms ?? []) r.airChangeRate ??= null;
    h.envelope ??= {
      designOutdoorC: null,
      airChangeRate: ENVELOPE_DEFAULTS.airChangeRate,
      thermalBridgeWM2K: ENVELOPE_DEFAULTS.thermalBridgeWM2K,
      tempUnheatedC: ENVELOPE_DEFAULTS.tempUnheatedC,
      tempCellarC: ENVELOPE_DEFAULTS.tempCellarC,
      tempGroundC: ENVELOPE_DEFAULTS.tempGroundC,
      tempAtticC: null,
    };
    h.consumption ??= {
      energyCarrier: null,
      heatingValueKwh: null,
      efficiency: null,
      hotWaterShare: ENVELOPE_DEFAULTS.hotWaterShare,
      fullLoadHours: ENVELOPE_DEFAULTS.fullLoadHours,
      years: [],
    };
  };
  if (data && typeof data === 'object') {
    const d = data as Partial<HouseDetail> & { house?: Partial<HouseDetail> };
    if (Array.isArray(d.rooms) && Array.isArray(d.circuits)) fill(d);
    if (d.house && Array.isArray(d.house.rooms)) fill(d.house);
  }
  return data;
}

/** Plans are larger than JSON: allow a slow upload a minute. */
const UPLOAD_TIMEOUT_MS = 60_000;
/** A whole house with its plans, up to TRANSFER_MAX_BYTES (D-47). */
const TRANSFER_TIMEOUT_MS = 10 * 60_000;

type GeneratorInput = Partial<Omit<Generator, 'id'>> & Pick<Generator, 'type'>;
type FloorInput = Partial<Omit<Floor, 'id' | 'plan'>> & { label: string };
type ManifoldInput = Partial<Omit<Manifold, 'id'>> & { name: string };
type PipeRunInput = Partial<Omit<PipeRun, 'id'>> & { circuitId: string };
type CircuitInput = Partial<Omit<Circuit, 'id' | 'status' | 'version'>> & { name: string };
type RoomInput = Partial<Omit<Room, 'id' | 'emitters' | 'undersizedSuspect' | 'undersizedNote'>> & { name: string };
type EmitterInput = Partial<Omit<Emitter, 'id' | 'roomId' | 'version'>> & Pick<Emitter, 'type'>;
type SurfaceInput = Partial<Omit<RoomSurface, 'id' | 'roomId' | 'needsReview'>> & Pick<RoomSurface, 'kind'>;
type SurfacePatch = Partial<Omit<SurfaceInput, 'kind' | 'parentId'>>;
type EnvelopeInput = Partial<EnvelopeSettings & Omit<ConsumptionSettings, 'years'>>;

export const api = {
  /** null when not logged in. */
  async me(): Promise<Me | null> {
    try {
      const me = await request<Me>('/api/v1/me');
      offline.setUser(me.id); // first: a change of person drops the previous person's cache
      offline.cache('/me', me);
      return me;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      const cached = e instanceof OfflineError ? offline.cached<Me>('/me') : null;
      if (!cached) throw e;
      offline.unreachable(cached.at);
      return cached.data;
    }
  },
  async logout(): Promise<string> {
    const { redirectTo } = await request<{ redirectTo: string }>('/auth/logout', { method: 'POST' });
    offline.clearAll();
    return redirectTo;
  },

  houses: () => get<HouseSummary[]>('/houses'),
  house: (id: string) => get<HouseDetail>(`/houses/${id}`),
  createHouse: (b: { name: string; insulationGrade: InsulationGrade | null }) => send<HouseDetail>('POST', '/houses', b),
  updateHouse: (id: string, b: { name?: string; insulationGrade?: InsulationGrade | null }) =>
    send<HouseDetail>('PATCH', `/houses/${id}`, b),
  /** Archives the house (processes and logs are kept). */
  deleteHouse: (id: string) => send<void>('DELETE', `/houses/${id}`),

  addGenerator: (houseId: string, b: GeneratorInput) => send<HouseDetail>('POST', `/houses/${houseId}/generators`, b),
  updateGenerator: (id: string, b: Partial<GeneratorInput>) => send<HouseDetail>('PATCH', `/generators/${id}`, b),
  deleteGenerator: (id: string) => send<HouseDetail>('DELETE', `/generators/${id}`),

  addCircuit: (houseId: string, b: CircuitInput) => send<HouseDetail>('POST', `/houses/${houseId}/circuits`, b),
  updateCircuit: (id: string, b: Partial<CircuitInput>) => send<HouseDetail>('PATCH', `/circuits/${id}`, b),
  deleteCircuit: (id: string) => send<HouseDetail>('DELETE', `/circuits/${id}`),

  addRoom: (houseId: string, b: RoomInput) => send<HouseDetail>('POST', `/houses/${houseId}/rooms`, b),
  updateRoom: (id: string, b: Partial<RoomInput>) => send<HouseDetail>('PATCH', `/rooms/${id}`, b),
  deleteRoom: (id: string) => send<HouseDetail>('DELETE', `/rooms/${id}`),

  addEmitter: (roomId: string, b: EmitterInput) => send<HouseDetail>('POST', `/rooms/${roomId}/emitters`, b),
  updateEmitter: (id: string, b: Partial<EmitterInput>) => send<HouseDetail>('PATCH', `/emitters/${id}`, b),
  deleteEmitter: (id: string) => send<HouseDetail>('DELETE', `/emitters/${id}`),

  // FR-01b: floors with plans, manifolds and pipe runs (owners)
  addFloor: (houseId: string, b: FloorInput) => send<HouseDetail>('POST', `/houses/${houseId}/floors`, b),
  updateFloor: (id: string, b: Partial<FloorInput>) => send<HouseDetail>('PATCH', `/floors/${id}`, b),
  deleteFloor: (id: string) => send<HouseDetail>('DELETE', `/floors/${id}`),
  uploadPlan: (floorId: string, image: Blob, pdfPage: number | null) =>
    request<HouseDetail>(
      `/api/v1/floors/${floorId}/plan${pdfPage ? `?pdfPage=${pdfPage}` : ''}`,
      { method: 'PUT', body: image, headers: { 'Content-Type': image.type } },
      UPLOAD_TIMEOUT_MS,
    ),
  deletePlan: (floorId: string) => send<HouseDetail>('DELETE', `/floors/${floorId}/plan`),
  /** Changes with every new upload, so the browser does not show the previous image. */
  planUrl: (floor: Floor) => `/api/v1/floors/${floor.id}/plan?v=${encodeURIComponent(floor.plan?.uploadedAt ?? '')}`,
  addManifold: (houseId: string, b: ManifoldInput) => send<HouseDetail>('POST', `/houses/${houseId}/manifolds`, b),
  updateManifold: (id: string, b: Partial<ManifoldInput>) => send<HouseDetail>('PATCH', `/manifolds/${id}`, b),
  deleteManifold: (id: string) => send<HouseDetail>('DELETE', `/manifolds/${id}`),
  addPipeRun: (houseId: string, b: PipeRunInput) => send<HouseDetail>('POST', `/houses/${houseId}/pipe-runs`, b),
  updatePipeRun: (id: string, b: Partial<PipeRunInput>) => send<HouseDetail>('PATCH', `/pipe-runs/${id}`, b),
  deletePipeRun: (id: string) => send<HouseDetail>('DELETE', `/pipe-runs/${id}`),
  // FR-01c: building envelope and heat load estimate (owners, D-42)
  updateEnvelope: (houseId: string, b: EnvelopeInput) => send<HouseDetail>('PATCH', `/houses/${houseId}/envelope`, b),
  putConsumption: (houseId: string, year: number, amount: number) =>
    send<HouseDetail>('PUT', `/houses/${houseId}/consumption/${year}`, { amount }),
  deleteConsumption: (houseId: string, year: number) => send<HouseDetail>('DELETE', `/houses/${houseId}/consumption/${year}`),
  addSurface: (roomId: string, b: SurfaceInput) => send<HouseDetail>('POST', `/rooms/${roomId}/surfaces`, b),
  surfacesFromOutline: (roomId: string) => send<HouseDetail>('POST', `/rooms/${roomId}/surfaces/from-outline`),
  updateSurface: (id: string, b: SurfacePatch) => send<HouseDetail>('PATCH', `/surfaces/${id}`, b),
  deleteSurface: (id: string) => send<HouseDetail>('DELETE', `/surfaces/${id}`),
  roomStatus: (houseId: string) => get<RoomStatus[]>(`/houses/${houseId}/room-status`),

  createProcess: (houseId: string, b: { name: string; settlingDays?: number }) =>
    send<ProcessSummary>('POST', `/houses/${houseId}/processes`, b),
  /** The server's state with the entries not sent yet applied on top (D-35). */
  process: async (id: string) => withPending(await get<ProcessState>(`/processes/${id}`)),
  thermostatsOpened: (id: string) => send<ProcessState>('POST', `/processes/${id}/thermostats-opened`),
  completeProcess: (id: string, force = false) => send<ProcessState>('POST', `/processes/${id}/complete`, { force }),
  // The four entries of the boiler room work offline: kept in the outbox when the
  // server cannot be reached, with the time they were made (D-35).
  addReading: (id: string, b: NewReading) =>
    queueable({ kind: 'reading', processId: id, body: { ...b, recordedAt: new Date().toISOString() } }),
  addObservation: (id: string, b: NewObservation) =>
    queueable({ kind: 'observation', processId: id, body: { ...b, createdAt: new Date().toISOString() } }),
  addChange: (id: string, b: NewChange) =>
    queueable({ kind: 'change', processId: id, body: { ...b, createdAt: new Date().toISOString() } }),
  rollback: (id: string, changeId: string) =>
    queueable({ kind: 'rollback', processId: id, changeId, body: { id: crypto.randomUUID(), createdAt: new Date().toISOString() } }),
  markStable: (id: string, changeId: string) => send<ProcessState>('POST', `/processes/${id}/changes/${changeId}/stable`),
  setUndersized: (id: string, roomId: string, suspect: boolean) =>
    send<ProcessState>('POST', `/processes/${id}/rooms/${roomId}/undersized`, { suspect }),

  due: () => get<DueItem[]>('/due'),
  exportHouse: (houseId: string) => get<HouseExport>(`/houses/${houseId}/export`),

  // D-47: the file goes from server to disk and back as it is, not through objects here.
  exportTransfer: async (houseIds: string[]) =>
    (await respond(`/api/v1/transfer?${new URLSearchParams(houseIds.map((id) => ['house', id]))}`, {}, TRANSFER_TIMEOUT_MS)).blob(),
  importTransfer: (file: Blob) =>
    request<TransferResult>(
      '/api/v1/transfer',
      { method: 'POST', body: file, headers: { 'Content-Type': 'application/json' } },
      TRANSFER_TIMEOUT_MS,
    ),

  sharing: (houseId: string) => get<Sharing>(`/houses/${houseId}/sharing`),
  createInvite: (houseId: string, b: NewInvite) => send<CreatedInvite>('POST', `/houses/${houseId}/invites`, b),
  deleteInvite: (id: string) => send<void>('DELETE', `/invites/${id}`),
  invite: (token: string) => get<InvitePreview>(`/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) => send<AcceptedInvite>('POST', `/invites/${encodeURIComponent(token)}/accept`),
  setMemberRole: (houseId: string, userId: string, role: HouseRole) =>
    send<Sharing>('PATCH', `/houses/${houseId}/members/${userId}`, { role }),
  removeMember: (houseId: string, userId: string) => send<void>('DELETE', `/houses/${houseId}/members/${userId}`),
  setShareRole: (processId: string, userId: string, role: Exclude<HouseRole, 'owner'>) =>
    send<Sharing>('PATCH', `/processes/${processId}/shares/${userId}`, { role }),
  removeShare: (processId: string, userId: string) => send<void>('DELETE', `/processes/${processId}/shares/${userId}`),
};

export function loginUrl(returnTo = window.location.pathname + window.location.search): string {
  return `/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
}

// ---------------------------------------------------------------- offline (D-35)

function me(): { id: string; name: string | null } | null {
  const cached = offline.cached<Me>('/me')?.data;
  return cached ? { id: cached.id, name: cached.displayName ?? cached.email } : null;
}

function withPending(state: ProcessState): ProcessState {
  return applyPending(state, offline.pending(state.process.id), new Date(), me());
}

/** Sends an entry as the server will receive it. */
function sendEntry(e: PendingEntry, online = false): Promise<ProcessState> {
  // Sent right away, the server's clock stamps the entry; from the outbox, the time it was made.
  const { recordedAt: _r, createdAt: _c, ...now } = e.body as typeof e.body & { recordedAt?: string; createdAt?: string };
  const body = online ? now : e.body;
  const base = `/processes/${e.processId}`;
  switch (e.kind) {
    case 'reading':
      return send<ProcessState>('POST', `${base}/readings`, body);
    case 'observation':
      return send<ProcessState>('POST', `${base}/observations`, body);
    case 'change':
      return send<ProcessState>('POST', `${base}/changes`, body);
    case 'rollback':
      return send<ProcessState>('POST', `${base}/changes/${e.changeId}/rollback`, body);
  }
}

async function queueable(entry: PendingEntry): Promise<ProcessState> {
  // D-46: offline use switched off: send or fail, nothing new goes into the outbox.
  if (!offline.get().enabled) {
    await syncOutbox(); // entries from before go first
    return sendEntry(entry, true);
  }
  // Behind entries still waiting, so the server gets them in the order they were made.
  // Known offline: straight into the outbox instead of waiting for a timeout each time.
  if (offline.get().online && offline.pending(entry.processId).length === 0) {
    try {
      const state = await sendEntry(entry, true);
      offline.cache(`/processes/${entry.processId}`, state);
      return state;
    } catch (e) {
      if (!(e instanceof OfflineError)) throw e;
    }
  }
  const cached = offline.cached<ProcessState>(`/processes/${entry.processId}`);
  if (!cached) throw new OfflineError();
  offline.enqueue(entry);
  void syncOutbox(); // probes the connection when it was only believed to be down
  return withPending(cached.data);
}

/**
 * Sends waiting entries in order. Stops at the first one that cannot reach the server;
 * an entry the server refuses is kept with its error for the person to resolve, and
 * the rest go on. A session that ended stops it until the next login.
 */
export async function syncOutbox(): Promise<void> {
  if (offline.get().syncing) return;
  const queue = offline.pending();
  if (queue.length === 0) return;
  offline.setSyncing(true);
  let sent = 0;
  try {
    for (const entry of queue) {
      try {
        const state = await sendEntry(entry);
        offline.remove(entry.body.id);
        offline.cache(`/processes/${entry.processId}`, state);
        sent++;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          offline.setLoginNeeded(true);
          break;
        }
        if (e instanceof ApiError) {
          offline.fail(entry.body.id, { status: e.status, code: e.code, details: e.details });
          continue;
        }
        break;
      }
    }
  } finally {
    offline.setSyncing(false);
    if (sent > 0) offline.synced();
  }
}

let probing: Promise<void> | null = null;

/**
 * Asks the server for a sign of life while it counts as unreachable. Without this the
 * app would stay "offline" until the person happens to do something that sends a
 * request. Once it answers, screens load the current state (and `request` sends the outbox).
 */
export function reconnect(): Promise<void> {
  probing ??= request<Me>('/api/v1/me')
    .then(() => offline.synced())
    .catch(() => undefined)
    .finally(() => {
      probing = null;
    });
  return probing;
}

/**
 * When the device comes back online or the app back to the front, and every 30 s:
 * looks for the server while it is unreachable, sends entries that wait otherwise.
 */
export function startSync(): () => void {
  const tick = () => void (offline.get().online ? syncOutbox() : reconnect());
  const visible = () => {
    if (document.visibilityState === 'visible') tick();
  };
  window.addEventListener('online', tick);
  document.addEventListener('visibilitychange', visible);
  const timer = window.setInterval(tick, 30_000);
  tick();
  return () => {
    window.removeEventListener('online', tick);
    document.removeEventListener('visibilitychange', visible);
    window.clearInterval(timer);
  };
}
