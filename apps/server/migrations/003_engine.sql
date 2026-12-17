-- Decision engine support (spec/decisions.md D-05..D-07).

-- Why a change was made. The engine reads it back, e.g. "limit_found" ends the
-- lowering phase of a circuit, "throttle" is the precondition for the
-- undersized-emitter diagnosis.
CREATE TYPE change_reason AS ENUM (
  'manual', 'lower_shift', 'limit_found', 'slope_down', 'slope_up',
  'open_valve', 'throttle', 'undersized_raise', 'rollback'
);
ALTER TABLE change_logs ADD COLUMN reason change_reason NOT NULL DEFAULT 'manual';

-- Phase 2 checklist: every thermostat head fully open or removed.
ALTER TABLE balancing_processes ADD COLUMN thermostats_opened_at timestamptz;
