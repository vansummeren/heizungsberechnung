import { describe, expect, it } from 'vitest';
import { evaluateWeatherGate, gateAllowsChange, gateLevelFor } from '../src/engine/weather.js';
import { curveKindFor, estimateSupplyTempC, suggestedStartSlope } from '../src/engine/curve.js';

const now = new Date('2027-01-10T08:00:00Z');
const h = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

describe('weather gate levels (D-05)', () => {
  it.each([
    [15, 'blocked'],
    [12, 'blocked'],
    [11.9, 'warning'],
    [8, 'warning'],
    [4.1, 'warning'],
    [4, 'released'],
    [0, 'released'],
    [-4.9, 'released'],
    [-5, 'very_cold'],
    [-10, 'very_cold'],
  ] as const)('%s °C → %s', (t, level) => {
    expect(gateLevelFor(t)).toBe(level);
  });

  it('is unknown without a current reading', () => {
    expect(evaluateWeatherGate([], now).level).toBe('unknown');
    expect(evaluateWeatherGate([{ tempC: 2, recordedAt: h(13) }], now).level).toBe('unknown');
    expect(evaluateWeatherGate([{ tempC: 2, recordedAt: h(11) }], now).level).toBe('released');
  });

  it('calls the weather steady only with a reading 24–72 h earlier within 3 K', () => {
    const latest = { tempC: 3, recordedAt: h(1) };
    expect(evaluateWeatherGate([latest], now).steady).toBe(false);
    expect(evaluateWeatherGate([{ tempC: 1, recordedAt: h(10) }, latest], now).steady).toBe(false);
    expect(evaluateWeatherGate([{ tempC: 1, recordedAt: h(26) }, latest], now).steady).toBe(true);
    expect(evaluateWeatherGate([{ tempC: -1, recordedAt: h(26) }, latest], now).steady).toBe(false);
    expect(evaluateWeatherGate([{ tempC: 3, recordedAt: h(80) }, latest], now).steady).toBe(false);
  });

  it('allows changes when released or very cold, in the warning range only with override', () => {
    const gate = (tempC: number) => evaluateWeatherGate([{ tempC, recordedAt: h(1) }], now);
    expect(gateAllowsChange(gate(15), true)).toBe(false);
    expect(gateAllowsChange(gate(8), false)).toBe(false);
    expect(gateAllowsChange(gate(8), true)).toBe(true);
    expect(gateAllowsChange(gate(3), false)).toBe(true);
    expect(gateAllowsChange(gate(-10), false)).toBe(true);
    expect(gateAllowsChange(evaluateWeatherGate([], now), true)).toBe(false);
  });
});

describe('heating curve helpers (D-03, D-08)', () => {
  it('suggests start slopes inside the spec ranges', () => {
    expect(suggestedStartSlope('underfloor', 'new_build')).toBe(0.3);
    expect(suggestedStartSlope('underfloor', 'unrenovated')).toBe(0.8);
    expect(suggestedStartSlope('radiator', 'new_build')).toBe(1.0);
    expect(suggestedStartSlope('radiator', 'unrenovated')).toBe(1.6);
    expect(suggestedStartSlope('radiator', null)).toBe(1.4);
  });

  it('treats a circuit with any radiator as a radiator circuit', () => {
    expect(curveKindFor(['underfloor_loop', 'underfloor_loop'])).toBe('underfloor');
    expect(curveKindFor(['underfloor_loop', 'radiator'])).toBe('radiator');
    expect(curveKindFor([])).toBe('radiator');
  });

  it('estimates a rising supply temperature for colder weather and a steeper curve', () => {
    expect(estimateSupplyTempC(1.4, 0, -10)).toBeGreaterThan(estimateSupplyTempC(1.4, 0, 0));
    expect(estimateSupplyTempC(1.4, 0, -10)).toBeGreaterThan(estimateSupplyTempC(0.6, 0, -10));
    expect(estimateSupplyTempC(1.4, 3, 0) - estimateSupplyTempC(1.4, 0, 0)).toBeCloseTo(3);
    expect(estimateSupplyTempC(1.4, 0, 20)).toBeCloseTo(20);
  });
});
