// Response contracts for the three call types. The JSON schemas go to Gemini as
// responseJsonSchema; the validators re-check every response, since a schema-invalid
// return is retried rather than trusted.

export type ItemType = 'task' | 'problem' | 'note'
export type ItemStatus = 'open' | 'in_progress' | 'done' | 'blocked'

export type ItemFields = Partial<{
  title: string
  content: string
  status: ItemStatus
  deadline: string | null
  tags: string[]
  type: ItemType
}>

export type InputAction =
  | { op: 'create'; type: ItemType; title: string; content: string; tags: string[]; deadline: string | null }
  | { op: 'update'; id: string; fields: ItemFields }
  | { op: 'archive'; id: string; outcome: string; why: string }
  | { op: 'calendar_write'; date: string; block: string }
  | ({ op: 'link' } & LinkSpec)
  | { op: 'verdict'; proposal_id: string; verdict: 'accepted' | 'rejected' | 'implemented'; reason: string; user_quote: string }
  | { op: 'search'; query: string; why: string }
  // Goals (daemon_v8.sql). Both carry a user_quote and are enforced in lib/daemon/goals.ts
  // exactly like verdict: dropped and logged unless the user said so in this message.
  | { op: 'goal_create'; title: string; why: string; user_quote: string }
  | { op: 'goal_status'; goal_id: string; status: 'dormant' | 'achieved' | 'abandoned'; user_quote: string }

// The thread scratchpad, same shape from input and heartbeat: what the daemon is working
// out on this thread, what it still doesn't know, and why it said what it said.
export type ThreadState = {
  working_state: string
  open_question: string | null
  reasoning: string
  referenced_active_ids: string[]
  referenced_archive_ids: string[]
}

export type LinkKindSpec = 'active' | 'archive' | 'goal'
export type LinkSpec = { from_kind: LinkKindSpec; from_id: string; to_kind: LinkKindSpec; to_id: string; why: string }

export type InputResponse = {
  reply: string
  actions: InputAction[]
  day_entry: string
  thread_status: 'answered' | 'still_open'
  expects_reply: boolean
  thread_topic: string | null
  thread: ThreadState
  next_wake_time: string | null
}

export type HeartbeatResponse = {
  should_ping: boolean
  message: string | null
  target_ids: string[]
  expects_reply: boolean
  // Ping into an existing open thread instead of opening a new one.
  thread_id: string | null
  thread: (ThreadState & { topic: string | null; question: string | null }) | null
  day_entry: string | null
  next_wake_time: string
  reasoning: string
}

export type MetaProposal = {
  category: 'prompt' | 'code' | 'scope' | 'schedule' | 'memory' | 'goal' | 'stop'
  direction: 'expand' | 'narrow' | 'neutral'
  title: string
  body: string
  evidence_paths: string[]
  supersedes: string | null
}

export type MetaResponse = {
  assessment: string
  proposals: MetaProposal[]
  reflection_entry: string
  message: string
}

export type ReflectionResponse = {
  promote: { archive_id: string; why_now: string }[]
  demote: { active_id: string; outcome: string; why: string }[]
  updates: { active_id: string; fields: ItemFields }[]
  links: LinkSpec[]
  operating_notes: string
  reflection_entry: string
  day_log_close: string
  calendar_roll: { date: string; block: string }
  tomorrow_plan: { date: string; block: string | null } | null
  thread_housekeeping: { thread_id: string; action: 'close' | 'keep'; why: string }[]
  next_wake_time: string
}

const TYPES = ['task', 'problem', 'note']
const STATUSES = ['open', 'in_progress', 'done', 'blocked']

const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) })
const nullableStr = (description?: string) => ({ type: ['string', 'null'], ...(description ? { description } : {}) })
const obj = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false })

// 'goal' is link-only — a goal can be pointed at, never created or edited through a link.
const KINDS = ['active', 'archive', 'goal']
// 'goal' (daemon_v8.sql): proposing a new goal is an ordinary inert proposal, since the
// model may not create one itself.
const CATEGORIES = ['prompt', 'code', 'scope', 'schedule', 'memory', 'goal', 'stop']
const DIRECTIONS = ['expand', 'narrow', 'neutral']
const VERDICTS = ['accepted', 'rejected', 'implemented']
const GOAL_STATUSES = ['dormant', 'achieved', 'abandoned']

const linkSchema = obj({
  from_kind: { type: 'string', enum: KINDS },
  from_id: str(),
  to_kind: { type: 'string', enum: KINDS },
  to_id: str(),
  why: str(),
})

