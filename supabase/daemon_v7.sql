-- Daemon v7: distinguish a scheduled meta run from an on-demand (manual, console-button)
-- one. Apply after daemon.sql … daemon_v6.sql. Idempotent: safe to re-run.

alter table daemon_proposals add column if not exists trigger text not null default 'scheduled'
  check (trigger in ('scheduled', 'manual'));
create index if not exists daemon_proposals_trigger_idx on daemon_proposals(trigger, created_at);

alter table daemon_reflection_entries add column if not exists trigger text not null default 'scheduled'
  check (trigger in ('scheduled', 'manual'));
create index if not exists daemon_reflection_entries_trigger_idx on daemon_reflection_entries(source, trigger, created_at);

-- daemon_usage already distinguishes call_type='meta' from every other call; this adds
-- the scheduled/manual split within that. Meaningless for non-meta rows (always
-- 'scheduled' there) but harmless — one shared column is simpler than a second table.
alter table daemon_usage add column if not exists trigger text not null default 'scheduled'
  check (trigger in ('scheduled', 'manual'));
create index if not exists daemon_usage_meta_trigger_idx on daemon_usage(trigger, created_at) where call_type = 'meta';
