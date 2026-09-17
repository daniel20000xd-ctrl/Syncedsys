import { getGoals } from '@/app/daemonActions'
import { GoalEditor } from '../_components/GoalEditor'
import { Empty, ErrorPanel, PageTitle, Panel } from '../_components/ui'

export default async function GoalsPage() {
  let goals: Awaited<ReturnType<typeof getGoals>>
  try {
    goals = await getGoals()
  } catch (e) {
    return <ErrorPanel error={e} />
  }

  return (
    <div>
      <PageTitle sub="The why behind the work. Yours to write — the daemon reads these on every input, heartbeat and reflection, links items to them, and may propose new ones, but never writes one on its own initiative.">
        Goals
      </PageTitle>

      {!goals.length && (
        <Panel className="mb-4">
          <Empty>No goals yet. Until there is one, a task&apos;s &quot;why&quot; only survives as long as someone keeps retyping it.</Empty>
        </Panel>
      )}

      <GoalEditor goals={goals} />

      <p className="text-[11px] text-zinc-600 mt-2">
        Nothing here is deleted: a goal that stops mattering becomes dormant, achieved or abandoned, and its links stay
        resolvable. The daemon can move a goal to dormant, achieved or abandoned only when you say so in a message,
        quoting your words — bringing one back to active is only possible here.
      </p>
    </div>
  )
}
