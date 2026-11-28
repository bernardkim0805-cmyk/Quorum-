'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import { formatTokens, isGateItem, isLocked, progressOf, timeAgo, type AgentBody, type GateState } from '@/lib/galaxy'
import LockIcon from './LockIcon'

type Detail =
  | { kind: 'project'; title: string; request: UserRequest | null; plan: OrchestrationPlan | null; agentCount: number }
  | { kind: 'agent'; agent: AgentBody; index: number; total: number }

const PILL: Record<'done' | 'running' | 'queued' | 'locked' | 'yours', string> = {
  done: 'bg-emerald-400/15 text-emerald-300',
  running: 'bg-acc/15 text-acc',
  queued: 'bg-white/8 text-dim',
  locked: 'bg-[#FF8A3D]/15 text-[#FFC9A3]',
  yours: 'bg-[#FF8A3D]/20 text-[#FFC9A3]',
}
const PILL_TEXT = { done: 'Done', running: 'Running', queued: 'Queued', locked: 'Locked', yours: 'Your turn' }

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 border-t border-line py-2 text-[13px]">
      <span className="text-dim">{label}</span>
      <b className="text-right font-medium tabular-nums">{value}</b>
    </div>
  )
}

function Progress({ value }: { value: number }) {
  return (
    <>
      <div className="mt-4 text-xs text-dim">Progress · <span className="tabular-nums">{value}%</span></div>
      <div className="mb-3.5 mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/8">
        <motion.i
          className="block h-full rounded-full bg-acc"
          initial={false}
          animate={{ width: `${value}%` }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>
    </>
  )
}

function WorkList({ items, gate }: { items: WorkItem[]; gate: GateState | null }) {
  if (!items.length) return null
  return (
    <ul className="mt-4 space-y-2">
      {items.map((w) => {
        const locked = isLocked(w, gate)
        const yours = isGateItem(w, gate) && w.status !== 'done'
        const pill = locked ? 'locked' : yours ? 'yours' : w.status
        return (
          <li key={w.id} className={`rounded-xl border p-3 ${locked ? 'border-[#FF8A3D]/30 bg-[#FF8A3D]/[.05]' : 'border-line bg-white/[.04]'}`}>
            <div className="flex items-start justify-between gap-2">
              <b className="text-sm font-medium leading-snug">{w.title}</b>
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${PILL[pill]}`}>
                {locked && <LockIcon className="size-3" />}
                {PILL_TEXT[pill]}
              </span>
            </div>
            <p className="mt-1 text-[13px] leading-normal text-dim">{w.description}</p>
            {locked && gate && (
              <p className="mt-1.5 text-[12px] text-[#FFC9A3]">Unlocks after you explain {gate.gate.concept}.</p>
            )}
            <p className="mt-1.5 text-[11px] text-dim tabular-nums">~{formatTokens(w.estimatedTokens)} tokens</p>
          </li>
        )
      })}
    </ul>
  )
}

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

/** The learn gate: the student explains the concept in their own words before the locked part builds. */
function ConceptCheck({ gate, onPass }: { gate: GateState; onPass: () => void }) {
  const [answer, setAnswer] = useState('')
  const [hint, setHint] = useState<string | null>(null)

  if (gate.passed) {
    return (
      <div className="mt-4 rounded-2xl border border-emerald-400/25 bg-emerald-400/[.06] p-3.5 text-sm leading-relaxed text-emerald-200">
        Unlocked. You explained {gate.gate.concept}, so “{gate.lockedTitle}” is building now.
      </div>
    )
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (wordCount(answer) < 12) {
      setHint('Say a bit more: a sentence or two in your own words. There’s no wrong answer here.')
      return
    }
    setHint(null)
    onPass()
  }

  return (
    <form onSubmit={submit} className="mt-4 rounded-2xl border border-[#FF8A3D]/35 bg-[#FF8A3D]/[.07] p-3.5">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#FFC9A3]">
        <LockIcon className="size-3.5" />
        “{gate.lockedTitle}” is locked until you explain it
      </div>
      <label htmlFor="concept-answer" className="mt-2 block text-sm leading-relaxed text-ink">
        {gate.gate.question}
      </label>
      <textarea
        id="concept-answer"
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        rows={4}
        placeholder="Type or say it in your own words…"
        aria-describedby={hint ? 'concept-hint' : undefined}
        className="mt-2.5 w-full resize-none rounded-xl border border-line bg-space/60 p-2.5 text-sm leading-relaxed text-ink outline-none placeholder:text-dim focus-visible:border-[#FF8A3D]/70"
      />
      {hint && (
        <p id="concept-hint" role="status" className="mt-1.5 text-[12px] text-[#FFC9A3]">
          {hint}
        </p>
      )}
      <button
        type="submit"
        className="mt-2.5 min-h-11 w-full cursor-pointer rounded-xl bg-[#FF8A3D] text-sm font-semibold text-space transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFC9A3]"
      >
        Check my explanation
      </button>
      <p className="mt-2 text-[11px] leading-snug text-dim">The Tutor gives hints, never the answer.</p>
    </form>
  )
}

function Body({ d, onBack, isSample, gate, onPassGate }: { d: Detail; onBack: () => void; isSample: boolean; gate: GateState | null; onPassGate: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const key = d.kind === 'project' ? 'project' : d.agent.id
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [key])

  if (d.kind === 'project') {
    const items = d.plan?.workItems ?? []
    const tokens = items.reduce((s, w) => s + w.estimatedTokens, 0)
    return (
      <>
        <div className="text-xs text-dim">Project</div>
        <h2 ref={heading} tabIndex={-1} className="mt-1 font-display text-[26px] font-bold leading-tight outline-none">{d.title}</h2>
        <div className="text-sm text-acc">
          {d.plan ? `Built by ${d.agentCount} agent${d.agentCount === 1 ? '' : 's'}` : 'Planning…'}
        </div>
        {d.request && (
          <div className="my-4 rounded-2xl border border-line bg-white/[.04] p-3.5 text-sm leading-relaxed">
            <span className="text-dim">You said: </span>“{d.request.text}”
          </div>
        )}
        {d.plan && <p className="text-[13px] leading-relaxed text-dim">{d.plan.rationale}</p>}
        <Progress value={progressOf(items)} />
        <Row label="Agents" value={String(d.agentCount)} />
        <Row label="Parts done" value={`${items.filter((w) => w.status === 'done').length} of ${items.length}`} />
        {gate && <Row label="Your part" value={gate.passed ? `${gate.gate.concept} · unlocked` : `${gate.gate.concept} · waiting on you`} />}
        <Row label="Est. tokens" value={formatTokens(tokens)} />
        {d.request && <Row label="Started" value={timeAgo(d.request.createdAt)} />}
        <BackButton onBack={onBack} isSample={isSample} />
      </>
    )
  }
  const a = d.agent
  const isGateAgent = !!gate && gate.gateAgentId === a.id
  return (
    <>
      <div className="text-xs text-dim">
        Agent {d.index + 1} of {d.total}
      </div>
      <h2 ref={heading} tabIndex={-1} className="mt-1 font-display text-[26px] font-bold leading-tight outline-none" style={{ color: a.c1 }}>
        {a.name}
      </h2>
      {a.capabilities.length > 0 && <div className="text-sm text-acc">{a.capabilities.join(' · ')}</div>}
      {isGateAgent && gate && <ConceptCheck gate={gate} onPass={onPassGate} />}
      <Progress value={a.progress} />
      <Row label="Status" value={a.status} />
      <Row label="Done" value={`${a.items.filter((w) => w.status === 'done').length} of ${a.items.length}`} />
      <Row label="Est. tokens" value={formatTokens(a.tokens)} />
      <WorkList items={a.items} gate={gate} />
      <BackButton onBack={onBack} isSample={isSample} />
    </>
  )
}

function BackButton({ onBack, isSample }: { onBack: () => void; isSample: boolean }) {
  return (
    <>
      <button
        type="button"
        onClick={onBack}
        className="mt-3.5 min-h-11 w-full cursor-pointer rounded-xl border border-line bg-white/6 text-sm font-semibold transition hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
      >
        Back to the galaxy
      </button>
      {isSample && <div className="mt-3 text-xs text-dim">Example project</div>}
    </>
  )
}

export default function DetailPanel({
  detail,
  onBack,
  isSample,
  gate,
  onPassGate,
}: {
  detail: Detail | null
  onBack: () => void
  isSample: boolean
  gate: GateState | null
  onPassGate: () => void
}) {
  const reduce = useReducedMotion()
  return (
    <AnimatePresence>
      {detail && (
        <motion.aside
          key="panel"
          aria-label="Details"
          initial={{ opacity: 0, x: reduce ? 0 : 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: reduce ? 0 : 40 }}
          transition={{ duration: reduce ? 0.15 : 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="fixed z-30 overflow-auto rounded-[20px] border border-line bg-glass p-[22px] backdrop-blur-xl
            max-sm:inset-x-2.5 max-sm:bottom-2.5 max-sm:max-h-[55%]
            sm:right-5 sm:top-5 sm:max-h-[calc(100%-40px)] sm:w-[360px]"
        >
          <Body d={detail} onBack={onBack} isSample={isSample} gate={gate} onPassGate={onPassGate} />
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

export type { Detail }
