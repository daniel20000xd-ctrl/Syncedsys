import type { ProposalRow } from '@/lib/daemon/proposals'
import { VerdictForm } from './VerdictForm'
import { Badge, directionTone, fmtTime, Json, Md, Panel, verdictTone } from './ui'

// Shared by /daemon/proposals (the full list) and the inline "run meta now" result on
// that same page, so a proposal renders identically wherever it's shown.
export function ProposalCard({ proposal: p }: { proposal: ProposalRow }) {
  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-1.5 normal-case tracking-normal">
          <Badge tone={directionTone(p.direction)}>{p.direction}</Badge>
          <Badge>{p.category}</Badge>
          <Badge tone={verdictTone(p.verdict)}>{p.verdict}</Badge>
          {p.trigger === 'manual' && <Badge tone="violet">on-demand</Badge>}
          <span className="text-zinc-100 text-[13px]">{p.title}</span>
        </span>
      }
      right={fmtTime(p.created_at)}
    >
      <div className="grid gap-3 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          <Md>{p.body}</Md>
          {p.supersedes && <p className="text-[11px] text-zinc-500 mt-1">supersedes <span className="font-mono">{p.supersedes}</span></p>}
          {p.verdict !== 'open' && (
            <p className="text-[12px] text-zinc-400 mt-2 border-t border-zinc-800 pt-2">
              <Badge tone={verdictTone(p.verdict)}>{p.verdict}</Badge> {fmtTime(p.verdict_at)} — {p.verdict_reason ?? '(no reason)'}
            </p>
          )}
          {p.verdict !== 'superseded' && <VerdictForm proposalId={p.id} current={p.verdict} />}
        </div>
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">evidence (copied from metrics by code)</div>
          <Json value={p.evidence} />
        </div>
      </div>
    </Panel>
  )
}
