// D-37: storeys are numbered like Swiss plans: ground floor (EG) 0, above +1, +2 …,
// below −1, −2 …. The number orders floors everywhere and, where no elevation was
// entered, gives each floor its height above the ground floor.

import type { Floor } from './api.js';

/** Storey height and slab assumed where nothing is recorded. */
export const DEFAULT_STOREY_HEIGHT_M = 2.5;
export const SLAB_M = 0.3;
export const MIN_LEVEL = -9;
export const MAX_LEVEL = 99;

type FloorLike = Pick<Floor, 'id' | 'label' | 'level' | 'elevationM' | 'heightM'>;

const RULES: [RegExp, (m: RegExpMatchArray) => number][] = [
  [/^(eg|erdgeschoss|parterre|hochparterre)$/, () => 0],
  [/^(\d+)\s*\.?\s*(og|obergeschoss|stock)$/, (m) => Number(m[1])],
  [/^(og|obergeschoss)\s*(\d+)?$/, (m) => (m[2] ? Number(m[2]) : 1)],
  [/^(\d+)\s*\.?\s*(ug|untergeschoss|kg|kellergeschoss)$/, (m) => -Number(m[1])],
  [/^(ug|untergeschoss|kg|keller|kellergeschoss|souterrain)$/, () => -1],
];
const ATTIC = /^(dg|dachgeschoss|dachstock|estrich)$/;

/**
 * Storey number suggested from a usual German label ("EG", "1. OG", "UG", "DG");
 * the attic goes one above the highest of `levels`. Null when the label says nothing.
 */
export function guessFloorLevel(label: string, levels: readonly (number | null)[] = []): number | null {
  const l = label.trim().toLowerCase();
  if (ATTIC.test(l)) {
    const known = levels.filter((v): v is number => v != null);
    return (known.length ? Math.max(...known) : 0) + 1;
  }
  for (const [re, level] of RULES) {
    const m = l.match(re);
    if (m) return level(m);
  }
  return null;
}

/** Floors from the lowest storey up; floors without a number last. */
export function compareFloors(a: FloorLike, b: FloorLike): number {
  if (a.level != null && b.level != null && a.level !== b.level) return a.level - b.level;
  if ((a.level == null) !== (b.level == null)) return a.level == null ? 1 : -1;
  return (a.elevationM ?? 0) - (b.elevationM ?? 0) || a.label.localeCompare(b.label, 'de');
}

/**
 * Height of each floor's level in metres: as entered, else from its storey number,
 * counting storey heights (default 2.5 m) plus a 0.3 m slab from the nearest floor
 * with an entered elevation, or from the ground floor at 0. Null without either.
 */
export function floorElevations(floors: readonly FloorLike[]): Map<string, number | null> {
  const heightAt = new Map<number, number>();
  for (const f of [...floors].sort(compareFloors)) {
    if (f.level != null && !heightAt.has(f.level)) heightAt.set(f.level, f.heightM ?? DEFAULT_STOREY_HEIGHT_M);
  }
  const storey = (level: number) => (heightAt.get(level) ?? DEFAULT_STOREY_HEIGHT_M) + SLAB_M;
  /** Height of `level` above the ground floor when every storey has its recorded height. */
  const offset = (level: number) => {
    let y = 0;
    for (let l = 0; l < level; l++) y += storey(l);
    for (let l = -1; l >= level; l--) y -= storey(l);
    return y;
  };
  const anchors = floors.filter((f) => f.level != null && f.elevationM != null);

  const result = new Map<string, number | null>();
  for (const f of floors) {
    if (f.elevationM != null) result.set(f.id, f.elevationM);
    else if (f.level == null) result.set(f.id, null);
    else {
      const level = f.level;
      const anchor = anchors.reduce<FloorLike | null>(
        (best, a) => (best == null || Math.abs(a.level! - level) < Math.abs(best.level! - level) ? a : best),
        null,
      );
      const y = anchor ? anchor.elevationM! + offset(level) - offset(anchor.level!) : offset(level);
      result.set(f.id, Math.round(y * 100) / 100);
    }
  }
  return result;
}
