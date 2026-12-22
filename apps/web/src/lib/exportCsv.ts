import type { TFunction } from 'i18next';
import type { HouseExport } from '@hb/shared';
import { formatDateTime } from './format';

/** One field: quoted when needed; text that a spreadsheet would run as a formula is defused. */
function field(value: string | number | boolean | null | undefined, text = false): string {
  if (value == null) return '';
  let s = String(value);
  if (text && /^[=+@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * D-36: rooms and their heat emitters as CSV, one row per emitter (a room without one
 * gets one row), with the circuit's curve and the room's heat load estimate (D-42) alongside. Semicolon-separated with a BOM,
 * which spreadsheet programs in Switzerland open directly; numbers with a point.
 */
export function roomsCsv(x: HouseExport, t: TFunction): string {
  const circuit = new Map(x.circuits.map((c) => [c.id, c]));
  const header = (
    [
    'floor', 'room', 'circuit', 'targetTemp', 'volume', 'floorArea', 'heatLossH', 'heatLoad', 'envelopeIncomplete', 'emitter', 'emitterType', 'valve', 'setting', 'scaleMax', 'flow',
    'undersized', 'lastFeedback', 'lastFeedbackAt', 'slope', 'shift', 'supplyAtDesign', 'pipeLength',
    ] as const
  ).map((k) => field(t(`export.csv.${k}`)));

  const rows = x.rooms.flatMap((r) => {
    const c = r.circuitId ? circuit.get(r.circuitId) : undefined;
    const env = r.envelope;
    const round = (v: number | null | undefined, digits: number) => (v == null ? null : Number(v.toFixed(digits)));
    const design = c?.supplyTempC.find((p) => p.outdoorC === -10)?.supplyC ?? null;
    const common = (e: HouseExport['rooms'][number]['emitters'][number] | null) => [
      field(r.floor, true),
      field(r.name, true),
      field(r.circuitName, true),
      field(r.targetTempC),
      field(r.volumeM3),
      field(round(env?.floorAreaM2, 2)),
      field(round(env?.hWK, 1)),
      field(round(env?.loadW, 0)),
      field(env ? (env.incomplete ? t('common.yes') : t('common.no')) : null),
      field(e?.name ?? (e ? t(`enums.emitter.${e.type}`) : null), true),
      field(e ? t(`enums.emitter.${e.type}`) : null),
      field(e ? t(`enums.valve.${e.valveType}`) : null),
      field(e?.setting),
      field(e?.scaleMax),
      field(e?.flowLMin),
      field(r.undersizedSuspect ? t('common.yes') : t('common.no')),
      field(r.lastFeedback ? t(`enums.feedback.${r.lastFeedback.feedback}`) : null),
      field(r.lastFeedback ? formatDateTime(r.lastFeedback.at) : null),
      field(c?.slope),
      field(c?.shift),
      field(design),
      field(r.supplyLengthM),
    ];
    return r.emitters.length > 0 ? r.emitters.map((e) => common(e)) : [common(null)];
  });
  return '\uFEFF' + [header, ...rows].map((row) => row.join(';')).join('\r\n') + '\r\n';
}

/** Offers a file for download. */
export function download(fileName: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file name from the house name and the date. */
export function fileName(x: HouseExport, ext: string): string {
  const base = x.house.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') || 'haus';
  return `${base}-${x.exportedAt.slice(0, 10)}.${ext}`;
}
