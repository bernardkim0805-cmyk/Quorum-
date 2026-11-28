'use client'

import { useState, type FormEvent } from 'react'
import type { Preference } from '../../../../types'
import type { UIRequestInput } from '../../contracts'

const PREFS: Array<{ value: Preference; label: string }> = [
  { value: 'quality', label: 'Best quality' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'efficiency', label: 'Efficient' },
  { value: 'low_tokens', label: 'Fewest tokens' },
]

export default function RequestBar({ onSubmit, busy }: { onSubmit: (input: UIRequestInput) => Promise<unknown>; busy: boolean }) {
  const [text, setText] = useState('')
  const [preference, setPreference] = useState<Preference>('balanced')
  const [maxParallelAgents, setMax] = useState(4)

  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      await onSubmit({ text, preference, maxParallelAgents })
      setText('')
    } catch {
      // the view already shows the error
    }
  }

  const field = 'rounded-full border border-line bg-white/5 text-sm outline-none transition focus-visible:border-acc focus-visible:ring-2 focus-visible:ring-acc/30'
  return (
    <form
      onSubmit={submit}
      className="fixed inset-x-3 bottom-4 z-20 mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-[22px] border border-line bg-glass p-2 backdrop-blur-xl sm:flex-nowrap sm:rounded-full"
    >
      <label className="sr-only" htmlFor="req">What do you need help with?</label>
      <input
        id="req"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="What are you stuck on?"
        className={`${field} min-h-11 w-full flex-1 px-4 placeholder:text-dim sm:w-auto`}
        autoComplete="off"
      />
      <label className="sr-only" htmlFor="pref">Preference</label>
      <select
        id="pref"
        value={preference}
        onChange={(e) => setPreference(e.target.value as Preference)}
        className={`${field} min-h-11 cursor-pointer px-3`}
      >
        {PREFS.map((p) => (
          <option key={p.value} value={p.value} className="bg-[#0e111a]">
            {p.label}
          </option>
        ))}
      </select>
      <label className="flex min-h-11 cursor-text items-center gap-1.5 rounded-full border border-line bg-white/5 px-3 text-sm text-dim transition focus-within:border-acc focus-within:ring-2 focus-within:ring-acc/30">
        Up to
        <input
          type="number"
          min={2}
          max={4}
          value={maxParallelAgents}
          onChange={(e) => setMax(Math.max(2, Math.min(4, Number(e.target.value) || 2)))}
          className="w-8 bg-transparent text-ink tabular-nums outline-none"
          aria-label="Up to how many agents"
        />
        agents
      </label>
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 cursor-pointer rounded-full bg-acc px-5 text-sm font-semibold text-space transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc disabled:cursor-wait disabled:opacity-60 max-sm:flex-1"
      >
        {busy ? 'Planning…' : 'Launch'}
      </button>
    </form>
  )
}