const threadStateProps = {
  working_state: str('Your running notes on this thread, rewritten in full each turn: what we are figuring out, what you have learned, what you still need.'),
  open_question: nullableStr('What you are currently waiting to find out, or null.'),
  reasoning: str('Why you said or asked this. Logged, never shown to the user.'),
  referenced_active_ids: { type: 'array', items: str() },
  referenced_archive_ids: { type: 'array', items: str() },
}

const fieldsSchema = {
  type: 'object',
  description: 'Only the fields to change.',
  properties: {
    title: str(),
    content: str(),
    status: { type: 'string', enum: STATUSES },
    deadline: nullableStr('ISO-8601 or null to clear'),
    tags: { type: 'array', items: str() },
    type: { type: 'string', enum: TYPES },
  },
  additionalProperties: false,
}

// Flattened union: Gemini handles one object shape with an `op` discriminator more
// reliably than anyOf. Fields irrelevant to an op are null.
export const INPUT_SCHEMA = obj({
  reply: str('Message sent back to the user.'),
  actions: {
    type: 'array',
    items: obj({
      op: { type: 'string', enum: ['create', 'update', 'archive', 'calendar_write', 'link', 'verdict', 'search', 'goal_create', 'goal_status'] },
      id: nullableStr('update/archive: daemon_active id'),
      type: nullableStr('create: task | problem | note'),
      title: nullableStr(),
      content: nullableStr(),
      tags: { type: ['array', 'null'], items: str() },
      deadline: nullableStr('create: ISO-8601 or null'),
      fields: { ...fieldsSchema, type: ['object', 'null'] },
      outcome: nullableStr('archive'),
      why: nullableStr('archive / search / goal_create: why'),
      query: nullableStr('search: what to look for in older memory; results arrive on the next call in this thread'),
      date: nullableStr('calendar_write: YYYY-MM-DD'),
      block: nullableStr('calendar_write: markdown for that day'),
      from_kind: nullableStr('link: active | archive | goal'),
      from_id: nullableStr('link'),
      to_kind: nullableStr('link: active | archive | goal — link a task to the goal it serves; never duplicate the goal'),
      to_id: nullableStr('link'),
      proposal_id: nullableStr('verdict'),
      verdict: nullableStr('verdict: accepted | rejected | implemented — only when the user states it in this message'),
      reason: nullableStr('verdict'),
      user_quote: nullableStr("verdict / goal_create / goal_status: the user's words, copied exactly from their message in this call"),
      goal_id: nullableStr('goal_status: daemon_goals id'),
      status: nullableStr('goal_status: dormant | achieved | abandoned — only when the user says so in this message'),
    }, ['op']),
  },
  day_entry: str("One or two lines for today's day log."),
  thread_status: { type: 'string', enum: ['answered', 'still_open'] },
  expects_reply: { type: 'boolean' },
  thread_topic: nullableStr('Short topic for this thread, or null to keep the current one.'),
  thread: obj(threadStateProps),
  next_wake_time: nullableStr('ISO-8601, or null to leave unchanged'),
})

export const META_SCHEMA = obj({
  assessment: str('Markdown: how the week reads, grounded in the metrics.'),
  proposals: {
    type: 'array',
    items: obj({
      category: { type: 'string', enum: CATEGORIES },
      direction: { type: 'string', enum: DIRECTIONS },
      title: str('One line.'),
      body: str('Markdown: the argument, citing specific metric values.'),
      evidence_paths: {
        type: 'array',
        items: str('Dotted path into the metrics JSON, e.g. current.pings.reply_rate'),
        description: 'The metric values cited. Code copies the actual values at these paths.',
      },
      supersedes: nullableStr('id of an earlier proposal this replaces, or null'),
    }),
  },
  reflection_entry: str('Markdown: appended to the reflections archive.'),
  message: str('Short message for the user: the proposals in brief.'),
})

export const HEARTBEAT_SCHEMA = obj({
  should_ping: { type: 'boolean' },
  message: nullableStr(),
  target_ids: { type: 'array', items: str('daemon_active id being nudged') },
  expects_reply: { type: 'boolean' },
  thread_id: nullableStr('Ping into this existing open thread instead of opening a new one. Prefer this when the ping concerns something already under discussion.'),
  thread: {
    ...obj({
      topic: nullableStr('Required for a new thread; ignored when thread_id is set.'),
      question: nullableStr(),
      ...threadStateProps,
    }),
    type: ['object', 'null'],
    description: 'Required when should_ping.',
  },
  day_entry: nullableStr("One or two lines for today's day log, or null."),
  next_wake_time: str('ISO-8601'),
  reasoning: str('One line, logged, never sent.'),
})

