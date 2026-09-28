import { createAdminClient } from '@/lib/supabase/admin'
import { getActivePrompt, type PromptKind } from './prompts'
import { getRecentNotes } from './notes'
import { listProposals } from './proposals'
import { loadLinkStubs, type LinkStub } from './links'
import type { GoalRow } from './goals'
import type { ActiveItem, ArchiveItem } from './context'
import type { DayEntry } from './daylog'
import { renderDayEntries } from './daylog'

// Full personal-data export (daemon_v9): one markdown document, organized for a human
// to read start to finish, not a table dump. Every function here is read-only — this
// adds no write path, and every field it surfaces is already visible somewhere in the
// console (thread detail, memory, logs, notes, proposals, prompts). It exists because
// the console's views are paginated and this isn't.
//
// A section whose table hasn't shipped yet (e.g. daemon_goals, v8) is skipped and
// listed as "not built" in the manifest, distinguished from a section that shipped but
// has no rows yet ("no data") — see isMissingTable below and buildExport's manifest.

const PROMPT_KINDS: PromptKind[] = ['system', 'input', 'heartbeat', 'reflection', 'meta']

export type SectionStatus = 'included' | 'no_data' | 'not_built'
export type Manifest = { section: string; status: SectionStatus }[]

const isMissingTable = (err: { code?: string; message?: string }) =>
  /does not exist|could not find|PGRST205/i.test(`${err.code ?? ''} ${err.message ?? ''}`)

function heading(level: number, text: string): string {
  return `${'#'.repeat(level)} ${text}`
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '(unknown)')

function renderLinks(stubs: LinkStub[] | undefined): string {
  if (!stubs?.length) return ''
  return stubs.map(l => `  - links to [${l.kind}] ${l.title} — ${l.why || '(no reason given)'}`).join('\n')
}

// ── threads ──────────────────────────────────────────────────────────────────────

async function renderThreads(userId: string): Promise<{ md: string; status: SectionStatus }> {
  const admin = createAdminClient()
  const { data: threads, error } = await admin.from('daemon_threads')
    .select('id, topic, question, opened_by, status, opened_at, last_activity_at, closed_at, close_reason, working_state, open_question, reasoning')
    .eq('user_id', userId)
    .order('opened_at', { ascending: false }) // newest first: most useful reading order for a review
  if (error) throw new Error(`threads export read failed: ${error.message}`)
  if (!threads?.length) return { md: '(no threads yet)', status: 'no_data' }

  const ids = threads.map(t => t.id)
  const [messages, findings] = await Promise.all([
    admin.from('daemon_interaction_log')
      .select('thread_id, direction, call_type, content, reasoning, created_at')
      .in('thread_id', ids)
      .order('created_at', { ascending: true }),
    admin.from('daemon_thread_findings')
      .select('thread_id, query, why, results, consumed_at, consumed_by, created_at')
      .in('thread_id', ids)
      .order('created_at', { ascending: true }),
  ])
  if (messages.error) throw new Error(`thread messages export read failed: ${messages.error.message}`)
  if (findings.error) throw new Error(`thread findings export read failed: ${findings.error.message}`)

  const byThread = new Map<string, typeof messages.data>()
  for (const m of messages.data ?? []) byThread.set(m.thread_id, [...(byThread.get(m.thread_id) ?? []), m])
  const findingsByThread = new Map<string, typeof findings.data>()
  for (const f of findings.data ?? []) findingsByThread.set(f.thread_id, [...(findingsByThread.get(f.thread_id) ?? []), f])

  const blocks = threads.map(t => {
    const msgs = byThread.get(t.id) ?? []
    const fnds = findingsByThread.get(t.id) ?? []
    const lines = [
      heading(3, t.topic || '(untitled thread)'),
      `- opened by: ${t.opened_by === 'ai' ? 'daemon' : 'me'}`,
      `- status: ${t.status}${t.close_reason ? ` (${t.close_reason})` : ''}`,
      `- opened: ${fmt(t.opened_at)}`,
      `- last activity: ${fmt(t.last_activity_at)}`,
      ...(t.closed_at ? [`- closed: ${fmt(t.closed_at)}`] : []),
      ...(t.question ? [`- question when opened: ${t.question}`] : []),
      '',
      heading(4, 'Messages'),
      msgs.length
        ? msgs.map(m => `- [${fmt(m.created_at)}] ${m.direction === 'in' ? 'ME' : `DAEMON (${m.call_type})`}: ${m.content}${m.reasoning ? `\n  (reasoning, not shown to me at the time: ${m.reasoning})` : ''}`).join('\n')
        : '(no messages recorded)',
      ...(t.working_state || t.open_question || t.reasoning ? [
        '',
        heading(4, 'Scratchpad (as of the last turn)'),
        ...(t.working_state ? [`- working state: ${t.working_state}`] : []),
        ...(t.open_question ? [`- open question: ${t.open_question}`] : []),
        ...(t.reasoning ? [`- why this thread was opened: ${t.reasoning}`] : []),
      ] : []),
      ...(fnds.length ? [
        '',
        heading(4, 'Searches requested on this thread'),
        fnds.map(f => `- "${f.query}"${f.why ? ` (${f.why})` : ''} — ${Array.isArray(f.results) ? f.results.length : 0} result(s), ${f.consumed_at ? `delivered ${fmt(f.consumed_at)}` : 'not yet delivered'}`).join('\n'),
      ] : []),
    ]
    return lines.join('\n')
  })

  return { md: blocks.join('\n\n---\n\n'), status: 'included' }
}

