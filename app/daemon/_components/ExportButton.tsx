'use client'

import { useState, useTransition } from 'react'

const btn = 'px-3 py-1.5 rounded border text-xs font-mono disabled:opacity-40'

// A read action, deliberately its own page rather than a button next to shadow mode /
// the kill switch — nothing here changes daemon state, so it shouldn't sit where it
// could be mistaken for one at a glance.
export function ExportButton() {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const download = () => start(async () => {
    setError(null)
    try {
      const res = await fetch('/api/daemon/export', { method: 'POST' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(typeof body.error === 'string' ? body.error : `HTTP ${res.status}`)
      }
      const blob = await res.blob()
      const match = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)
      const filename = match?.[1] ?? 'daemon-export.md'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError((e as Error).message)
    }
  })

  return (
    <div>
      <button disabled={pending} className={`${btn} border-emerald-700 text-emerald-300 hover:bg-emerald-950`} onClick={download}>
        {pending ? 'building export…' : 'download full export (.md)'}
      </button>
      {error && <p className="text-[11px] text-red-400 font-mono mt-2">error: {error}</p>}
    </div>
  )
}
