import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isAdminEmail } from '@/lib/admin'
import { metaManualJob } from '@/lib/daemon/jobs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// On-demand ("run meta now") trigger — a real, production-safe route, not the dev-only
// debug trigger. Auth is the caller's Supabase session, the same isAdminEmail check as
// every /daemon/* console page — never CRON_SECRET, since this is pressed from an
// authenticated browser, not called by a cron.
//
// Body: { "force": boolean } — force only bypasses the minimum-gap check (see
// lib/daemon/jobs.ts metaManualJob); the lock, the budget check and proposal handling
// are identical to the scheduled run regardless of force.
export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'forbidden' }, { status: 403 })

  const requestBody = await req.json().catch(() => ({}))
  const force = requestBody?.force === true
  const { status, body } = await metaManualJob({ force })
  return NextResponse.json(body, { status })
}
