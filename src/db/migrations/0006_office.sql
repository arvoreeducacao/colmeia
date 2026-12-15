CREATE TABLE office_plan (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL CHECK (revision >= 0),
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE office_floors (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  sort_order integer NOT NULL,
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0)
);

CREATE TABLE office_rooms (
  id uuid PRIMARY KEY,
  floor_id uuid NOT NULL REFERENCES office_floors (id) ON DELETE CASCADE,
  sort_order integer NOT NULL,
  name text NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0),
  equipment text[] NOT NULL DEFAULT '{}',
  x integer NOT NULL,
  y integer NOT NULL,
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0)
);

CREATE INDEX office_rooms_floor_idx ON office_rooms (floor_id);

CREATE TABLE office_zones (
  id uuid PRIMARY KEY,
  floor_id uuid NOT NULL REFERENCES office_floors (id) ON DELETE CASCADE,
  sort_order integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('kitchen', 'reception', 'elevators', 'restrooms', 'stairs', 'booths', 'entrance', 'area')),
  label text,
  x integer NOT NULL,
  y integer NOT NULL,
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0)
);

CREATE INDEX office_zones_floor_idx ON office_zones (floor_id);

CREATE TABLE office_islands (
  id uuid PRIMARY KEY,
  floor_id uuid NOT NULL REFERENCES office_floors (id) ON DELETE CASCADE,
  sort_order integer NOT NULL,
  team_name text NOT NULL DEFAULT '',
  x integer NOT NULL,
  y integer NOT NULL,
  grid_rows integer NOT NULL CHECK (grid_rows > 0),
  grid_columns integer NOT NULL CHECK (grid_columns > 0),
  head_desk boolean NOT NULL DEFAULT false
);

CREATE INDEX office_islands_floor_idx ON office_islands (floor_id);

CREATE TABLE office_desks (
  id uuid PRIMARY KEY,
  island_id uuid NOT NULL REFERENCES office_islands (id) ON DELETE CASCADE,
  grid_row integer NOT NULL CHECK (grid_row >= -1),
  grid_column integer NOT NULL CHECK (grid_column >= 0),
  label text NOT NULL,
  note text,
  UNIQUE (island_id, grid_row, grid_column)
);

CREATE TABLE office_seats (
  desk_id uuid PRIMARY KEY REFERENCES office_desks (id) ON DELETE CASCADE,
  person_id uuid NOT NULL UNIQUE REFERENCES people (id)
);
