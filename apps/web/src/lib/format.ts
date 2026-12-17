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

/** 20.5 °C; uses a real minus sign so columns of tabular numerals stay aligned. */
export function formatTemp(value: number | null | undefined, digits = 1): string {
  if (value == null || Number.isNaN(value)) return '–';
  return `${nf(digits).format(value).replace('-', '−')} °C`;
}

/** Heating-curve slope, always two decimals (0.30 … 1.60). */
export function formatSlope(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '–';
  return nf(2).format(value);
}
