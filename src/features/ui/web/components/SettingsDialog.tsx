'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { Preference } from '../../../../types'
import { ACCOUNT, type Settings, type ThemeChoice } from '@/lib/settings'
import { presetFor, tradeoffFor, weightsLabel } from '@/lib/bernard'
import { headmasterOptions } from '@/lib/headmaster'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-4 first:border-t-0 first:pt-0">
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      <div className="mt-2.5 space-y-3">{children}</div>
    </section>
  )
}

/** A row of mutually exclusive choices, read as a radio group. */
function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-ground p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-9 flex-1 cursor-pointer rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-acc ${
            value === o.value ? 'bg-surface text-ink shadow-card' : 'text-dim hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Toggle({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="cursor-pointer">
        <span className="block text-sm text-ink">{label}</span>
        {help && <span className="mt-0.5 block text-[12px] text-dim">{help}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-10 shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc ${checked ? 'bg-acc' : 'bg-line'}`}
      >
        <span className={`absolute top-0.5 size-5 rounded-full bg-surface shadow transition-[left] duration-200 ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
    </div>
  )
}

export default function SettingsDialog({
  open,
  onClose,
  settings,
  onChange,
}: {
  open: boolean
  onClose: () => void
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
}) {
  const reduce = useReducedMotion()
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    heading.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="settings"
          className="fixed inset-0 z-50 grid place-items-center bg-[rgba(8,11,18,.32)] p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, y: reduce ? 0 : 12, scale: reduce ? 1 : 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: reduce ? 0 : 8 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="max-h-[min(720px,calc(100%-32px))] w-full max-w-[460px] overflow-auto rounded-2xl border border-line bg-surface p-6 shadow-card"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id={titleId} ref={heading} tabIndex={-1} className="text-[28px] font-semibold leading-tight tracking-[-0.02em] outline-none">
                Settings
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-dim transition-colors hover:bg-ground hover:text-ink focus-visible:outline-2 focus-visible:outline-acc"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
              </button>
            </div>

            <div className="mt-5 space-y-5">
              <Section title="Account">
                <div className="flex items-center gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-acc text-[17px] font-semibold text-surface" aria-hidden="true">
                    {ACCOUNT.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-ink">{ACCOUNT.name}</span>
                    <span className="block truncate text-sm text-dim">{ACCOUNT.email}</span>
                  </span>
                </div>
              </Section>

              <Section title="Appearance">
                <Segmented<ThemeChoice>
                  label="Theme"
                  value={settings.theme}
                  onChange={(theme) => onChange({ theme })}
                  options={[
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                    { value: 'system', label: 'System' },
                  ]}
                />
                <Toggle
                  label="Reduce motion"
                  help="Slows the marbles and skips camera flights and slides."
                  checked={settings.reduceMotion}
                  onChange={(reduceMotion) => onChange({ reduceMotion })}
                />
              </Section>

              <Section title="New requests">
                <div>
                  <label htmlFor="default-headmaster" className="mb-1.5 block text-sm text-ink">
                    Headmaster
                  </label>
                  <select
                    id="default-headmaster"
                    value={settings.defaultHeadmaster}
                    onChange={(e) => onChange({ defaultHeadmaster: e.target.value })}
                    className="min-h-10 w-full cursor-pointer rounded-xl border border-line bg-ground px-3 text-sm text-ink outline-none focus-visible:border-acc"
                  >
                    {headmasterOptions().map((o) => (
                      <option key={o.id} value={o.id} className="bg-surface">
                        {o.name}
                        {o.id === 'voiceos' ? ' (default)' : ''}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-[12px] text-dim">Talks with you for new projects. You can change it per project.</p>
                </div>
                <div>
                  <div className="mb-1.5 text-sm text-ink">Routing preset</div>
                  <Segmented<Preference>
                    label="Routing preset"
                    value={settings.defaultPreference === 'efficiency' ? 'low_tokens' : settings.defaultPreference}
                    onChange={(defaultPreference) => onChange({ defaultPreference })}
                    options={[
                      { value: 'quality', label: 'Best' },
                      { value: 'balanced', label: 'Balanced' },
                      { value: 'low_tokens', label: 'Cheap' },
                    ]}
                  />
                  <p className="mt-1.5 text-[12px] text-dim tabular-nums">
                    {weightsLabel(presetFor(settings.defaultPreference))} · sent as {tradeoffFor(presetFor(settings.defaultPreference)).qualityPercent}% quality /{' '}
                    {tradeoffFor(presetFor(settings.defaultPreference)).tokenEfficiencyPercent}% efficiency
                  </p>
                </div>
                <div>
                  <div className="mb-1.5 text-sm text-ink">Agents at once</div>
                  <Segmented<string>
                    label="Agents at once"
                    value={String(settings.defaultMaxAgents)}
                    onChange={(v) => onChange({ defaultMaxAgents: Number(v) })}
                    options={[
                      { value: '2', label: '2' },
                      { value: '3', label: '3' },
                      { value: '4', label: '4' },
                    ]}
                  />
                </div>
              </Section>

              <Section title="AIs">
                <Toggle
                  label="Find AIs on this computer"
                  help="Checks which AI apps are installed and whether Ollama is running. Turn off to use the sample agents."
                  checked={settings.detectAgents}
                  onChange={(detectAgents) => onChange({ detectAgents })}
                />
              </Section>

              <Section title="Notifications">
                <Toggle
                  label="Tell me when a project finishes"
                  help="A short note when a project you’re not looking at is done."
                  checked={settings.notifyWhenDone}
                  onChange={(notifyWhenDone) => onChange({ notifyWhenDone })}
                />
              </Section>
            </div>

            <p className="mt-6 text-[12px] text-dim">Settings are saved in this browser only.</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
