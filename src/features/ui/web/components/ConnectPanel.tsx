'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ACCESS_LONG,
  CONNECTION_PROBLEMS,
  CONNECT_OPTIONS,
  REGISTERED,
  displayName,
  type AccessMode,
  type ConnectOption,
} from '@/lib/bernard'
import { IS_DESKTOP } from '@/lib/desktop-client'
import { colourFor } from '@/lib/galaxy'
import type { DetectionSummary } from '@/lib/detect'

const MODE_LABEL: Record<AccessMode, string> = {
  'cli-subscription': 'My subscription',
  'cli-free': 'Free plan',
  'api-key': 'API key',
  'local-model': 'On this computer',
}

const MODE_HELP: Record<AccessMode, string> = {
  'cli-subscription': 'Uses the app you’re already signed in to. Included in your plan.',
  'cli-free': 'Uses the free plan you’re signed in to, within its limits.',
  'api-key': 'Billed per token to your key. Quorum asks before spending.',
  'local-model': 'Free and private. Runs on this computer through Ollama.',
}

/** A key this short is almost certainly cut off; real provider keys are much longer. */
const MIN_KEY_LENGTH = 20

function Field({ id, label, children, help }: { id: string; label: string; children: ReactNode; help?: string }) {
  return (
    <div className="mt-3">
      <label htmlFor={id} className="text-[13px] font-medium text-ink">
        {label}
      </label>
      {children}
      {help && <p className="mt-1 text-[12px] text-dim">{help}</p>}
    </div>
  )
}

