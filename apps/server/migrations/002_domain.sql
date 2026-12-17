-- Domain schema. Business spec v4 section 6, architecture section 4, spec/decisions.md.
-- Static house topology (houses .. room_envelopes) is separate from time-bound
-- balancing processes (balancing_processes .. observations).

CREATE TYPE house_role       AS ENUM ('owner', 'editor', 'viewer');
CREATE TYPE process_role     AS ENUM ('editor', 'viewer');
CREATE TYPE generator_type   AS ENUM ('oil', 'gas', 'heat_pump', 'other');
CREATE TYPE insulation_grade AS ENUM ('unrenovated', 'partly_renovated', 'renovated', 'new_build');
CREATE TYPE supply_level     AS ENUM ('low', 'medium', 'high');
CREATE TYPE circuit_status   AS ENUM ('locked', 'tuning', 'balanced');
CREATE TYPE emitter_type     AS ENUM ('radiator', 'underfloor_loop');
CREATE TYPE valve_type       AS ENUM ('standard', 'afc');
CREATE TYPE surface_type     AS ENUM ('wall', 'window', 'floor', 'ceiling');
CREATE TYPE adjacency        AS ENUM ('outside', 'heated_room', 'unheated_room', 'cellar', 'cold_attic');
CREATE TYPE process_status   AS ENUM ('setup', 'active', 'completed', 'archived');
CREATE TYPE feedback         AS ENUM ('too_cold', 'perfect', 'too_warm');
CREATE TYPE change_target    AS ENUM ('circuit', 'emitter');
CREATE TYPE change_parameter AS ENUM ('slope', 'shift', 'valve_setting', 'flow_l_min');

-- ---------------------------------------------------------------- topology

CREATE TABLE houses (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  insulation_grade insulation_grade,
  created_by       uuid NOT NULL REFERENCES users (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  archived_at      timestamptz
);

CREATE TABLE house_memberships (
  house_id   uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       house_role NOT NULL,
  invited_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (house_id, user_id)
);
CREATE INDEX house_memberships_user_idx ON house_memberships (user_id);

-- Floors carry the optional plan file (business spec: Geschoss_Plan).
CREATE TABLE floors (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  house_id       uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  label          text NOT NULL,
  sort_order     integer NOT NULL DEFAULT 0,
  elevation_m    numeric(6,2),
  height_m       numeric(5,2),
  plan_storage_key text,
  plan_mime_type   text,
  plan_pdf_page    integer,
  scale_px_per_m   numeric(10,4),
  UNIQUE (house_id, label)
);

CREATE TABLE heat_generators (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  house_id     uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  type         generator_type NOT NULL,
  manufacturer text,
  model        text,
  manual_notes text,
  floor_id     uuid REFERENCES floors (id) ON DELETE SET NULL,
  pos_x        numeric(10,2),
  pos_y        numeric(10,2)
);
CREATE INDEX heat_generators_house_idx ON heat_generators (house_id);

-- Circuits (Heizkreis/Strang). slope/shift are the controller's own values (D-03).
CREATE TABLE circuits (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  house_id           uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  generator_id       uuid REFERENCES heat_generators (id) ON DELETE SET NULL,
  name               text NOT NULL,
  supply_level       supply_level NOT NULL DEFAULT 'medium',
  slope              numeric(4,2),
  shift              numeric(5,1),
  shift_step         numeric(4,1) NOT NULL DEFAULT 3,
  slope_label        text,   -- controller's word for slope, e.g. "Neigung"
  shift_label        text,   -- controller's word for shift, e.g. "Niveau"
  min_supply_temp_c  numeric(4,1), -- read on the controller; overrides the estimate (D-03)
  status             circuit_status NOT NULL DEFAULT 'locked',
  sort_order         integer NOT NULL DEFAULT 0,
  version            integer NOT NULL DEFAULT 1, -- offline conflict detection
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX circuits_house_idx ON circuits (house_id);

CREATE TABLE manifolds (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  house_id   uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  circuit_id uuid REFERENCES circuits (id) ON DELETE SET NULL,
  floor_id   uuid REFERENCES floors (id) ON DELETE SET NULL,
  name       text NOT NULL,
  pos_x      numeric(10,2),
  pos_y      numeric(10,2),
  pos_z      numeric(10,2)
);
CREATE INDEX manifolds_house_idx ON manifolds (house_id);

-- A room belongs to at most one circuit (D-02); NULL for unheated rooms.
CREATE TABLE rooms (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  house_id           uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  circuit_id         uuid REFERENCES circuits (id) ON DELETE SET NULL,
  manifold_id        uuid REFERENCES manifolds (id) ON DELETE SET NULL,
  floor_id           uuid REFERENCES floors (id) ON DELETE SET NULL,
  name               text NOT NULL,
  target_temp_c      numeric(4,1) NOT NULL DEFAULT 20,
  volume_m3          numeric(8,2),
  polygon            jsonb, -- [[x,y],...] in plan pixels
  undersized_suspect boolean NOT NULL DEFAULT false,
  undersized_note    text,
  sort_order         integer NOT NULL DEFAULT 0
);
CREATE INDEX rooms_house_idx ON rooms (house_id);
CREATE INDEX rooms_circuit_idx ON rooms (circuit_id);

-- D-01: radiators and underfloor loops, 0..n per room.
CREATE TABLE heat_emitters (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  name        text,
  type        emitter_type NOT NULL,
  valve_type  valve_type NOT NULL DEFAULT 'standard',
  setting     numeric(5,2), -- valve preset on its scale
  scale_max   numeric(5,2), -- highest value of that scale (e.g. 6 or 9)
  flow_l_min  numeric(5,2), -- underfloor loops: flow meter on the manifold
  version     integer NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (setting IS NULL OR scale_max IS NULL OR setting <= scale_max)
);
CREATE INDEX heat_emitters_room_idx ON heat_emitters (room_id);

CREATE TABLE pipe_runs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circuit_id         uuid NOT NULL REFERENCES circuits (id) ON DELETE CASCADE,
  from_generator_id  uuid REFERENCES heat_generators (id) ON DELETE CASCADE,
  from_manifold_id   uuid REFERENCES manifolds (id) ON DELETE CASCADE,
  to_manifold_id     uuid REFERENCES manifolds (id) ON DELETE CASCADE,
  to_room_id         uuid REFERENCES rooms (id) ON DELETE CASCADE,
  diameter_mm        numeric(5,1),
  estimated_length_m numeric(7,2),
  vertical_m         numeric(6,2),
  path_geojson       jsonb,
  CHECK (num_nonnulls(from_generator_id, from_manifold_id) = 1),
  CHECK (num_nonnulls(to_manifold_id, to_room_id) = 1)
);
CREATE INDEX pipe_runs_circuit_idx ON pipe_runs (circuit_id);

CREATE TABLE room_envelopes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id      uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  surface_type surface_type NOT NULL,
  area_m2      numeric(7,2),
  material     text,
  u_value      numeric(5,2),
  adjacency    adjacency NOT NULL
);
CREATE INDEX room_envelopes_room_idx ON room_envelopes (room_id);

