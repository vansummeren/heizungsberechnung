import { useState } from 'react';
import type { TFunction } from 'i18next';
import { guessFloorLevel, MAX_LEVEL, MIN_LEVEL, type Floor } from '@hb/shared';
import { Input } from './ui';

// D-37: storey numbers. Ground floor 0, above positive, below negative.

/** A whole number in the allowed range, or null. Accepts the typographic minus. */
export function parseLevel(s: string): number | null {
  const t = s.trim().replace('−', '-');
  if (!/^[+-]?\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= MIN_LEVEL && n <= MAX_LEVEL ? n : null;
}

export function levelText(t: TFunction, level: number | null): string {
  if (level == null) return t('plan.levelUnknown');
  return t('plan.levelValue', { level: level > 0 ? `+${level}` : level < 0 ? `−${-level}` : '0' });
}

export function LevelInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      step={1}
      min={MIN_LEVEL}
      max={MAX_LEVEL}
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/**
 * Storey number for a new floor: suggested from its label ("EG" 0, "1. OG" 1, "UG" −1,
 * "DG" above the highest) until typed in; the ground floor for the first floor of a house.
 * `round` starts over after a floor was added.
 */
export function useLevelFromLabel(label: string, floors: readonly Pick<Floor, 'level'>[], round = 0) {
  const [manual, setManual] = useState<{ round: number; value: string } | null>(null);
  const guess = guessFloorLevel(label, floors.map((f) => f.level)) ?? (floors.length === 0 ? 0 : null);
  const value = manual && manual.round === round ? manual.value : guess == null ? '' : String(guess);
  return [value, (v: string) => setManual({ round, value: v })] as const;
}