export default function ConnectPanel({
  open,
  initialKey,
  onClose,
  onConnect,
  version,
  detection,
  scanning,
  onScan,
}: {
  open: boolean
  /** Pre-select a provider, e.g. when fixing an agent that can't connect. */
  initialKey?: string | null
  onClose: () => void
  onConnect: (option: ConnectOption, mode: AccessMode, localModel?: string, apiKey?: string) => string | Promise<string>
  /** Bumped whenever the registry changes, so the connected list re-reads it. */
  version: number
  /** What the last scan of this computer found (null when using the sample agents). */
  detection: DetectionSummary | null
  scanning: boolean
  onScan?: () => void
}) {
  const reduce = useReducedMotion()
  const [choice, setChoice] = useState<ConnectOption | null>(null)
  const [mode, setMode] = useState<AccessMode | null>(null)
  const [localModel, setLocalModel] = useState('llama3.2')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [consent, setConsent] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const keyRef = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const keyId = useId()
  const modelId = useId()

  useEffect(() => {
    if (!open) return
    const pre = CONNECT_OPTIONS.find((o) => o.key === initialKey) ?? null
    setChoice(pre)
    setMode(pre ? (IS_DESKTOP ? pre.provider === 'local-model' ? 'local-model' : 'api-key' : pre.modes[0]) : null)
    setLocalModel(pre?.provider === 'local-model' ? 'llama3.2' : '')
    setError(null)
    setDone(null)
    heading.current?.focus({ preventScroll: true })
  }, [open, initialKey])

  function pick(o: ConnectOption) {
    setChoice(o)
    setMode(IS_DESKTOP ? (o.provider === 'local-model' ? 'local-model' : 'api-key') : o.modes[0])
    setLocalModel(o.provider === 'local-model' ? 'llama3.2' : '')
    setConsent(false)
    setError(null)
    setDone(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!choice || !mode) return
    if (mode === 'api-key') {
      const key = keyRef.current?.value.trim() ?? ''
      if (key.length < MIN_KEY_LENGTH) {
        setError('That doesn’t look like a full API key. Paste the whole key.')
        return
      }
    }
    if (mode === 'local-model' && !localModel.trim()) {
      setError('Enter the name of a model you have in Ollama, like llama3.2.')
      return
    }
    if (IS_DESKTOP && mode === 'api-key' && (!consent || !localModel.trim())) { setError('Enter the provider model ID and acknowledge API usage.'); return }
    setPending(true)
    try {
    const name = await onConnect(choice, mode, localModel, keyRef.current?.value.trim())
    // The key is never kept: clear the field as soon as it's been handed over.
    if (keyRef.current) keyRef.current.value = ''
    setError(null)
    setDone(`${name} is connected.`)
    } catch (e) { setError(e instanceof Error ? e.message : 'Connection failed.') } finally { setPending(false) }
  }

  const connected = REGISTERED.slice()
  void version

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          key="connect"
          aria-label="Connect an AI"
          initial={{ opacity: 0, x: reduce ? 0 : 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: reduce ? 0 : 40 }}
          transition={{ duration: reduce ? 0.15 : 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="fixed right-5 top-5 z-30 max-h-[calc(100%-40px)] w-[360px] overflow-auto rounded-2xl border border-line bg-surface p-6 shadow-card"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 ref={heading} tabIndex={-1} className="text-[28px] font-semibold leading-tight tracking-[-0.02em] outline-none">
              Connect an AI
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-dim transition-colors hover:bg-ground hover:text-ink focus-visible:outline-2 focus-visible:outline-acc"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
          <p className="mt-1 text-sm text-dim">Agents run on the AIs you connect. You can connect as many as you like.</p>

          {onScan && (
            <div className="mt-4 rounded-2xl border border-line bg-ground/60 p-3.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">On this computer</span>
                <button
                  type="button"
                  onClick={onScan}
                  disabled={scanning}
                  className="min-h-8 cursor-pointer rounded-lg px-2 text-[13px] font-medium text-acc transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-acc disabled:cursor-wait disabled:opacity-60"
                >
                  {scanning ? 'Scanning…' : 'Scan again'}
                </button>
              </div>
              {detection ? (
                <>
                  <p className="mt-1.5 text-ink">
                    <span className="text-done-ink">Found: </span>
                    {detection.found.length ? detection.found.join(', ') : 'nothing yet'}
                  </p>
                  {detection.missing.length > 0 && (
                    <p className="mt-1 text-dim">Not found: {detection.missing.join(', ')}</p>
                  )}
                  <p className="mt-1.5 text-[12px] text-dim">Read-only check: looks for installed apps and a local Ollama. It doesn’t run anything.</p>
                </>
              ) : (
                <p className="mt-1.5 text-dim">{scanning ? 'Checking which AIs are installed…' : 'Not scanned yet.'}</p>
              )}
            </div>
          )}

          <form onSubmit={submit} className="mt-4">
            <fieldset>
              <legend className="text-[13px] font-medium text-ink">Which AI?</legend>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {CONNECT_OPTIONS.map((o) => {
                  const active = choice?.key === o.key
                  return (
                    <button
                      key={o.key}
                      type="button"
                      onClick={() => pick(o)}
                      aria-pressed={active}
                      className={`min-h-11 cursor-pointer rounded-xl border px-3 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-acc ${
                        active ? 'border-acc bg-acc-wash text-acc' : 'border-line bg-ground/60 text-ink hover:bg-ground'
                      }`}
                    >
                      {o.label}
                    </button>
                  )
                })}
              </div>
            </fieldset>

            {choice && (
              <>
                {choice.modes.length > 1 && (
                  <fieldset className="mt-4">
                    <legend className="text-[13px] font-medium text-ink">How should Quorum reach it?</legend>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {choice.modes.filter((m) => !IS_DESKTOP || m === 'api-key' || m === 'local-model').map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setMode(m)
                            setError(null)
                          }}
                          aria-pressed={mode === m}
                          className={`min-h-9 cursor-pointer rounded-full border px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-acc ${
                            mode === m ? 'border-acc bg-acc-wash text-acc' : 'border-line bg-ground/60 text-ink hover:bg-ground'
                          }`}
                        >
                          {MODE_LABEL[m]}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {mode && <p className="mt-2 text-[12px] text-dim">{MODE_HELP[mode]}</p>}

                {mode === 'api-key' && (
                  <Field id={keyId} label={`${choice.label} API key`} help="Stays on your computer. It isn’t shown again after you connect.">
                    <input
                      ref={keyRef}
                      id={keyId}
                      type="password"
                      name="api-key"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Paste your key"
                      aria-invalid={!!error}
                      aria-describedby={error ? `${keyId}-err` : undefined}
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-ground/60 px-3 text-[15px] tracking-[0.12em] text-ink outline-none placeholder:tracking-normal placeholder:text-dim focus-visible:border-acc focus-visible:ring-2 focus-visible:ring-acc/30"
                    />
                  </Field>
                )}

                {(mode === 'local-model' || IS_DESKTOP && mode === 'api-key') && (
                  <Field id={modelId} label="Model name" help={mode === 'local-model' ? "Any model you’ve pulled in Ollama." : "The exact model ID from your API provider."}>
                    <input
                      id={modelId}
                      value={localModel}
                      onChange={(e) => setLocalModel(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-ground/60 px-3 text-[15px] text-ink outline-none focus-visible:border-acc focus-visible:ring-2 focus-visible:ring-acc/30"
                    />
                  </Field>
                )}

                {(mode === 'cli-subscription' || mode === 'cli-free') && (
                  <p className="mt-3 rounded-xl border border-line bg-ground/60 p-3 text-[13px] text-ink">
                    Make sure the {choice.label} app is installed and you’re signed in. Quorum checks it when you connect.
                  </p>
                )}

                {IS_DESKTOP && mode === 'api-key' && <label className="mt-3 flex gap-2 text-xs"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I authorize API usage when I launch a request, including planning. The key stays in private local settings.</label>}
                {IS_DESKTOP && <p className="mt-2 text-xs text-dim">Desktop beta supports API and local-model runs. Connect VoiceOS using Help → Connect VoiceOS. CLI execution remains pending.</p>}
                {error && (
                  <p id={`${keyId}-err`} role="alert" className="mt-2 text-[13px] font-medium text-error">
                    {error}
                  </p>
                )}
                {done && (
                  <p role="status" className="mt-2 text-[13px] font-medium text-done-ink">
                    {done}
                  </p>
                )}

                <button
                  type="submit" disabled={pending}
                  className="mt-4 min-h-11 w-full cursor-pointer rounded-xl bg-acc text-sm font-semibold text-surface transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
                >
                  Connect {choice.label}
                </button>
              </>
            )}
          </form>

          <div className="mt-6 border-t border-line pt-4">
            <h3 className="text-[13px] font-medium text-ink">Connected</h3>
            <ul className="mt-2 space-y-1">
              {connected.map((a) => {
                const problem = CONNECTION_PROBLEMS.get(a.agentId)
                return (
                  <li key={a.agentId} className="flex items-center gap-2.5 rounded-xl px-2 py-2">
                    <i className="size-2.5 shrink-0 rounded-full" style={{ background: colourFor(a.agentId)[1] }} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{displayName(a)}</span>
                      <span className="block truncate text-[12px] text-dim">
                        {ACCESS_LONG[a.mode]}
                        {!a.planConfirmed && a.mode.startsWith('cli') ? ' · plan not confirmed' : ''}
                      </span>
                    </span>
                    {problem ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-error-wash px-2 py-0.5 text-[11px] font-semibold text-error">
                        <i className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                        Can’t connect
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-done-wash px-2 py-0.5 text-[11px] font-semibold text-done-ink">
                        <i className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                        Connected
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
