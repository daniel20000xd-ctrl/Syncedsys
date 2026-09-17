-- Daemon v8: the goals ("why") branch. A sixth memory branch, identity-level rather
-- than event-level: few rows, rarely changed, always loaded. Apply after
-- daemon.sql … daemon_v7.sql. Idempotent: safe to re-run.

-- Seeded by the operator, never by the daemon on its own initiative. Two narrow
-- model-output paths exist (goal_create / goal_status) and both require the user to
-- have said so verbatim in the same message — see lib/daemon/goals.ts, which enforces
-- that the same way daemon_proposals verdicts are enforced.
--
-- No versioning and no archive tier on purpose: status transitions instead of deleting,
-- same no-loss principle as everything else, without machinery that only pays for
-- itself at higher volume.
create table if not exists daemon_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  why text not null default '',
  status text not null default 'active' check (status in ('active', 'dormant', 'achieved', 'abandoned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists daemon_goals_status_idx on daemon_goals(user_id, status, updated_at);
alter table daemon_goals enable row level security;

-- Goals are linked, not owned: a task points at a goal through the existing links
-- table, one hop, with its own `why`, exactly like a link to an old memory. No second
-- relationship table.
--
-- daemon.sql/daemon_v2.sql wrote these checks inline, so Postgres named them
-- daemon_links_{from,to}_kind_check. Drop both (and the name this migration creates, so
-- a re-run is clean) before re-adding.
alter table daemon_links drop constraint if exists daemon_links_from_kind_check;
alter table daemon_links drop constraint if exists daemon_links_to_kind_check;
alter table daemon_links drop constraint if exists daemon_links_kind_check;
alter table daemon_links add constraint daemon_links_kind_check
  check (from_kind in ('active', 'archive', 'goal') and to_kind in ('active', 'archive', 'goal'));

-- A proposal to add a goal is an ordinary v3 proposal — inert, awaiting a verdict —
-- and this gives it its own category rather than overloading 'memory'.
alter table daemon_proposals drop constraint if exists daemon_proposals_category_check;
alter table daemon_proposals add constraint daemon_proposals_category_check
  check (category in ('prompt', 'code', 'scope', 'schedule', 'memory', 'goal', 'stop'));
