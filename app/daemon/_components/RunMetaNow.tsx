'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { triggerMetaManual } from '@/app/daemonActions'
import type { ProposalRow } from '@/lib/daemon/proposals'
import { ProposalCard } from './ProposalCard'
import { fmtAgo, fmtTime, Md, Panel } from './ui'

type Status = { lastMetaAt: string | null; minGapHours: number }
type Result = { assessment: string; message: string; newProposals: ProposalRow[] }

const btn = 'px-2.5 py-1 rounded border text-xs font-mono disabled:opacity-40'

// "Run meta now" — production-safe, always available to an admin, distinct from the
// dev-only debug trigger on Overview. force:true only bypasses the minimum-gap check;
// the lock, budget check and proposal-writing path are unchanged (see
// app/api/daemon/meta/manual/route.ts and lib/daemon/jobs.ts metaManualJob).
export function RunMetaNow({ status }: { status: Status }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [confirmForce, setConfirmForce] = useState<{ lastRunAt: string; retryAfter: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  const run = (force: boolean) => start(async () => {
    setError(null)
    setConfirmForce(null)
    try {
      const { status: httpStatus, body } = await triggerMetaManual(force)
      if (httpStatus === 409 && typeof body.last_run_at === 'string' && typeof body.retry_after === 'string') {
        setConfirmForce({ lastRunAt: body.last_run_at, retryAfter: body.retry_after })
        return
      }
      if (httpStatus === 409) {
        setError('another call holds the lock right now — try again shortly')
        return
      }
      if (httpStatus === 200 && body.skipped) {
        setError(`skipped: ${body.skipped}`)
        return
      }
      if (httpStatus !== 200) {
        setError(typeof body.error === 'string' ? body.error : `HTTP ${httpStatus}`)
        return
      }
      setResult({
        assessment: typeof body.assessment === 'string' ? body.assessment : '',
        message: typeof body.message === 'string' ? body.message : '',
        newProposals: Array.isArray(body.new_proposals) ? (body.new_proposals as ProposalRow[]) : [],
      })
      router.refresh()
    } catch (e) {
      setError((e as Error).message)
    }
  })

  return (
    <Panel
      title="Run meta now"
      right={status.lastMetaAt ? `last run ${fmtAgo(status.lastMetaAt)} (${fmtTime(status.lastMetaAt)})` : 'never run'}
      className="mb-4"
    >
      {!confirmForce ? (
        <button disabled={pending} className={`${btn} border-violet-700 text-violet-300 hover:bg-violet-950`} onClick={() => run(false)}>
          {pending ? 'running… (this is a real model call, give it a moment)' : 'run meta now'}
        </button>
      ) : (
        <div className="rounded border border-amber-700 bg-amber-950/40 p-2 space-y-1.5">
          <p className="text-[12px] text-amber-300">
            Meta last ran {fmtAgo(confirmForce.lastRunAt)} ({fmtTime(confirmForce.lastRunAt)}) — under the {status.minGapHours}h minimum gap, so
            it would be reasoning over almost the same data. Run anyway?
          </p>
          <div className="flex gap-2">
            <button disabled={pending} className={`${btn} border-amber-600 text-amber-200 bg-amber-950`} onClick={() => run(true)}>
              {pending ? 'running…' : 'run anyway'}
            </button>
            <button className={`${btn} border-zinc-700 text-zinc-400`} onClick={() => setConfirmForce(null)}>cancel</button>
          </div>
        </div>
      )}
      {error && <p className="text-[11px] text-red-400 font-mono mt-2">{error}</p>}

      {result && (
        <div className="mt-4 space-y-3 border-t border-zinc-800 pt-3">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">assessment</div>
            <Md>{result.assessment || '(empty)'}</Md>
          </div>
          {result.message && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">pushed as a message</div>
              <p className="text-[13px] text-zinc-200">{result.message}</p>
            </div>
          )}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
              {result.newProposals.length} new proposal{result.newProposals.length === 1 ? '' : 's'}
            </div>
            {result.newProposals.length ? (
              <div className="space-y-2">{result.newProposals.map(p => <ProposalCard key={p.id} proposal={p} />)}</div>
            ) : (
              <p className="text-xs text-zinc-600 italic">None this time.</p>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}
