-- FR-01b: floor plans, manifolds and pipe runs (spec/decisions.md D-37..D-40).
-- Positions, outlines and pipe paths are in pixels of the floor's stored plan image;
-- lengths in metres come from floors.scale_px_per_m.

ALTER TABLE floors
  ADD COLUMN plan_width_px    integer,
  ADD COLUMN plan_height_px   integer,
  ADD COLUMN plan_uploaded_at timestamptz,
  ADD CONSTRAINT floors_scale_positive CHECK (scale_px_per_m IS NULL OR scale_px_per_m > 0);

-- Room marker: where pipe runs into the room end; the outline (polygon) is optional.
ALTER TABLE rooms
  ADD COLUMN pos_x numeric(10,2),
  ADD COLUMN pos_y numeric(10,2);

-- The plan a pipe path is drawn on; created_at keeps the list in the order entered.
ALTER TABLE pipe_runs
  ADD COLUMN floor_id uuid REFERENCES floors (id) ON DELETE SET NULL,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD CONSTRAINT pipe_runs_not_to_itself CHECK (from_manifold_id <> to_manifold_id);

CREATE INDEX pipe_runs_from_manifold_idx ON pipe_runs (from_manifold_id);
CREATE INDEX pipe_runs_to_manifold_idx ON pipe_runs (to_manifold_id);
CREATE INDEX pipe_runs_to_room_idx ON pipe_runs (to_room_id);