export const REFLECTION_SCHEMA = obj({
  promote: { type: 'array', items: obj({ archive_id: str(), why_now: str() }) },
  demote: { type: 'array', items: obj({ active_id: str(), outcome: str(), why: str() }) },
  updates: { type: 'array', items: obj({ active_id: str(), fields: fieldsSchema }) },
  links: { type: 'array', items: linkSchema },
  operating_notes: str('Markdown: the FULL rewritten operating notes document.'),
  reflection_entry: str('Markdown: long-form introspection.'),
  day_log_close: str('Markdown: the day, assembled.'),
  calendar_roll: obj({ date: str('YYYY-MM-DD'), block: str('Markdown: planned vs happened.') }),
  tomorrow_plan: { ...obj({ date: str('YYYY-MM-DD'), block: nullableStr('Markdown, or null') }), type: ['object', 'null'] },
  thread_housekeeping: {
    type: 'array',
    items: obj({ thread_id: str(), action: { type: 'string', enum: ['close', 'keep'] }, why: str() }),
  },
  next_wake_time: str('ISO-8601'),
})

class Invalid extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isIso = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && isIso(v)

function need<T>(ok: boolean, what: string, v: T): T {
  if (!ok) throw new Invalid(what)
  return v
}
const s = (v: unknown, what: string) => need(typeof v === 'string', `${what} must be a string`, v as string)
const sOrNull = (v: unknown, what: string) => need(v === null || v === undefined || typeof v === 'string', `${what} must be string|null`, (v ?? null) as string | null)
const isoOrNull = (v: unknown, what: string) => need(v === null || v === undefined || v === '' || isIso(v), `${what} must be ISO-8601|null`, (v || null) as string | null)
const strArr = (v: unknown, what: string) => need(Array.isArray(v) && v.every(x => typeof x === 'string'), `${what} must be string[]`, v as string[])
const idArr = (v: unknown, what: string) => (v == null ? [] : strArr(v, what))
const arr = (v: unknown, what: string) => need(Array.isArray(v), `${what} must be an array`, v as unknown[])

function threadState(v: unknown, what: string): ThreadState {
  need(isObj(v), `${what} must be an object`, v)
  const t = v as Record<string, unknown>
  return {
    working_state: s(t.working_state, `${what}.working_state`),
    open_question: sOrNull(t.open_question, `${what}.open_question`),
    reasoning: sOrNull(t.reasoning, `${what}.reasoning`) ?? '',
    referenced_active_ids: idArr(t.referenced_active_ids, `${what}.referenced_active_ids`),
    referenced_archive_ids: idArr(t.referenced_archive_ids, `${what}.referenced_archive_ids`),
  }
}

function link(v: unknown, what: string): LinkSpec {
  need(isObj(v), `${what} must be an object`, v)
  const x = v as Record<string, unknown>
  return {
    from_kind: need(KINDS.includes(x.from_kind as string), `${what}.from_kind invalid`, x.from_kind as LinkSpec['from_kind']),
    from_id: s(x.from_id, `${what}.from_id`),
    to_kind: need(KINDS.includes(x.to_kind as string), `${what}.to_kind invalid`, x.to_kind as LinkSpec['to_kind']),
    to_id: s(x.to_id, `${what}.to_id`),
    why: sOrNull(x.why, `${what}.why`) ?? '',
  }
}

function fields(v: unknown, what: string): ItemFields {
  need(isObj(v), `${what} must be an object`, v)
  const f = v as Record<string, unknown>
  const out: ItemFields = {}
  if (f.title != null) out.title = s(f.title, `${what}.title`)
  if (f.content != null) out.content = s(f.content, `${what}.content`)
  if (f.status != null) out.status = need(STATUSES.includes(f.status as string), `${what}.status invalid`, f.status as ItemStatus)
  if ('deadline' in f) out.deadline = isoOrNull(f.deadline, `${what}.deadline`)
  if (f.tags != null) out.tags = strArr(f.tags, `${what}.tags`)
  if (f.type != null) out.type = need(TYPES.includes(f.type as string), `${what}.type invalid`, f.type as ItemType)
  return out
}

