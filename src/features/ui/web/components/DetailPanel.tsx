'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import { formatTokens, isGateItem, isLocked, progressOf, timeAgo, type AgentBody, type GateState } from '@/lib/galaxy'
import LockIcon from './LockIcon'
import { HUB_NAME } from '@/lib/mock'
import { ACCESS_LONG, STEP_TYPES, formatUsd, qualityBar, type QualityCell, type RoutingPreset, type StepMeta, type StepType } from '@/lib/bernard'

type Detail =
  | { kind: 'project'; title: string; request: UserRequest | null; plan: OrchestrationPlan | null; agentCount: number }
  | { kind: 'agent'; agent: AgentBody; index: number; total: number }

const PILL: Record<'done' | 'running' | 'queued' | 'locked' | 'yours', string> = {
  done: 'bg-done-wash text-done-ink',
  running: 'bg-acc-wash text-acc',
  queued: 'bg-ground text-dim',
  locked: 'bg-gate-wash text-gate-ink',
  yours: 'bg-gate-ink text-surface',
}
const PILL_TEXT = { done: 'Done', running: 'Running', queued: 'Queued', locked: 'Locked', yours: 'Your turn' }

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 border-t border-line py-2 text-sm">
      <span className="text-dim">{label}</span>
      <b className="text-right font-medium tabular-nums">{value}</b>
    </div>
  )
}

