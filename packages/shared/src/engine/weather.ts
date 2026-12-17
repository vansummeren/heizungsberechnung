// Weather gate (FR-03, decision D-05).

export interface OutdoorReading {
  tempC: number;
  recordedAt: Date;
}

export type GateLevel = 'unknown' | 'blocked' | 'warning' | 'released' | 'very_cold';

export const GATE_RULES = {
  /** At or above: blocked (sun and wind distort the result). */
  blockedFromC: 12,
  /** At or below: released for curve tuning. Between this and blockedFromC: warning. */
  releasedUpToC: 4,
  /** At or below: very cold, the slope check (phase 4) is available. */
  veryColdUpToC: -5,
  /** A reading older than this no longer describes the current weather. */
  currentForHours: 12,
  /** Steady: an earlier reading 24–72 h before the latest one, differing by at most 3 K. */
  steadyMinHours: 24,
  steadyMaxHours: 72,
  steadyMaxDeltaK: 3,
} as const;

export interface WeatherGate {
  level: GateLevel;
  latest: OutdoorReading | null;
  /** True when the temperature has been steady over at least a day. */
  steady: boolean;
}

const HOUR = 3_600_000;

export function gateLevelFor(tempC: number): Exclude<GateLevel, 'unknown'> {
  if (tempC >= GATE_RULES.blockedFromC) return 'blocked';
  if (tempC > GATE_RULES.releasedUpToC) return 'warning';
  if (tempC <= GATE_RULES.veryColdUpToC) return 'very_cold';
  return 'released';
}

export function evaluateWeatherGate(readings: readonly OutdoorReading[], now: Date): WeatherGate {
  const sorted = [...readings].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  const latest = sorted.at(-1) ?? null;
  if (!latest || now.getTime() - latest.recordedAt.getTime() > GATE_RULES.currentForHours * HOUR) {
    return { level: 'unknown', latest, steady: false };
  }
  const t = latest.recordedAt.getTime();
  const steady = sorted.some((r) => {
    const ageH = (t - r.recordedAt.getTime()) / HOUR;
    return (
      ageH >= GATE_RULES.steadyMinHours &&
      ageH <= GATE_RULES.steadyMaxHours &&
      Math.abs(r.tempC - latest.tempC) <= GATE_RULES.steadyMaxDeltaK
    );
  });
  return { level: gateLevelFor(latest.tempC), latest, steady };
}

/**
 * Whether a tuning change may be made now. A warning (5–11 °C) needs an explicit,
 * logged override; blocked and unknown never allow it. Rollbacks are always allowed
 * and do not go through this check.
 */
export function gateAllowsChange(gate: WeatherGate, override: boolean): boolean {
  if (gate.level === 'released' || gate.level === 'very_cold') return true;
  if (gate.level === 'warning') return override;
  return false;
}
