import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isAdminEmail } from '@/lib/admin'
import { getDaemonUserId } from '@/lib/daemon/state'
import { buildExport } from '@/lib/daemon/export'
import { localDate } from '@/lib/daemon/time'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Full personal-data export — session auth like every other /daemon/* console route,
// never CRON_SECRET, since this is pressed from an authenticated browser. Read-only:
// see lib/daemon/export.ts for what it pulls and why nothing here is a new write path.
export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'forbidden' }, { status: 403 })

  const userId = await getDaemonUserId()
  const { markdown } = await buildExport(userId)

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="daemon-export-${localDate()}.md"`,
    },
  })
}