function Progress({ value }: { value: number }) {
  return (
    <>
      <div className="mt-4 text-xs text-dim">Progress · <span className="tabular-nums">{value}%</span></div>
      <div className="mb-3.5 mt-1.5 h-1.5 overflow-hidden rounded-full bg-ground">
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

/** Where the agent's learned quality sits against the router's bar for this step. */
function QualityLine({ cell, bar }: { cell: QualityCell | undefined; bar: number }) {
  if (!cell) return <span className="text-dim">No learned quality yet · bar {bar}</span>
  const s = cell.score.toFixed(1)
  if (cell.score > bar) return <span className="text-done-ink">Quality {s} clears bar {bar}</span>
  if (cell.score === bar) return <span className="text-ink">Quality {s} = bar {bar} · gets a pass/fail check</span>
  return <span className="font-medium text-ink">Quality {s} below bar {bar}</span>
}

function QualityTable({ quality }: { quality: Partial<Record<StepType, QualityCell>> }) {
  const rows = STEP_TYPES.filter((t) => quality[t])
  if (!rows.length) return null
  return (
    <div className="mt-4">
      <div className="text-xs text-dim">Learned quality by step type (1–5)</div>
      <ul className="mt-2 space-y-1.5">
        {rows.map((t) => {
          const c = quality[t]!
          return (
            <li key={t} className="grid grid-cols-[72px_1fr_auto] items-center gap-2.5 text-sm">
              <span className="capitalize text-ink">{t}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-ground">
                <i className="block h-full rounded-full bg-acc" style={{ width: `${(c.score / 5) * 100}%` }} />
              </span>
              <span className="tabular-nums text-dim">
                <b className="font-medium text-ink">{c.score.toFixed(1)}</b> · {c.samples} runs
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function WorkList({
  items,
  gate,
  steps,
  quality,
  preset,
  showCost,
}: {
  items: WorkItem[]
  gate: GateState | null
  steps: Record<string, StepMeta>
  quality: Partial<Record<StepType, QualityCell>>
  preset: RoutingPreset
  showCost: boolean
}) {
  if (!items.length) return null
  return (
    <ul className="mt-4 space-y-2">
      {items.map((w) => {
        const locked = isLocked(w, gate)
        const yours = isGateItem(w, gate) && w.status !== 'done'
        const pill = locked ? 'locked' : yours ? 'yours' : w.status
        return (
          <li key={w.id} className={`rounded-xl border p-3 ${locked ? 'border-gate/35 bg-gate-wash/60' : 'border-line bg-ground/60'}`}>
            <div className="flex items-start justify-between gap-2">
              <b className="text-sm font-medium leading-snug">{w.title}</b>
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${PILL[pill]}`}>
                {locked && <LockIcon className="size-3" />}
                {PILL_TEXT[pill]}
              </span>
            </div>
            {steps[w.id] && (
              <p className="mt-1 text-[12px] font-medium uppercase tracking-[0.04em] text-dim">
                {steps[w.id].stepType} · wave {steps[w.id].wave} · difficulty {steps[w.id].difficulty}
              </p>
            )}
            <p className="mt-1 text-sm leading-normal text-dim">{w.description}</p>
            {locked && gate && (
              <p className="mt-1.5 text-[12px] text-gate-ink">Unlocks after you explain {gate.gate.concept}.</p>
            )}
            {steps[w.id] && (
              <p className="mt-1.5 text-[12px]">
                <QualityLine cell={quality[steps[w.id].stepType]} bar={qualityBar(steps[w.id].stepType, steps[w.id].difficulty, preset)} />
              </p>
            )}
            <p className="mt-1 text-[12px] text-dim tabular-nums">
              ~{formatTokens(w.estimatedTokens)} tokens{showCost && steps[w.id] ? ` · est. ${formatUsd(steps[w.id].estCostUsd)}` : ''}
            </p>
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
      <div className="mt-4 rounded-2xl border border-done-ink/20 bg-done-wash p-3.5 text-sm leading-relaxed text-done-ink">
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
    <form onSubmit={submit} className="mt-4 rounded-2xl border border-gate/40 bg-gate-wash p-3.5">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-gate-ink">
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
        className="mt-2.5 w-full resize-none rounded-xl border border-line bg-ground p-2.5 text-sm leading-relaxed text-ink outline-none placeholder:text-dim focus-visible:border-gate"
      />
      {hint && (
        <p id="concept-hint" role="status" className="mt-1.5 text-[12px] text-gate-ink">
          {hint}
        </p>
      )}
      <button
        type="submit"
        className="mt-2.5 min-h-11 w-full cursor-pointer rounded-xl bg-gate-ink text-sm font-semibold text-surface transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gate-ink"
      >
        Check my explanation
      </button>
      <p className="mt-2 text-[11px] leading-snug text-dim">The Tutor gives hints, never the answer.</p>
    </form>
  )
}

interface Routing {
  steps: Record<string, StepMeta>
  preset: RoutingPreset
  apiSpendUsd: number
}

function Body({ d, onBack, isSample, gate, onPassGate, routing }: { d: Detail; onBack: () => void; isSample: boolean; gate: GateState | null; onPassGate: () => void; routing: Routing }) {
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
        <h2 ref={heading} tabIndex={-1} className="mt-1 text-[28px] font-semibold leading-tight tracking-[-0.02em] outline-none">{d.title}</h2>
        <div className="text-sm font-medium text-acc">
          {d.plan ? `${d.agentCount} agent${d.agentCount === 1 ? '' : 's'}, coordinated by ${HUB_NAME}` : 'Planning…'}
        </div>
        {d.request && (
          <div className="my-4 rounded-2xl border border-line bg-ground/60 p-3.5 text-sm leading-relaxed">
            <span className="text-dim">You said: </span>“{d.request.text}”
          </div>
        )}
        {d.plan && <p className="text-sm leading-relaxed text-dim">{d.plan.rationale}</p>}
        <Progress value={progressOf(items)} />
        <Row label="Agents" value={String(d.agentCount)} />
        <Row label="Parts done" value={`${items.filter((w) => w.status === 'done').length} of ${items.length}`} />
        {gate && <Row label="Your part" value={gate.passed ? `${gate.gate.concept} · unlocked` : `${gate.gate.concept} · waiting on you`} />}
        <Row label="Routing preset" value={routing.preset} />
        <Row label="Est. tokens" value={formatTokens(tokens)} />
        <Row label="Est. API spend" value={formatUsd(routing.apiSpendUsd)} />
        {d.request && <Row label="Started" value={timeAgo(d.request.createdAt)} />}
        <BackButton onBack={onBack} isSample={isSample} />
      </>
    )
  }
  const a = d.agent
  const isGateAgent = !!gate && gate.gateAgentId === a.id
  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="mt-1 flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-[-0.02em] outline-none">
        <i className="size-3.5 shrink-0 rounded-full" style={{ background: a.c2 }} aria-hidden="true" />
        {a.name}
      </h2>
      <div className="text-sm font-medium text-acc">{a.access ? ACCESS_LONG[a.access] : 'Not registered'}</div>
      <p className="mt-1 text-sm text-dim">{a.costSummary}</p>
      {a.needsConsent && (
        <p className="mt-2 inline-flex rounded-full border border-line bg-ground px-2.5 py-1 text-[12px] font-medium text-ink">Paid per token · asks before spending</p>
      )}
      {isGateAgent && gate && <ConceptCheck gate={gate} onPass={onPassGate} />}
      <Progress value={a.progress} />
      <Row label="Status" value={a.status} />
      <Row label="Steps done" value={`${a.items.filter((w) => w.status === 'done').length} of ${a.items.length}`} />
      <Row label="Plan" value={a.planConfirmed ? 'Confirmed' : 'Not confirmed · free-tier limits assumed'} />
      <Row label="Est. tokens" value={formatTokens(a.tokens)} />
      <QualityTable quality={a.quality} />
      <WorkList items={a.items} gate={gate} steps={routing.steps} quality={a.quality} preset={routing.preset} showCost={a.needsConsent} />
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
        className="mt-3.5 min-h-11 w-full cursor-pointer rounded-xl border border-line bg-surface text-sm font-semibold transition hover:bg-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
      >
        Back to overview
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
  routing,
}: {
  detail: Detail | null
  onBack: () => void
  isSample: boolean
  gate: GateState | null
  onPassGate: () => void
  routing: Routing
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
          className="fixed z-30 overflow-auto rounded-2xl border border-line bg-surface p-6 shadow-card
            max-sm:inset-x-2.5 max-sm:bottom-2.5 max-sm:max-h-[55%]
            sm:right-5 sm:top-5 sm:max-h-[calc(100%-40px)] sm:w-[360px]"
        >
          <Body d={detail} onBack={onBack} isSample={isSample} gate={gate} onPassGate={onPassGate} routing={routing} />
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

export type { Detail, Routing }
