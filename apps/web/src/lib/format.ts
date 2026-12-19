import { formatLocale } from '../i18n';

// Formats follow the current language (D-45); one formatter per locale and pattern.
const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat>(name: string, make: (locale: string) => T): T {
  const locale = formatLocale();
  const key = `${locale}:${name}`;
  let f = cache.get(key);
  if (!f) {
    f = make(locale);
    cache.set(key, f);
  }
  return f as T;
}
const nf = (digits: number) =>
  cached(`n${digits}`, (l) => new Intl.NumberFormat(l, { minimumFractionDigits: digits, maximumFractionDigits: digits }));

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

const dateTime = () => cached('dt', (l) => new Intl.DateTimeFormat(l, { dateStyle: 'short', timeStyle: 'short' }));
const dayTime = () =>
  cached('day', (l) => new Intl.DateTimeFormat(l, { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }));

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime().format(new Date(iso)) : '–';
}

export function formatDayTime(iso: string | null | undefined): string {
  return iso ? dayTime().format(new Date(iso)) : '–';
}

const dateOnly = () => cached('d', (l) => new Intl.DateTimeFormat(l, { dateStyle: 'short' }));

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateOnly().format(new Date(iso)) : '–';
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
