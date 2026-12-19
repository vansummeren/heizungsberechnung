-- D-42: building envelope and heat load estimate (FR-01c). The placeholder table from
-- 002 was never used; room_surfaces replaces it with walls from outline edges, openings
-- in walls and their adjacency. Kinds and adjacencies are checked text, like the
-- catalogue keys, so new values need no enum migration.
DROP TABLE room_envelopes;
DROP TYPE surface_type;
DROP TYPE adjacency;

CREATE TABLE room_surfaces (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id          uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('wall', 'window', 'door', 'floor', 'ceiling')),
  -- windows and doors sit in a wall and take its adjacency
  parent_id        uuid REFERENCES room_surfaces (id) ON DELETE CASCADE,
  edge_index       integer CHECK (edge_index >= 0),
  area_m2          numeric(7,2) CHECK (area_m2 > 0),
  construction     text,
  u_value          numeric(5,3) CHECK (u_value > 0 AND u_value <= 10),
  adjacency        text CHECK (adjacency IN ('outside', 'heated_room', 'unheated_room', 'cellar', 'cold_attic', 'ground')),
  adjacent_room_id uuid REFERENCES rooms (id) ON DELETE SET NULL,
  needs_review     boolean NOT NULL DEFAULT false,
  sort_order       integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind IN ('window', 'door')) = (parent_id IS NOT NULL)),
  CHECK ((parent_id IS NULL) = (adjacency IS NOT NULL)),
  CHECK (parent_id IS NULL OR area_m2 IS NOT NULL),
  CHECK (edge_index IS NULL OR kind = 'wall')
);
CREATE INDEX room_surfaces_room_idx ON room_surfaces (room_id);
CREATE UNIQUE INDEX room_surfaces_edge_idx ON room_surfaces (room_id, edge_index) WHERE edge_index IS NOT NULL;

ALTER TABLE rooms ADD COLUMN air_change_rate numeric(4,2) CHECK (air_change_rate >= 0 AND air_change_rate <= 10);

ALTER TABLE houses
  ADD COLUMN design_outdoor_c     numeric(4,1) CHECK (design_outdoor_c BETWEEN -40 AND 20),
  ADD COLUMN air_change_rate      numeric(4,2) NOT NULL DEFAULT 0.5 CHECK (air_change_rate >= 0 AND air_change_rate <= 10),
  ADD COLUMN thermal_bridge_w_m2k numeric(4,2) NOT NULL DEFAULT 0.10 CHECK (thermal_bridge_w_m2k >= 0 AND thermal_bridge_w_m2k <= 1),
  ADD COLUMN temp_unheated_c      numeric(4,1) NOT NULL DEFAULT 10 CHECK (temp_unheated_c BETWEEN -40 AND 30),
  ADD COLUMN temp_cellar_c        numeric(4,1) NOT NULL DEFAULT 10 CHECK (temp_cellar_c BETWEEN -40 AND 30),
  ADD COLUMN temp_ground_c        numeric(4,1) NOT NULL DEFAULT 10 CHECK (temp_ground_c BETWEEN -40 AND 30),
  ADD COLUMN temp_attic_c         numeric(4,1) CHECK (temp_attic_c BETWEEN -40 AND 30),
  ADD COLUMN energy_carrier       text CHECK (energy_carrier IN ('oil', 'gas', 'pellets', 'electricity')),
  ADD COLUMN heating_value_kwh    numeric(6,2) CHECK (heating_value_kwh > 0),
  ADD COLUMN heating_efficiency   numeric(4,2) CHECK (heating_efficiency > 0 AND heating_efficiency <= 10),
  ADD COLUMN hot_water_share      numeric(3,2) NOT NULL DEFAULT 0.15 CHECK (hot_water_share >= 0 AND hot_water_share < 1),
  ADD COLUMN full_load_hours      integer NOT NULL DEFAULT 2000 CHECK (full_load_hours BETWEEN 500 AND 8760);

CREATE TABLE house_consumption (
  house_id uuid NOT NULL REFERENCES houses (id) ON DELETE CASCADE,
  year     integer NOT NULL CHECK (year BETWEEN 1950 AND 2100),
  amount   numeric(10,1) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (house_id, year)
);
