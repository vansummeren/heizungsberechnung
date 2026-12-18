import type {
  AcceptedInvite,
  Circuit,
  CreatedInvite,
  DueItem,
  Emitter,
  Generator,
  HouseDetail,
  HouseRole,
  HouseSummary,
  InsulationGrade,
  InvitePreview,
  Me,
  NewChange,
  NewInvite,
  NewObservation,
  NewReading,
  ProcessState,
  ProcessSummary,
  Room,
  Sharing,
} from '@hb/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(`${status} ${code}`);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  });
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; details?: Record<string, unknown> };
    throw new ApiError(res.status, body.error ?? 'unknown', body.details);
  }
  return (await res.json()) as T;
}

const get = <T>(path: string) => request<T>(`/api/v1${path}`);
const send = <T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
  request<T>(`/api/v1${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });

type GeneratorInput = Omit<Generator, 'id'>;
type CircuitInput = Partial<Omit<Circuit, 'id' | 'status' | 'version'>> & { name: string };
type RoomInput = Partial<Omit<Room, 'id' | 'emitters' | 'undersizedSuspect' | 'undersizedNote'>> & { name: string };
type EmitterInput = Partial<Omit<Emitter, 'id' | 'roomId' | 'version'>> & Pick<Emitter, 'type'>;

export const api = {
  /** null when not logged in. */
  async me(): Promise<Me | null> {
    try {
      return await get<Me>('/me');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  },
  async logout(): Promise<string> {
    const { redirectTo } = await request<{ redirectTo: string }>('/auth/logout', { method: 'POST' });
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

  createProcess: (houseId: string, b: { name: string; settlingDays?: number }) =>
    send<ProcessSummary>('POST', `/houses/${houseId}/processes`, b),
  process: (id: string) => get<ProcessState>(`/processes/${id}`),
  thermostatsOpened: (id: string) => send<ProcessState>('POST', `/processes/${id}/thermostats-opened`),
  completeProcess: (id: string, force = false) => send<ProcessState>('POST', `/processes/${id}/complete`, { force }),
  addReading: (id: string, b: NewReading) => send<ProcessState>('POST', `/processes/${id}/readings`, b),
  addObservation: (id: string, b: NewObservation) => send<ProcessState>('POST', `/processes/${id}/observations`, b),
  addChange: (id: string, b: NewChange) => send<ProcessState>('POST', `/processes/${id}/changes`, b),
  rollback: (id: string, changeId: string) =>
    send<ProcessState>('POST', `/processes/${id}/changes/${changeId}/rollback`, { id: crypto.randomUUID() }),
  markStable: (id: string, changeId: string) => send<ProcessState>('POST', `/processes/${id}/changes/${changeId}/stable`),
  setUndersized: (id: string, roomId: string, suspect: boolean) =>
    send<ProcessState>('POST', `/processes/${id}/rooms/${roomId}/undersized`, { suspect }),

  due: () => get<DueItem[]>('/due'),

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