// ── tasks & archive ──────────────────────────────────────────────────────────────

async function renderTasksAndArchive(userId: string): Promise<{ md: string; status: SectionStatus }> {
  const admin = createAdminClient()
  const [activeRes, archiveRes] = await Promise.all([
    admin.from('daemon_active').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
    admin.from('daemon_archive').select('*').eq('user_id', userId).order('archived_at', { ascending: true }),
  ])
  if (activeRes.error) throw new Error(`active export read failed: ${activeRes.error.message}`)
  if (archiveRes.error) throw new Error(`archive export read failed: ${archiveRes.error.message}`)
  const active = (activeRes.data ?? []) as ActiveItem[]
  const archive = (archiveRes.data ?? []) as ArchiveItem[]
  if (!active.length && !archive.length) return { md: '(nothing tracked yet)', status: 'no_data' }

  const stubs = await loadLinkStubs(userId, [...active.map(a => a.id), ...archive.map(a => a.id)])

  const activeMd = active.length
    ? active.map(a => [
      `- **${a.title}** (${a.type}, ${a.status})${a.deadline ? `, due ${fmt(a.deadline)}` : ''}`,
      `  tags: ${a.tags.length ? a.tags.join(', ') : '(none)'} — created ${fmt(a.created_at)}, last touched ${fmt(a.last_touched)}`,
      a.content ? `  ${a.content}` : '',
      renderLinks(stubs.get(a.id)),
    ].filter(Boolean).join('\n')).join('\n\n')
    : '(none currently active)'

  const archiveMd = archive.length
    ? archive.map(a => [
      `- **${a.title}** (${a.type})${a.outcome ? `, outcome: ${a.outcome}` : ''}`,
      `  archived ${fmt(a.archived_at)}, depth ${a.depth}${a.why_archived ? ` — ${a.why_archived}` : ''}`,
      a.content ? `  ${a.content}` : '',
      renderLinks(stubs.get(a.id)),
    ].filter(Boolean).join('\n')).join('\n\n')
    : '(nothing archived yet)'

  return { md: `${heading(3, 'Active')}\n\n${activeMd}\n\n${heading(3, 'Archive')}\n\n${archiveMd}`, status: 'included' }
}

// ── day logs ─────────────────────────────────────────────────────────────────────

// daemon_day_entries is never deleted or rotated (see lib/daemon/daylog.ts) — it's the
// full ground truth, so this reads it directly rather than reassembling R2's day-log
// family file by file.
async function renderDayLogs(userId: string): Promise<{ md: string; status: SectionStatus }> {
  const { data, error } = await createAdminClient()
    .from('daemon_day_entries')
    .select('*')
    .eq('user_id', userId)
    .order('entry_date', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw new Error(`day log export read failed: ${error.message}`)
  const entries = (data ?? []) as DayEntry[]
  if (!entries.length) return { md: '(no day log entries yet)', status: 'no_data' }

  const byDate = new Map<string, DayEntry[]>()
  for (const e of entries) byDate.set(e.entry_date, [...(byDate.get(e.entry_date) ?? []), e])

  const md = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, es]) => `${heading(3, date)}\n\n${renderDayEntries(es)}`)
    .join('\n\n')
  return { md, status: 'included' }
}

// ── reflections ──────────────────────────────────────────────────────────────────

