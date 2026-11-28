'use client'

import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ProjectFile } from '@/lib/mock'
import { IS_DESKTOP } from '@/lib/desktop-client'
import { ACCOUNT } from '@/lib/settings'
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

function FileIcon({ mimeType, className = '' }: { mimeType: string; className?: string }) {
  const kind = mimeType.startsWith('image/')
    ? 'image'
    : mimeType.includes('zip')
      ? 'zip'
      : mimeType.includes('csv') || mimeType.includes('sheet')
        ? 'sheet'
        : 'doc'
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 1.75h5l3 3v9.5H4z" />
      <path d="M9 1.75v3h3" />
      {kind === 'image' && <path d="m5.5 12 2-2.2 1.4 1.4 1-1 1.1 1.8" />}
      {kind === 'zip' && <path d="M7 6v1M7 8v1M7 10v1.5" />}
      {kind === 'sheet' && <path d="M5.5 8.5h5M5.5 10.5h5M8 7v5" />}
      {kind === 'doc' && <path d="M5.75 8h4.5M5.75 10h4.5M5.75 12h3" />}
    </svg>
  )
}

const KIND_LABEL = (f: ProjectFile) => {
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toUpperCase() : ''
  return ext.length && ext.length <= 4 ? ext : f.mimeType.split('/')[1]?.toUpperCase() ?? 'FILE'
}

function size(bytes: number) {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`
  return `${(bytes / 1_000_000).toFixed(1)} MB`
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
  files,
  onAddFiles,
  onRemoveFile,
  onOpenSettings,
}: {
  open: boolean
  onToggle: () => void
  projects: ProjectSummary[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  /** Files attached to the open project. */
  files: ProjectFile[]
  onAddFiles: (files: FileList) => void
  onRemoveFile: (refId: string) => void
  onOpenSettings: () => void
}) {
  const [query, setQuery] = useState('')
  const picker = useRef<HTMLInputElement>(null)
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
                className="grid size-9 cursor-pointer place-items-center rounded-xl text-dim transition-colors hover:bg-surface/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-acc"
              >
                <PanelIcon className="size-[18px]" />
              </button>
            </div>

            <button
              type="button"
              onClick={onNew}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-2xl bg-surface/70 px-3 text-[15px] font-medium text-ink shadow-[inset_0_1px_0_rgba(255,255,255,.9),0_1px_2px_rgba(14,21,38,.06)] dark:shadow-none transition-colors hover:bg-surface/90 focus-visible:outline-2 focus-visible:outline-acc"
            >
              <span className="grid size-6 place-items-center rounded-full bg-acc text-surface">
                <PlusIcon className="size-3.5" />
              </span>
              New project
            </button>

            <label className="mt-2 flex min-h-10 items-center gap-2 rounded-xl px-3 text-dim transition-colors focus-within:bg-surface/60 hover:bg-surface/40">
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
            <ul className="-mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1">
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
                          ? 'bg-surface/85 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_1px_3px_rgba(14,21,38,.08)] dark:shadow-none'
                          : 'hover:bg-surface/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-medium text-ink">{p.title}</span>
                        <span className="flex shrink-0 -space-x-1" aria-hidden="true">
                          {p.agentColours.slice(0, 4).map((c, i) => (
                            <i key={i} className="size-2.5 rounded-full ring-2 ring-surface/80" style={{ background: c }} />
                          ))}
                        </span>
                      </div>
                      <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px]">
                        <span className={`min-w-0 truncate ${TONE[p.tone]}`}>{p.status}</span>
                        {now !== null && p.id !== 'desktop-workspace' && <span className="shrink-0 text-dim">· {when(p.updatedAt, now)}</span>}
                      </div>
                    </button>
                  </li>
                )
              })}
              {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-dim">No projects match “{query}”.</li>}
            </ul>

            <section aria-label="Project files" className="mt-2 flex max-h-[42%] min-h-0 flex-col border-t border-line pt-2">
              <div className="flex items-center justify-between px-3 pb-1">
                <span className="text-[12px] font-medium text-dim">Files</span>
                <button
                  type="button"
                  onClick={() => picker.current?.click()}
                  className="flex min-h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-acc transition-colors hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-acc"
                >
                  <PlusIcon className="size-3" />
                  {IS_DESKTOP ? 'Not enabled yet' : 'Add files'}
                </button>
                <input
                  ref={picker}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files?.length) onAddFiles(e.target.files)
                    e.target.value = '' // let the same file be picked again
                  }}
                />
              </div>
              <ul className="-mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1">
                {files.map((f) => (
                  <li key={f.refId} className="group flex items-center gap-2.5 rounded-xl px-3 py-2 transition-colors hover:bg-surface/45">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface/80 text-dim shadow-[inset_0_1px_0_rgba(255,255,255,1),0_1px_2px_rgba(14,21,38,.06)] dark:shadow-none">
                      <FileIcon mimeType={f.mimeType} className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{f.name}</span>
                      <span className="block truncate text-[11px] text-dim tabular-nums">
                        {KIND_LABEL(f)} · {size(f.byteCount)}
                        {now !== null && ` · ${when(f.addedAt, now)}`}
                        {f.source === 'voiceos' && ' · from VoiceOS'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveFile(f.refId)}
                      aria-label={`Remove ${f.name}`}
                      className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-dim opacity-0 transition hover:bg-surface/70 hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-acc group-hover:opacity-100"
                    >
                      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                        <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
                      </svg>
                    </button>
                  </li>
                ))}
                {files.length === 0 && <li className="px-3 py-2 text-[13px] text-dim">{IS_DESKTOP ? 'Paste relevant text into your request. File capture is not enabled in this beta.' : 'No files yet. Add some, or attach them when you ask VoiceOS.'}</li>}
              </ul>
            </section>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label={`Settings for ${ACCOUNT.name}`}
              className="mt-2 flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-2xl border-t border-line px-2.5 pt-2 text-left transition-colors hover:bg-surface/45 focus-visible:outline-2 focus-visible:outline-acc"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-acc text-[14px] font-semibold text-surface" aria-hidden="true">
                {ACCOUNT.name.slice(0, 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-ink">{ACCOUNT.name}</span>
                <span className="block truncate text-[11px] text-dim">{ACCOUNT.email}</span>
              </span>
              <svg viewBox="0 0 16 16" aria-hidden="true" className="size-[18px] shrink-0 text-dim" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="8" cy="8" r="2.1" />
                <path d="M8 1.75v1.6M8 12.65v1.6M14.25 8h-1.6M3.35 8h-1.6M12.42 3.58l-1.13 1.13M4.71 11.29l-1.13 1.13M12.42 12.42l-1.13-1.13M4.71 4.71 3.58 3.58" />
              </svg>
            </button>
          </motion.nav>
        )}
      </AnimatePresence>
    </>
  )
}
