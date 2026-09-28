import { ExportButton } from '../_components/ExportButton'
import { PageTitle, Panel } from '../_components/ui'

export default function ExportPage() {
  return (
    <div>
      <PageTitle sub="Every thread, task, archived item, day log, reflection, operating-notes version, goal, proposal and active prompt, as one readable markdown file — not a database dump, and not a backup. Read-only: this changes nothing.">
        Export
      </PageTitle>

      <Panel title="Full export" right="on demand, not scheduled">
        <ExportButton />
        <p className="text-[11px] text-zinc-600 mt-3">
          Threads are newest first; everything else reads chronologically, oldest first. Prompts include only the
          currently active version of each kind, not their edit history — that drift is already fully covered by the
          operating-notes section. Any part of the system that hasn&apos;t been built yet (its table doesn&apos;t
          exist) is left out of the file entirely and named as such at the top, so a missing section reads as
          &quot;not built&quot; rather than &quot;empty.&quot; This produces something to read, not something the
          daemon can be restored from — there is no import path.
        </p>
      </Panel>
    </div>
  )
}
