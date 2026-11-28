'use client'

import { useEffect, useState, type FormEvent } from 'react'
import type { Preference } from '../../../../types'
import type { UIRequestDraft } from '../../integration'
import { IS_DESKTOP } from '@/lib/desktop-client'
import { presetFor, tradeoffFor, weightsLabel } from '@/lib/bernard'

// Sharvesh's routing presets (Best / Balanced / Cheap), mapped onto the shared contract's preference values.
const PREFS: Array<{ value: Preference; label: string }> = [
  { value: 'quality', label: 'Best' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'low_tokens', label: 'Cheap' },
]

export default function RequestBar({
  onSubmit,
  busy,
  leftInset = 0,
  defaultPreference = 'balanced',
  defaultMaxAgents = 4,
}: {
  onSubmit: (input: UIRequestDraft) => Promise<unknown>
  busy: boolean
  leftInset?: number
  defaultPreference?: Preference
  defaultMaxAgents?: number
}) {
  const [text, setText] = useState('')
  const [preference, setPreference] = useState<Preference>(defaultPreference)
  const [maxParallelAgents, setMax] = useState(defaultMaxAgents)
  // Follow the defaults from Settings when they change.
  useEffect(() => setPreference(defaultPreference), [defaultPreference])
  useEffect(() => setMax(defaultMaxAgents), [defaultMaxAgents])

  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      // Send the exact two-weight split too (main's OrchestrationTradeoff), so the router sees numbers, not a name.
      await onSubmit({ text, preference, maxParallelAgents, tradeoff: tradeoffFor(presetFor(preference)) })
      setText('')
    } catch {
      // the view already shows the error
    }
  }

  const field = 'rounded-full border border-line bg-ground/70 text-[15px] outline-none transition focus-visible:border-acc focus-visible:ring-2 focus-visible:ring-acc/30'
  return (
    <form
      onSubmit={submit}
      style={{ left: 12 + leftInset }}
      className="fixed inset-x-3 bottom-4 transition-[left] duration-300 ease-[cubic-bezier(.16,1,.3,1)] z-20 mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-[22px] border border-line bg-surface p-2 shadow-card sm:flex-nowrap sm:rounded-full"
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
      <label className="sr-only" htmlFor="pref">Routing preset</label>
      <span className="relative">
        <select
          id="pref"
          value={preference}
          onChange={(e) => setPreference(e.target.value as Preference)}
        title={IS_DESKTOP ? `${tradeoffFor(presetFor(preference)).qualityPercent}% quality / ${tradeoffFor(presetFor(preference)).tokenEfficiencyPercent}% efficiency; speed 0` : `${presetFor(preference)}: ${weightsLabel(presetFor(preference))}`}
          className={`${field} min-h-11 w-full cursor-pointer appearance-none pl-4 pr-10`}
        >
          {PREFS.map((p) => (
            <option key={p.value} value={p.value} className="bg-surface">
              {p.label}
            </option>
          ))}
        </select>
        <svg viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-dim" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </span>
      <label className="flex min-h-11 cursor-text items-center gap-1.5 rounded-full border border-line bg-ground/70 px-3 text-[15px] text-dim transition focus-within:border-acc focus-within:ring-2 focus-within:ring-acc/30">
        Up to
        <input
          type="number"
          min={2}
          max={4}
          value={maxParallelAgents}
          onChange={(e) => setMax(Math.max(2, Math.min(4, Number(e.target.value) || 2)))}
          className="w-6 bg-transparent text-center text-ink tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          aria-label="Up to how many agents"
        />
        agents
      </label>
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 cursor-pointer rounded-full bg-acc px-5 text-[15px] font-semibold text-surface transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc disabled:cursor-wait disabled:opacity-60 max-sm:flex-1"
      >
        {busy ? 'Planning…' : 'Launch'}
      </button>
    </form>
  )
}
