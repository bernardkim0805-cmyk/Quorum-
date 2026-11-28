'use client'

import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import LockIcon from './LockIcon'

export interface ProjectSummary {
  id: string
  title: string
  /** Short state line, e.g. "4 of 6 parts done". */
  status: string
  tone: 'working' | 'yours' | 'done' | 'planning'
  agentColours: string[]
  updatedAt: string
  example: boolean
}

function PanelIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="2.5" width="12" height="11" rx="2.2" />
      <path d="M6 2.5v11" />
    </svg>
  )
}

function PlusIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

function SearchIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.2 10.2 3.3 3.3" />
    </svg>
  )
}

const TONE: Record<ProjectSummary['tone'], string> = {
  working: 'text-acc',
  yours: 'text-gate-ink',
  done: 'text-done-ink',
  planning: 'text-dim',
}

function when(iso: string, now: number | null) {
  if (now === null) return ''
  const m = Math.round((now - new Date(iso).getTime()) / 60_000)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'Yesterday' : `${d} days ago`
}

export default function Sidebar({
  open,
  onToggle,
  projects,
  activeId,
  onSelect,
  onNew,
}: {
  open: boolean
  onToggle: () => void
  projects: ProjectSummary[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
}) {
  const [query, setQuery] = useState('')
  // The clock is read only in the browser, after mount, so the server render stays stable.
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? projects.filter((p) => p.title.toLowerCase().includes(q)) : projects
  }, [projects, query])

  return (
    <>
      <AnimatePresence initial={false}>
        {!open && (
          <motion.button
            key="open"
            type="button"
            onClick={onToggle}
            aria-label="Show projects"
            aria-expanded={false}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="liquid-glass fixed left-4 top-4 z-40 grid size-11 cursor-pointer place-items-center rounded-2xl text-ink transition-transform hover:scale-[1.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
          >
            <PanelIcon className="size-[18px]" />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {open && (
          <motion.nav
            key="sidebar"
            aria-label="Projects"
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="liquid-glass fixed bottom-3 left-3 top-3 z-40 flex w-[288px] flex-col rounded-[26px] p-3"
          >
            <div className="flex items-center justify-between px-2 pb-2 pt-1">
              <span className="text-[17px] font-semibold tracking-[-0.01em]">Quorum</span>
              <button
                type="button"
                onClick={onToggle}
                aria-label="Hide projects"
                aria-expanded
                className="grid size-9 cursor-pointer place-items-center rounded-xl text-dim transition-colors hover:bg-white/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-acc"
              >
                <PanelIcon className="size-[18px]" />
              </button>
            </div>

            <button
              type="button"
              onClick={onNew}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-2xl bg-white/70 px-3 text-[15px] font-medium text-ink shadow-[inset_0_1px_0_rgba(255,255,255,.9),0_1px_2px_rgba(14,21,38,.06)] transition-colors hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-acc"
            >
              <span className="grid size-6 place-items-center rounded-full bg-acc text-surface">
                <PlusIcon className="size-3.5" />
              </span>
              New project
            </button>

            <label className="mt-2 flex min-h-10 items-center gap-2 rounded-xl px-3 text-dim transition-colors focus-within:bg-white/60 hover:bg-white/40">
              <SearchIcon className="size-4 shrink-0" />
              <span className="sr-only">Search projects</span>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search projects"
                className="w-full bg-transparent text-[14px] text-ink outline-none placeholder:text-dim"
              />
            </label>

            <div className="mt-3 px-3 pb-1 text-[12px] font-medium text-dim">Projects</div>
            <ul className="-mx-1 flex-1 space-y-0.5 overflow-y-auto px-1">
              {shown.map((p) => {
                const active = p.id === activeId
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(p.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full cursor-pointer rounded-2xl px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-acc ${
                        active
                          ? 'bg-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_1px_3px_rgba(14,21,38,.08)]'
                          : 'hover:bg-white/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-medium text-ink">{p.title}</span>
                        <span className="flex shrink-0 -space-x-1" aria-hidden="true">
                          {p.agentColours.slice(0, 4).map((c, i) => (
                            <i key={i} className="size-2.5 rounded-full ring-2 ring-white/80" style={{ background: c }} />
                          ))}
                        </span>
                      </div>
                      <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px]">
                        {p.tone === 'yours' && <LockIcon className="size-3 shrink-0 text-gate" />}
                        <span className={`min-w-0 truncate ${TONE[p.tone]}`}>{p.status}</span>
                        {now !== null && <span className="shrink-0 text-dim">· {when(p.updatedAt, now)}</span>}
                      </div>
                    </button>
                  </li>
                )
              })}
              {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-dim">No projects match “{query}”.</li>}
            </ul>

            <p className="px-3 pt-2 text-[11px] text-dim">Example projects · sample data</p>
          </motion.nav>
        )}
      </AnimatePresence>
    </>
  )
}
