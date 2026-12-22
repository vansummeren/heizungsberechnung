import type { TFunction } from 'i18next';
import { ApiError } from './api';
import { formatDayTime } from './format';
import type { Failure } from './offline';

const KNOWN = [
  'weather_gate',
  'conflict',
  'changed_since',
  'already_rolled_back',
  'process_not_active',
  'other_process_active',
  'not_ready',
  'setting_above_scale',
  'forbidden',
  'has_history',
  'use_change_log',
  'last_owner',
  'invite_expired',
  'invite_used_up',
  'duplicate_label',
  'unsupported_media_type',
  'image_size',
  'invalid_endpoints',
  'invalid_reference',
  'plan_missing',
  'invalid_surface',
  'edge_taken',
  'no_outline',
  'not_a_transfer',
  'transfer_newer',
  'transfer_too_large',
  'invalid_transfer',
] as const;

/** Why the server counts as unreachable, precise enough to look for the cause (D-46). */
export function failureText(t: TFunction, f: Failure): string {
  return t(`offline.reason.${f.kind}`, { status: f.status, path: f.path, time: formatDayTime(f.at) });
}

/** User-facing text for a failed API call. */
export function errorText(t: TFunction, e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return t('process.error.forbidden');
    const code = (KNOWN as readonly string[]).includes(e.code) ? (e.code as (typeof KNOWN)[number]) : null;
    if (code) return t(`process.error.${code}`, { value: String(e.details.currentValue ?? '–') });
    if (e.status === 413) return t('process.error.too_large');
    return t('process.error.generic');
  }
  return t('error.offline');
}
