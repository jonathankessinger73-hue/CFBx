-- A log of each CFBD sync: when it ran, what started it (the server's own
-- schedule, or a manual run from GitHub Actions), and whether it finished
-- cleanly. Read by GET /status. Server-side only: no policies, so the browser
-- (anon / signed-in users) can't read or write it.

create table if not exists job_runs (
  id          bigserial primary key,
  name        text not null,            -- 'daily'
  trigger     text not null,            -- 'schedule', 'manual', ...
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean,
  summary     jsonb,
  error       text
);
create index if not exists job_runs_name_started on job_runs (name, started_at desc);

alter table job_runs enable row level security;
