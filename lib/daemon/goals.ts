import { createAdminClient } from '@/lib/supabase/admin'
import { recordWarning } from './usage'
import { UUID } from './threads'

// The "why" branch (daemon_v8.sql). Few rows, rarely changed, loaded into every input,
// heartbeat and reflection call so the motivation behind a task is in front of the model
// at the moment it's explaining a reschedule — not fetched specially, and not dependent
// on someone having typed it into a task's content that day.
//
// Goals are the operator's to author, like the human-limits part of the system prompt.
// This module holds the daemon's only two write paths to daemon_goals, and both are
// gated the way daemon_proposals verdicts are (see proposals.ts applyVerdict): the model
// must quote the user's own words from the message it is answering, the quote must
// actually appear there, and it must read as that instruction. Anything else is dropped
// and logged to the usage ledger. There is deliberately no path here that creates or
// changes a goal from the model's own reading of a situation.
//
// The console's write path (app/daemonActions.ts) is separate and shares no function
// with this file — a human edit goes through isAdminEmail, a model op goes through the
// quote gate, and neither reaches the other's writer.

export type GoalStatus = 'active' | 'dormant' | 'achieved' | 'abandoned'

export type GoalRow = {
  id: string
  user_id: string
  title: string
  why: string
  status: GoalStatus
  created_at: string
  updated_at: string
}

// The model may move a goal out of the way, never (re)declare one active — bringing a
// goal back is an operator edit in the console.
export type GoalCreateAction = { title: string; why: string; user_quote: string }
export type GoalStatusAction = { goal_id: string; status: 'dormant' | 'achieved' | 'abandoned'; user_quote: string }

const isMissingTable = (err: { code?: string; message?: string }) =>
  /does not exist|could not find|PGRST205/i.test(`${err.code} ${err.message}`)

export async function listGoals(userId: string, opts: { statuses?: GoalStatus[] } = {}): Promise<GoalRow[]> {
  let q = createAdminClient().from('daemon_goals').select('*').eq('user_id', userId)
  if (opts.statuses) q = q.in('status', opts.statuses)
  const { data, error } = await q.order('updated_at', { ascending: true })
  if (error) {
    // daemon_v8.sql not applied yet: no goals rather than a crashed call.
    if (isMissingTable(error)) return []
    throw new Error(`goals read failed: ${error.message}`)
  }
  return (data ?? []) as GoalRow[]
}

export const getActiveGoals = (userId: string): Promise<GoalRow[]> => listGoals(userId, { statuses: ['active'] })

// One line each, with the id so a link op can point at one. If this ever needs
// compressing, that's a sign some of these should be dormant.
export function renderGoals(goals: GoalRow[]): string {
  if (!goals.length) return '(none set)'
  return goals.map(g => `[goal ${g.id}] ${g.title} — ${g.why}`).join('\n')
}

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

// Deliberately narrow. "I want to get fit" is a note or a task; it becomes a goal when
// the user says the word. Swedish included because the daemon is spoken to in both.
const DECLARES_GOAL = /\b(goal|goals|mål|målet|livsmål)\b/i

const STATUS_WORDS: Record<GoalStatusAction['status'], RegExp> = {
  dormant: /\b(dormant|pause|paused|park|parked|shelve|shelved|on hold|set aside|back burner|vilande|pausa|pausad)\b/i,
  achieved: /\b(achieved|accomplished|reached|done|complete|completed|got there|uppnått|uppnådd|klar|klart)\b/i,
  abandoned: /\b(abandon|abandoned|drop|dropped|dropping|give up|giving up|gave up|not doing|no longer|skippa|skippar|lägg ner|lagt ner)\b/i,
}

// Shared gate: the quote must be the user's, from this call's own messages, and must
// read as the instruction being claimed.
function quoteGate(userMessages: string[], userQuote: string, expresses: RegExp): string | null {
  const quote = normalize(userQuote ?? '')
  if (quote.length < 2) return 'no user quote'
  if (!userMessages.some(m => normalize(m).includes(quote))) return 'quote not found in the user message'
  if (!expresses.test(quote)) return 'quote does not state this'
  return null
}

export async function applyGoalCreate(userId: string, action: GoalCreateAction, userMessages: string[]): Promise<boolean> {
  const drop = async (why: string) => {
    await recordWarning(userId, 'input', `dropped goal_create op (${why}): ${JSON.stringify(action)}`)
    return false
  }
  const title = action.title?.trim() ?? ''
  if (!title) return drop('no title')
  const bad = quoteGate(userMessages, action.user_quote, DECLARES_GOAL)
  if (bad) return drop(bad)

  const { error } = await createAdminClient().from('daemon_goals')
    .insert({ user_id: userId, title, why: action.why?.trim() ?? '' })
  if (error) return drop(`insert failed: ${error.message}`)
  return true
}

export async function applyGoalStatus(userId: string, action: GoalStatusAction, userMessages: string[]): Promise<boolean> {
  const drop = async (why: string) => {
    await recordWarning(userId, 'input', `dropped goal_status op (${why}): ${JSON.stringify(action)}`)
    return false
  }
  if (!UUID.test(action.goal_id)) return drop('invalid goal id')
  const words = STATUS_WORDS[action.status]
  if (!words) return drop('invalid status')
  const bad = quoteGate(userMessages, action.user_quote, words)
  if (bad) return drop(bad)

  const { data, error } = await createAdminClient().from('daemon_goals')
    .update({ status: action.status, updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('id', action.goal_id)
    .select('id')
  if (error) return drop(`update failed: ${error.message}`)
  if (!data?.length) return drop('unknown goal')
  return true
}