export function validateInput(v: unknown): InputResponse {
  need(isObj(v), 'response must be an object', v)
  const r = v as Record<string, unknown>
  const actions = arr(r.actions, 'actions').map((a, i): InputAction => {
    const what = `actions[${i}]`
    need(isObj(a), `${what} must be an object`, a)
    const x = a as Record<string, unknown>
    switch (x.op) {
      case 'create':
        return {
          op: 'create',
          type: need(TYPES.includes(x.type as string), `${what}.type invalid`, x.type as ItemType),
          title: need(typeof x.title === 'string' && x.title.trim() !== '', `${what}.title required`, x.title as string),
          content: (sOrNull(x.content, `${what}.content`) ?? ''),
          tags: x.tags == null ? [] : strArr(x.tags, `${what}.tags`),
          deadline: isoOrNull(x.deadline, `${what}.deadline`),
        }
      case 'update':
        return { op: 'update', id: s(x.id, `${what}.id`), fields: fields(x.fields, `${what}.fields`) }
      case 'archive':
        return { op: 'archive', id: s(x.id, `${what}.id`), outcome: sOrNull(x.outcome, `${what}.outcome`) ?? '', why: sOrNull(x.why, `${what}.why`) ?? '' }
      case 'calendar_write':
        return {
          op: 'calendar_write',
          date: need(isDay(x.date), `${what}.date must be YYYY-MM-DD`, x.date as string),
          block: s(x.block, `${what}.block`),
        }
      case 'link':
        return { op: 'link', ...link(x, what) }
      case 'verdict':
        return {
          op: 'verdict',
          proposal_id: s(x.proposal_id, `${what}.proposal_id`),
          verdict: need(VERDICTS.includes(x.verdict as string), `${what}.verdict invalid`, x.verdict as 'accepted' | 'rejected' | 'implemented'),
          reason: sOrNull(x.reason, `${what}.reason`) ?? '',
          user_quote: sOrNull(x.user_quote, `${what}.user_quote`) ?? '',
        }
      case 'search':
        return {
          op: 'search',
          query: need(typeof x.query === 'string' && x.query.trim() !== '', `${what}.query required`, x.query as string),
          why: sOrNull(x.why, `${what}.why`) ?? '',
        }
      // Shape-checked here only; whether the user actually asked for it is decided in
      // lib/daemon/goals.ts, against the messages this call is answering.
      case 'goal_create':
        return {
          op: 'goal_create',
          title: need(typeof x.title === 'string' && x.title.trim() !== '', `${what}.title required`, x.title as string),
          why: sOrNull(x.why, `${what}.why`) ?? '',
          user_quote: sOrNull(x.user_quote, `${what}.user_quote`) ?? '',
        }
      case 'goal_status':
        return {
          op: 'goal_status',
          goal_id: s(x.goal_id, `${what}.goal_id`),
          status: need(GOAL_STATUSES.includes(x.status as string), `${what}.status invalid`, x.status as 'dormant' | 'achieved' | 'abandoned'),
          user_quote: sOrNull(x.user_quote, `${what}.user_quote`) ?? '',
        }
      default:
        throw new Invalid(`${what}.op invalid`)
    }
  })
  return {
    reply: s(r.reply, 'reply'),
    actions,
    day_entry: s(r.day_entry, 'day_entry'),
    thread_status: need(r.thread_status === 'answered' || r.thread_status === 'still_open', 'thread_status invalid', r.thread_status as InputResponse['thread_status']),
    expects_reply: r.expects_reply === true,
    thread_topic: sOrNull(r.thread_topic, 'thread_topic'),
    thread: threadState(r.thread, 'thread'),
    next_wake_time: isoOrNull(r.next_wake_time, 'next_wake_time'),
  }
}

export function validateHeartbeat(v: unknown): HeartbeatResponse {
  need(isObj(v), 'response must be an object', v)
  const r = v as Record<string, unknown>
  const should_ping = need(typeof r.should_ping === 'boolean', 'should_ping must be boolean', r.should_ping as boolean)
  const message = sOrNull(r.message, 'message')
  need(!should_ping || !!message?.trim(), 'message required when should_ping', null)
  const thread_id = sOrNull(r.thread_id, 'thread_id')
  let thread: HeartbeatResponse['thread'] = null
  if (isObj(r.thread)) {
    thread = {
      ...threadState(r.thread, 'thread'),
      topic: sOrNull(r.thread.topic, 'thread.topic'),
      question: sOrNull(r.thread.question, 'thread.question'),
    }
  }
  need(!should_ping || thread !== null, 'thread required when should_ping', null)
  need(!should_ping || !!thread_id || !!thread?.topic?.trim(), 'thread.topic required when opening a new thread', null)
  return {
    should_ping,
    message,
    target_ids: idArr(r.target_ids, 'target_ids'),
    expects_reply: r.expects_reply === true,
    thread_id,
    thread,
    day_entry: sOrNull(r.day_entry, 'day_entry'),
    next_wake_time: need(isIso(r.next_wake_time), 'next_wake_time must be ISO-8601', r.next_wake_time as string),
    reasoning: typeof r.reasoning === 'string' ? r.reasoning : '',
  }
}

