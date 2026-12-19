import { describe, expect, it } from 'vitest';
import { compareFloors, floorElevations, guessFloorLevel } from '../src/floors.js';

const floor = (id: string, level: number | null, extra: { elevationM?: number; heightM?: number; label?: string } = {}) => ({
  id,
  label: extra.label ?? id,
  level,
  elevationM: extra.elevationM ?? null,
  heightM: extra.heightM ?? null,
});

describe('guessFloorLevel', () => {
  it('reads the usual Swiss labels', () => {
    expect(guessFloorLevel('EG')).toBe(0);
    expect(guessFloorLevel(' Erdgeschoss ')).toBe(0);
    expect(guessFloorLevel('OG')).toBe(1);
    expect(guessFloorLevel('1. OG')).toBe(1);
    expect(guessFloorLevel('2.OG')).toBe(2);
    expect(guessFloorLevel('OG 2')).toBe(2);
    expect(guessFloorLevel('UG')).toBe(-1);
    expect(guessFloorLevel('Keller')).toBe(-1);
    expect(guessFloorLevel('2. UG')).toBe(-2);
  });

  it('puts the attic above the highest storey and leaves unknown labels open', () => {
    expect(guessFloorLevel('DG', [0, 1, -1])).toBe(2);
    expect(guessFloorLevel('Dachgeschoss')).toBe(1);
    expect(guessFloorLevel('Anbau')).toBeNull();
  });
});

describe('compareFloors', () => {
  it('orders from the lowest storey up, floors without a number last', () => {
    const floors = [floor('og', 1), floor('x', null), floor('ug', -1), floor('eg', 0)];
    expect(floors.sort(compareFloors).map((f) => f.id)).toEqual(['ug', 'eg', 'og', 'x']);
  });
});

describe('floorElevations', () => {
  it('derives heights from the storey numbers, the ground floor at 0', () => {
    const e = floorElevations([floor('eg', 0, { heightM: 2.6 }), floor('og', 1), floor('ug', -1, { heightM: 2.2 }), floor('x', null)]);
    expect(e.get('eg')).toBe(0);
    expect(e.get('og')).toBe(2.9);
    expect(e.get('ug')).toBe(-2.5);
    expect(e.get('x')).toBeNull();
  });

  it('keeps entered elevations and counts from the nearest one', () => {
    const e = floorElevations([floor('eg', 0, { elevationM: 0.4 }), floor('og', 1), floor('dg', 2, { elevationM: 6 }), floor('x', null, { elevationM: 9 })]);
    expect(e.get('eg')).toBe(0.4);
    expect(e.get('og')).toBe(3.2);
    expect(e.get('dg')).toBe(6);
    expect(e.get('x')).toBe(9);
  });
});
