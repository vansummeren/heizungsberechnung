import { DEFAULT_LOCALE } from '../i18n';

const cache = new Map<string, Intl.NumberFormat>();
function nf(digits: number): Intl.NumberFormat {
  const key = `${DEFAULT_LOCALE}:${digits}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(DEFAULT_LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    cache.set(key, f);
  }
  return f;
}

const minus = (s: string) => s.replace('-', '−');

/** 20.5 °C; uses a real minus sign so columns of tabular numerals stay aligned. */
export function formatTemp(value: number | null | undefined, digits = 1): string {
  if (value == null || Number.isNaN(value)) return '–';
  return `${minus(nf(digits).format(value))} °C`;
}

/** Heating-curve slope, always two decimals (0.30 … 1.60). */
export function formatSlope(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '–';
  return nf(2).format(value);
}

/** Shift, valve settings, flows: as few decimals as needed (max. 1), signed shift. */
export function formatNumber(value: number | null | undefined, signed = false): string {
  if (value == null || Number.isNaN(value)) return '–';
  const digits = Number.isInteger(value) ? 0 : 1;
  const s = minus(nf(digits).format(value));
  return signed && value > 0 ? `+${s}` : s;
}

/** Lengths: 12.6 m (one decimal). */
export function formatMeters(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '–';
  return `${minus(nf(1).format(value))} m`;
}

const dateTime = new Intl.DateTimeFormat(DEFAULT_LOCALE, { dateStyle: 'short', timeStyle: 'short' });
const dayTime = new Intl.DateTimeFormat(DEFAULT_LOCALE, { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : '–';
}

export function formatDayTime(iso: string | null | undefined): string {
  return iso ? dayTime.format(new Date(iso)) : '–';
}

const dateOnly = new Intl.DateTimeFormat(DEFAULT_LOCALE, { dateStyle: 'short' });

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateOnly.format(new Date(iso)) : '–';
}

/** Fixed decimals, e.g. U-values (1.75) or the air change rate (0.50). */
export function formatFixed(value: number | null | undefined, digits: number): string {
  if (value == null || Number.isNaN(value)) return '–';
  return minus(nf(digits).format(value));
}

/** Power in watts, rounded to 10 W below 10 kW: «4 830 W», «12.4 kW». */
export function formatWatts(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '–';
  if (Math.abs(value) >= 10_000) return `${minus(nf(1).format(value / 1000))} kW`;
  return `${minus(nf(0).format(Math.round(value / 10) * 10))} W`;
}