export function validateMeta(v: unknown): MetaResponse {
  need(isObj(v), 'response must be an object', v)
  const r = v as Record<string, unknown>
  return {
    assessment: s(r.assessment, 'assessment'),
    proposals: arr(r.proposals, 'proposals').map((p, i) => {
      const what = `proposals[${i}]`
      need(isObj(p), `${what} must be an object`, p)
      const x = p as Record<string, unknown>
      return {
        category: need(CATEGORIES.includes(x.category as string), `${what}.category invalid`, x.category as MetaProposal['category']),
        direction: need(DIRECTIONS.includes(x.direction as string), `${what}.direction invalid`, x.direction as MetaProposal['direction']),
        title: need(typeof x.title === 'string' && x.title.trim() !== '', `${what}.title required`, x.title as string),
        body: s(x.body, `${what}.body`),
        evidence_paths: idArr(x.evidence_paths, `${what}.evidence_paths`),
        supersedes: sOrNull(x.supersedes, `${what}.supersedes`),
      }
    }),
    reflection_entry: s(r.reflection_entry, 'reflection_entry'),
    message: need(typeof r.message === 'string' && r.message.trim() !== '', 'message required', r.message as string),
  }
}

export function validateReflection(v: unknown): ReflectionResponse {
  need(isObj(v), 'response must be an object', v)
  const r = v as Record<string, unknown>
  const cal = r.calendar_roll as Record<string, unknown>
  const plan = r.tomorrow_plan as Record<string, unknown> | null | undefined
  need(isObj(cal), 'calendar_roll must be an object', cal)
  need(plan == null || isObj(plan), 'tomorrow_plan must be an object or null', plan)
  return {
    promote: arr(r.promote, 'promote').map((p, i) => {
      const x = p as Record<string, unknown>
      need(isObj(p), `promote[${i}] must be an object`, p)
      return { archive_id: s(x.archive_id, `promote[${i}].archive_id`), why_now: sOrNull(x.why_now, 'why_now') ?? '' }
    }),
    demote: arr(r.demote, 'demote').map((d, i) => {
      const x = d as Record<string, unknown>
      need(isObj(d), `demote[${i}] must be an object`, d)
      return { active_id: s(x.active_id, `demote[${i}].active_id`), outcome: sOrNull(x.outcome, 'outcome') ?? '', why: sOrNull(x.why, 'why') ?? '' }
    }),
    updates: arr(r.updates, 'updates').map((u, i) => {
      const x = u as Record<string, unknown>
      need(isObj(u), `updates[${i}] must be an object`, u)
      return { active_id: s(x.active_id, `updates[${i}].active_id`), fields: fields(x.fields, `updates[${i}].fields`) }
    }),
    links: (r.links == null ? [] : arr(r.links, 'links')).map((l, i) => link(l, `links[${i}]`)),
    operating_notes: need(typeof r.operating_notes === 'string' && r.operating_notes.trim() !== '', 'operating_notes required', r.operating_notes as string),
    reflection_entry: s(r.reflection_entry, 'reflection_entry'),
    day_log_close: s(r.day_log_close, 'day_log_close'),
    calendar_roll: { date: need(isDay(cal.date), 'calendar_roll.date must be YYYY-MM-DD', cal.date as string), block: s(cal.block, 'calendar_roll.block') },
    tomorrow_plan: plan == null ? null : {
      date: need(isDay(plan.date), 'tomorrow_plan.date must be YYYY-MM-DD', plan.date as string),
      block: sOrNull(plan.block, 'tomorrow_plan.block'),
    },
    thread_housekeeping: (r.thread_housekeeping == null ? [] : arr(r.thread_housekeeping, 'thread_housekeeping')).map((h, i) => {
      need(isObj(h), `thread_housekeeping[${i}] must be an object`, h)
      const x = h as Record<string, unknown>
      return {
        thread_id: s(x.thread_id, `thread_housekeeping[${i}].thread_id`),
        action: need(x.action === 'close' || x.action === 'keep', `thread_housekeeping[${i}].action invalid`, x.action as 'close' | 'keep'),
        why: sOrNull(x.why, 'why') ?? '',
      }
    }),
    next_wake_time: need(isIso(r.next_wake_time), 'next_wake_time must be ISO-8601', r.next_wake_time as string),
  }
}

export { Invalid as SchemaInvalidError }
