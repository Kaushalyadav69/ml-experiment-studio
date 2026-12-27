CREATE TABLE IF NOT EXISTS studio_users (
  id text PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','user')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS studio_api_keys (
  id text PRIMARY KEY, owner_id text NOT NULL, label text NOT NULL, key_hash text NOT NULL UNIQUE,
  scopes jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS studio_projects (
  id text PRIMARY KEY, owner_id text NOT NULL, data jsonb NOT NULL, revision text NOT NULL,
  UNIQUE(owner_id,id)
);
CREATE TABLE IF NOT EXISTS studio_experiments (
  id text PRIMARY KEY, owner_id text NOT NULL, project_id text, data jsonb NOT NULL, revision text NOT NULL,
  UNIQUE(owner_id,id), FOREIGN KEY(owner_id,project_id) REFERENCES studio_projects(owner_id,id)
);
CREATE TABLE IF NOT EXISTS studio_metrics (
  owner_id text NOT NULL, experiment_id text NOT NULL, name text NOT NULL, value double precision NOT NULL,
  PRIMARY KEY(owner_id,experiment_id,name), FOREIGN KEY(owner_id,experiment_id)
    REFERENCES studio_experiments(owner_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS studio_reports (
  id text PRIMARY KEY, owner_id text NOT NULL, kind text NOT NULL CHECK (kind IN ('experiment','comparison')),
  experiment_id text, data jsonb NOT NULL,
  FOREIGN KEY(owner_id,experiment_id) REFERENCES studio_experiments(owner_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS studio_rate_limits (
  bucket text PRIMARY KEY, window_start bigint NOT NULL, hits integer NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_migrations (
  name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studio_projects_owner ON studio_projects(owner_id);
CREATE INDEX IF NOT EXISTS studio_experiments_owner ON studio_experiments(owner_id,project_id);
CREATE INDEX IF NOT EXISTS studio_reports_owner ON studio_reports(owner_id,kind);
CREATE INDEX IF NOT EXISTS studio_rate_limits_age ON studio_rate_limits(window_start);
