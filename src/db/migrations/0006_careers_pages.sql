CREATE TABLE careers_page_versions (
  page_key text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  html text NOT NULL,
  css text NOT NULL,
  created_by uuid NOT NULL REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_key, version)
);

CREATE TABLE careers_pages (
  page_key text PRIMARY KEY,
  published_version integer NOT NULL,
  published_by uuid NOT NULL REFERENCES people (id),
  published_at timestamptz NOT NULL,
  FOREIGN KEY (page_key, published_version) REFERENCES careers_page_versions (page_key, version)
);