-- ---------------------------------------------------------------- processes

CREATE TABLE balancing_processes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  house_id      uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  name          text NOT NULL,
  status        process_status NOT NULL DEFAULT 'setup',
  settling_days integer NOT NULL DEFAULT 3 CHECK (settling_days BETWEEN 1 AND 21),
  created_by    uuid NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  started_at    timestamptz,
  completed_at  timestamptz
);
-- D-04: at most one active process per house.
CREATE UNIQUE INDEX balancing_processes_one_active ON balancing_processes (house_id) WHERE status = 'active';

CREATE TABLE process_shares (
  process_id uuid NOT NULL REFERENCES balancing_processes (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       process_role NOT NULL,
  invited_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (process_id, user_id)
);
CREATE INDEX process_shares_user_idx ON process_shares (user_id);

-- Invite links: token shown once, only its hash stored. Scoped to a house or a process.
CREATE TABLE invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  text NOT NULL UNIQUE,
  house_id    uuid REFERENCES houses (id) ON DELETE CASCADE,
  process_id  uuid REFERENCES balancing_processes (id) ON DELETE CASCADE,
  role        house_role NOT NULL,
  max_uses    integer NOT NULL DEFAULT 1 CHECK (max_uses > 0),
  uses        integer NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  created_by  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(house_id, process_id) = 1),
  CHECK (process_id IS NULL OR role <> 'owner')
);

-- D-05: outdoor readings feed the weather gate (steadiness needs a history).
-- Client-generated ids make offline replays idempotent.
CREATE TABLE outdoor_readings (
  id          uuid PRIMARY KEY,
  process_id  uuid NOT NULL REFERENCES balancing_processes (id) ON DELETE CASCADE,
  temp_c      numeric(4,1) NOT NULL,
  recorded_at timestamptz NOT NULL,
  created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outdoor_readings_process_idx ON outdoor_readings (process_id, recorded_at);

-- FR-02 change log. Rollbacks are new rows pointing at the original (D-07).
CREATE TABLE change_logs (
  id              uuid PRIMARY KEY,
  process_id      uuid NOT NULL REFERENCES balancing_processes (id) ON DELETE CASCADE,
  target_type     change_target NOT NULL,
  target_id       uuid NOT NULL,
  parameter       change_parameter NOT NULL,
  old_value       numeric(7,2),
  new_value       numeric(7,2),
  outdoor_temp_c  numeric(4,1),
  note            text,
  rollback_of     uuid REFERENCES change_logs (id),
  gate_override   boolean NOT NULL DEFAULT false,
  stable_at       timestamptz,
  created_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX change_logs_process_idx ON change_logs (process_id, created_at);
CREATE INDEX change_logs_target_idx ON change_logs (target_type, target_id, created_at);

CREATE TABLE observations (
  id              uuid PRIMARY KEY,
  process_id      uuid NOT NULL REFERENCES balancing_processes (id) ON DELETE CASCADE,
  room_id         uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  outdoor_temp_c  numeric(4,1),
  feedback        feedback NOT NULL,
  measured_temp_c numeric(4,1),
  valves_open     boolean NOT NULL,
  note            text,
  created_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX observations_process_idx ON observations (process_id, created_at);
CREATE INDEX observations_room_idx ON observations (room_id, created_at);
