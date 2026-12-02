'use client'

import { useEffect, useState } from 'react'

const STORAGE_KEY = 'syncedsys-admin-notes'
const OLD_TODOS_KEY = 'syncedsys-admin-todos'

const QUADRANTS = [
  { title: 'Do first', label: 'Urgent and important', tone: 'bg-red-50 border-red-200' },
  { title: 'Schedule', label: 'Important, not urgent', tone: 'bg-blue-50 border-blue-200' },
  { title: 'Delegate', label: 'Urgent, not important', tone: 'bg-amber-50 border-amber-200' },
  { title: 'Later', label: 'Not urgent, not important', tone: 'bg-gray-100 border-gray-300' },
]

type OldList = { name: string; items: { text: string; done: boolean }[] }

function oldTodosAsText(): string {
  try {
    const lists: OldList[] = JSON.parse(window.localStorage.getItem(OLD_TODOS_KEY) ?? '[]')
    return lists
      .filter(l => l.items.length)
      .map(l => [l.name, ...l.items.map(i => `- [${i.done ? 'x' : ' '}] ${i.text}`)].join('\n'))
      .join('\n\n')
  } catch {
    return ''
  }
}

function loadNotes(): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (Array.isArray(saved) && saved.length === 4) return saved.map(String)
  } catch {}
  return [oldTodosAsText(), '', '', '']
}

export default function NoteMatrix() {
  const [notes, setNotes] = useState<string[] | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)

  // localStorage only exists in the browser, so notes load after mount.
  useEffect(() => setNotes(loadNotes()), [])

  // Saving on edit rather than in an effect means a failed or partial load never overwrites storage.
  function update(index: number, text: string) {
    if (!notes) return
    const next = notes.map((n, i) => (i === index ? text : n))
    setNotes(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      setSaveFailed(false)
    } catch {
      setSaveFailed(true)
    }
  }

  if (!notes) return null

  return (
    <>
      {saveFailed && (
        <p className="text-sm text-red-600 text-center mb-2">Notes are not being saved: browser storage is unavailable.</p>
      )}
      <div className="grid h-full w-full grid-cols-[auto_1fr_1fr] grid-rows-[auto_1fr_1fr] gap-2 sm:gap-3">
        <div />
        <AxisLabel>Urgent</AxisLabel>
        <AxisLabel>Not urgent</AxisLabel>
        {QUADRANTS.map((q, index) => (
          <div key={q.title} className="contents">
            {index % 2 === 0 && <AxisLabel vertical>{index === 0 ? 'Important' : 'Not important'}</AxisLabel>}
            <section className={`flex min-h-0 min-w-0 flex-col rounded-lg border p-2 sm:p-3 ${q.tone}`}>
              <h2 className="mb-1 text-sm font-semibold text-gray-800">{q.title}</h2>
              <textarea
                value={notes[index]}
                onChange={e => update(index, e.target.value)}
                aria-label={q.label}
                placeholder="Write here…"
                className="w-full flex-1 resize-none rounded bg-transparent text-sm text-gray-800 outline-none placeholder:text-gray-400 focus:bg-white/70"
              />
            </section>
          </div>
        ))}
      </div>
    </>
  )
}

function AxisLabel({ children, vertical }: { children: React.ReactNode; vertical?: boolean }) {
  return (
    <div
      className={`flex items-center justify-center text-xs font-medium uppercase tracking-wide text-gray-500 ${
        vertical ? 'rotate-180 [writing-mode:vertical-rl]' : ''
      }`}
    >
      {children}
    </div>
  )
}
