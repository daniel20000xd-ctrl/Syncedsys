'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createGoal, setGoalStatus, updateGoal } from '@/app/daemonActions'
import type { GoalRow, GoalStatus } from '@/lib/daemon/goals'
import type { LinkStub } from '@/lib/daemon/links'
import { Badge, fmtTime, Panel, type Tone } from './ui'

type Goal = GoalRow & { links: LinkStub[] }

const btn = 'px-2.5 py-1 rounded border text-xs font-mono disabled:opacity-40'
const input = 'bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs w-full'

const STATUSES: GoalStatus[] = ['active', 'dormant', 'achieved', 'abandoned']
const statusTone = (s: string): Tone =>
  s === 'active' ? 'green' : s === 'dormant' ? 'amber' : s === 'achieved' ? 'violet' : 'zinc'

function useSaver() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [status, setStatus] = useState<string | null>(null)
  const run = (fn: () => Promise<void>, done: string) => start(async () => {
    setStatus(null)
    try {
      await fn()
      setStatus(done)
      router.refresh()
    } catch (e) {
      setStatus(`error: ${(e as Error).message}`)
    }
  })
  return { pending, status, run }
}

function StatusLine({ status }: { status: string | null }) {
  if (!status) return null
  return <div className={`text-[11px] mt-1 font-mono ${status.startsWith('error') ? 'text-red-400' : 'text-emerald-400'}`}>{status}</div>
}

function GoalCard({ goal }: { goal: Goal }) {
  const [title, setTitle] = useState(goal.title)
  const [why, setWhy] = useState(goal.why)
  const { pending, status, run } = useSaver()
  const changed = title !== goal.title || why !== goal.why

  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-1.5 normal-case tracking-normal">
          <Badge tone={statusTone(goal.status)}>{goal.status}</Badge>
          <span className="text-zinc-100 text-[13px]">{goal.title}</span>
        </span>
      }
      right={`updated ${fmtTime(goal.updated_at)}`}
    >
      <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
        <div className="min-w-0 space-y-2">
          <input value={title} onChange={e => setTitle(e.target.value)} className={input} />
          <textarea
            value={why} onChange={e => setWhy(e.target.value)} rows={4}
            placeholder="Why this matters — the part a task's content loses the moment it's archived."
            className={`${input} font-sans leading-relaxed`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={`${btn} border-emerald-700 text-emerald-300 hover:bg-emerald-950`}
              disabled={pending || !changed || !title.trim()}
              onClick={() => run(() => updateGoal(goal.id, title, why), 'saved')}
            >
              save
            </button>
            <span className="text-zinc-600 text-[11px]">status:</span>
            {STATUSES.filter(s => s !== goal.status).map(s => (
              <button
                key={s} className={`${btn} border-zinc-700 text-zinc-400 hover:bg-zinc-800`} disabled={pending}
                onClick={() => run(() => setGoalStatus(goal.id, s), `set to ${s}`)}
              >
                {s}
              </button>
            ))}
          </div>
          <StatusLine status={status} />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">linked items ({goal.links.length})</div>
          {goal.links.length ? (
            <ul className="space-y-1 text-[11px]">
              {goal.links.map(l => (
                <li key={`${l.kind}-${l.id}`} className="text-zinc-400">
                  <Badge>{l.kind}</Badge> <span className="text-zinc-200">{l.title}</span>
                  {l.why && <span className="text-zinc-500"> — {l.why}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-zinc-600 italic">Nothing links here yet. The daemon links items to goals itself; you can also tell it to.</p>
          )}
          <div className="text-[10px] text-zinc-600 mt-2 font-mono">created {fmtTime(goal.created_at)}</div>
        </div>
      </div>
    </Panel>
  )
}

function NewGoal() {
  const [title, setTitle] = useState('')
  const [why, setWhy] = useState('')
  const { pending, status, run } = useSaver()

  const create = () => run(async () => {
    await createGoal(title, why)
    setTitle('')
    setWhy('')
  }, 'goal created')

  return (
    <Panel title="New goal" className="mb-4">
      <div className="space-y-2">
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="title" className={input} />
        <textarea
          value={why} onChange={e => setWhy(e.target.value)} rows={3}
          placeholder="Why this matters, in your own words. This is what gets read back to you when something is rescheduled."
          className={`${input} font-sans leading-relaxed`}
        />
        <button
          className={`${btn} border-emerald-700 text-emerald-300 hover:bg-emerald-950`}
          disabled={pending || !title.trim()}
          onClick={create}
        >
          create goal
        </button>
        <StatusLine status={status} />
      </div>
    </Panel>
  )
}

export function GoalEditor({ goals }: { goals: Goal[] }) {
  const byStatus = (s: GoalStatus) => goals.filter(g => g.status === s)
  return (
    <div>
      <NewGoal />
      {STATUSES.map(s => {
        const group = byStatus(s)
        if (!group.length) return null
        return (
          <section key={s} className="mb-4">
            <h2 className="text-[11px] uppercase tracking-wider text-zinc-400 mb-2">{s} · {group.length}</h2>
            <div className="space-y-3">{group.map(g => <GoalCard key={g.id} goal={g} />)}</div>
          </section>
        )
      })}
    </div>
  )
}
