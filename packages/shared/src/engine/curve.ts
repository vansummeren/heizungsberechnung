// Heating-curve helpers (decisions D-03, D-08).
import type { EmitterType, InsulationGrade } from '../index.js';

export type CurveKind = 'underfloor' | 'radiator';

/** Starting slopes inside the ranges of the business spec (floor 0.3–0.8, radiator 1.0–1.6). */
const START_SLOPES: Record<CurveKind, Record<InsulationGrade, number>> = {
  underfloor: { new_build: 0.3, renovated: 0.4, partly_renovated: 0.6, unrenovated: 0.8 },
  radiator: { new_build: 1.0, renovated: 1.2, partly_renovated: 1.4, unrenovated: 1.6 },
};

export const SLOPE_RANGES: Record<CurveKind, readonly [number, number]> = {
  underfloor: [0.3, 0.8],
  radiator: [1.0, 1.6],
};

/** A circuit serving radiators needs the steeper curve, even when it also feeds floor loops. */
export function curveKindFor(emitterTypes: readonly EmitterType[]): CurveKind {
  return emitterTypes.length > 0 && emitterTypes.every((t) => t === 'underfloor_loop') ? 'underfloor' : 'radiator';
}

export function suggestedStartSlope(kind: CurveKind, insulation: InsulationGrade | null): number {
  return START_SLOPES[kind][insulation ?? 'partly_renovated'];
}

/**
 * Generic approximation of a weather-compensated heating curve, used only for the chart
 * and the estimated minimum supply temperature. Real controllers differ; the UI always
 * labels the result as an estimate (D-03).
 */
export function estimateSupplyTempC(slope: number, shift: number, outdoorC: number, roomC = 20): number {
  const d = outdoorC - roomC;
  return roomC + shift - slope * d * (1.4347 + 0.021 * d + 247.9e-6 * d * d);
}