// daemon_reflection_entries is an insert-only mirror of the R2 reflections/ archive
// (see lib/daemon/calls.ts recordReflectionEntry) — same content, no rotation, so this
// is read from the DB rather than parsed out of R2's monthly files.
async function renderReflections(userId: string): Promise<{ md: string; status: SectionStatus }> {
  const { data, error } = await createAdminClient()
    .from('daemon_reflection_entries')
    .select('entry_date, source, content, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`reflections export read failed: ${error.message}`)
  if (!data?.length) return { md: '(no reflections yet)', status: 'no_data' }

  const md = data
    .map(r => `${heading(3, `${r.entry_date} — ${r.source === 'meta' ? 'review' : 'nightly reflection'}`)}\n\n${r.content}`)
    .join('\n\n---\n\n')
  return { md, status: 'included' }
}

// ── operating notes ──────────────────────────────────────────────────────────────

async function renderOperatingNotes(userId: string): Promise<{ md: string; status: SectionStatus }> {
  const notes = await getRecentNotes(userId, 100_000)
  if (!notes.length) return { md: '(no operating notes yet)', status: 'no_data' }
  const md = [...notes].reverse() // getRecentNotes is newest-first; read the drift chronologically
    .map(n => `${heading(3, `v${n.version} — ${fmt(n.created_at)}`)}\n\n${n.content}`)
    .join('\n\n---\n\n')
  return { md, status: 'included' }
}

// ── goals (v8) ───────────────────────────────────────────────────────────────────

async function renderGoals(userId: string): Promise<{ md: string; status: SectionStatus }> {
  // Queried directly rather than through goals.ts's listGoals(), which deliberately
  // swallows a missing-table error into an empty array for its other callers (input,
  // heartbeat, reflection) — that would make "not built" indistinguishable from "no
  // goals yet" here.
  const { data, error } = await createAdminClient()
    .from('daemon_goals')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: true })
  if (error) {
    if (isMissingTable(error)) return { md: '', status: 'not_built' }
    throw new Error(`goals export read failed: ${error.message}`)
  }
  const goals = (data ?? []) as GoalRow[]
  if (!goals.length) return { md: '(no goals set yet)', status: 'no_data' }

  const stubs = await loadLinkStubs(userId, goals.map(g => g.id))
  const md = goals.map(g => [
    `- **${g.title}** (${g.status})`,
    g.why ? `  ${g.why}` : '',
    `  created ${fmt(g.created_at)}, updated ${fmt(g.updated_at)}`,
    renderLinks(stubs.get(g.id)),
  ].filter(Boolean).join('\n')).join('\n\n')
  return { md, status: 'included' }
}

// ── proposals ────────────────────────────────────────────────────────────────────

async function renderProposals(userId: string): Promise<{ md: string; status: SectionStatus }> {
  const proposals = await listProposals(userId)
  if (!proposals.length) return { md: '(no proposals yet)', status: 'no_data' }

  const byCycle = new Map<string, typeof proposals>()
  for (const p of proposals) byCycle.set(p.cycle_at, [...(byCycle.get(p.cycle_at) ?? []), p])

  const md = [...byCycle.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cycle, ps]) => [
      heading(3, `Review — ${fmt(cycle)}`),
      '',
      ps.map(p => [
        `- **${p.title}** (${p.category}, ${p.direction}) — ${p.verdict}${p.verdict_reason ? `: ${p.verdict_reason}` : ''}`,
        `  ${p.body}`,
      ].join('\n')).join('\n\n'),
    ].join('\n')).join('\n\n')
  return { md, status: 'included' }
}

// ── prompts (active versions only) ────────────────────────────────────────────────

async function renderPrompts(): Promise<{ md: string; status: SectionStatus }> {
  const rows = await Promise.all(PROMPT_KINDS.map(async kind => ({ kind, prompt: await getActivePrompt(kind) })))
  if (rows.every(r => !r.prompt)) return { md: '(no prompts published yet)', status: 'no_data' }
  const md = rows
    .map(({ kind, prompt }) => `${heading(3, `${kind}${prompt ? ` (v${prompt.version})` : ''}`)}\n\n${prompt ? prompt.content : '(no active version published)'}`)
    .join('\n\n---\n\n')
  return { md, status: 'included' }
}

// ── compose ──────────────────────────────────────────────────────────────────────

export async function buildExport(userId: string): Promise<{ markdown: string; manifest: Manifest }> {
  const sections: { title: string; result: { md: string; status: SectionStatus } }[] = [
    { title: 'Threads', result: await renderThreads(userId) },
    { title: 'Tasks & Archive', result: await renderTasksAndArchive(userId) },
    { title: 'Day Logs', result: await renderDayLogs(userId) },
    { title: 'Reflections', result: await renderReflections(userId) },
    { title: 'Operating Notes — version history', result: await renderOperatingNotes(userId) },
    { title: 'Goals', result: await renderGoals(userId) },
    { title: 'Proposals', result: await renderProposals(userId) },
    { title: 'Prompts — active versions only', result: await renderPrompts() },
  ]

  const manifest: Manifest = sections.map(s => ({ section: s.title, status: s.result.status }))
  const label: Record<SectionStatus, string> = {
    included: 'included',
    no_data: 'included section, no data yet',
    not_built: 'skipped — this part of the system has not been built yet',
  }

  const generatedAt = new Date().toISOString()
  const header = [
    `# Daemon Export — generated ${generatedAt}`,
    '',
    'Everything the daemon and I have written, exported for reading outside the console. Not a database dump — organized the way a person would read their own history.',
    '',
    heading(2, 'Contents of this export'),
    manifest.map(m => `- ${m.section}: ${label[m.status]}`).join('\n'),
    '',
    'Prompts below are the currently active versions only, not their full edit history — see Operating Notes above for the one section where drift over time is deliberately kept in full.',
  ].join('\n')

  const body = sections
    .filter(s => s.result.status !== 'not_built')
    .map(s => `${heading(2, s.title)}\n\n${s.result.md}`)
    .join('\n\n')

  return { markdown: `${header}\n\n---\n\n${body}\n`, manifest }
}
