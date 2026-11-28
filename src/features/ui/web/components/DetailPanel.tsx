'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import { formatTokens, progressOf, timeAgo, type AgentBody } from '@/lib/galaxy'
import { decisionFor, type GuardDecision, type Guardrails, type SessionPolicy } from '@/lib/justin'
import { HOST_STATUS_LABEL, HOST_STATUS_NOTE, type HostItemStatus } from '@/lib/host'
import LockIcon from './LockIcon'
import { headmasterOptions, type Headmaster } from '@/lib/headmaster'
import { IS_DESKTOP } from '@/lib/desktop-client'
import { ACCESS_LONG, STEP_TYPES, formatUsd, qualityBar, weightsLabel, type QualityCell, type RoutingPreset, type StepMeta, type StepType } from '@/lib/bernard'

type Detail =
  | { kind: 'project'; title: string; request: UserRequest | null; plan: OrchestrationPlan | null; agentCount: number }
  | { kind: 'agent'; agent: AgentBody; index: number; total: number }

type PillKind = WorkItem['status'] | Exclude<GuardDecision, 'allowed'> | 'failed' | 'cancelled' | 'waiting' | 'withheld'
const PILL: Record<PillKind, string> = {
  done: 'bg-done-wash text-done-ink',
  running: 'bg-acc-wash text-acc',
  queued: 'bg-ground text-dim',
  locked: 'bg-gate-wash text-gate-ink',
  'guidance-only': 'bg-ground text-ink',
  blocked: 'bg-ground text-dim',
  failed: 'bg-error-wash text-error',
  cancelled: 'bg-ground text-dim',
  waiting: 'bg-ground text-dim',
  withheld: 'bg-ground text-ink',
}
const PILL_TEXT: Record<PillKind, string> = {
  done: 'Done',
  running: 'Running',
  queued: 'Queued',
  locked: 'Locked',
  'guidance-only': 'Hint only',
  blocked: 'Blocked',
  failed: HOST_STATUS_LABEL.failed,
  cancelled: HOST_STATUS_LABEL.cancelled,
  waiting: HOST_STATUS_LABEL.waiting,
  withheld: HOST_STATUS_LABEL.withheld,
}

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
  guard,
  host,
  steps,
  quality,
  preset,
  showCost,
}: {
  items: WorkItem[]
  guard: Guardrails
  host: Record<string, HostItemStatus>
  steps: Record<string, StepMeta>
  quality: Partial<Record<StepType, QualityCell>>
  preset: RoutingPreset
  showCost: boolean
}) {
  if (!items.length) return null
  return (
    <ul className="mt-4 space-y-2">
      {items.map((w) => {
        const decision = w.status === 'done' ? 'allowed' : decisionFor(guard, w.id)
        const locked = decision === 'locked'
        // The host's live state wins for states the plan can't express (failed, waiting, in review...).
        const live = w.status !== 'done' ? host[w.id] : undefined
        const hostOnly = live === 'failed' || live === 'cancelled' || live === 'waiting' || live === 'withheld' ? live : undefined
        const pill: PillKind = hostOnly ?? (decision === 'allowed' ? w.status : decision)
        const hint = decision === 'guidance-only' ? guard.policies[w.id]?.hint : undefined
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
            {locked && <p className="mt-1.5 text-[12px] text-gate-ink">Unlocks after you pass its quiz.</p>}
            {hostOnly && HOST_STATUS_NOTE[hostOnly] && <p className={`mt-1.5 text-[12px] ${hostOnly === 'failed' ? 'text-error' : 'text-dim'}`}>{HOST_STATUS_NOTE[hostOnly]}</p>}
            {hint && <p className="mt-1.5 text-[12px] text-ink">Hint: {hint}</p>}
            {decision === 'blocked' && <p className="mt-1.5 text-[12px] text-dim">Your course doesn’t allow help on this part.</p>}
            {steps[w.id] && (
              <p className="mt-1.5 text-[12px]">
                <QualityLine cell={quality[steps[w.id].stepType]} bar={qualityBar(steps[w.id].stepType, steps[w.id].difficulty, preset)} />
              </p>
            )}
            <p className="mt-1 text-[12px] text-dim tabular-nums">
              ~{formatTokens(w.estimatedTokens)} tokens{!IS_DESKTOP && showCost && steps[w.id] ? ` · est. ${formatUsd(steps[w.id].estCostUsd)}` : ''}
            </p>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * The assignment quiz from Justin's Student Guardrails: a locked item runs only after the student
 * passes its host-reviewed quiz. One attempt per item, as in his work session.
 */
function QuizCard({
  title,
  policy,
  passed,
  attempted,
  onAnswer,
}: {
  title: string
  policy: SessionPolicy
  passed: boolean
  attempted: boolean
  onAnswer: (optionId: string) => void
}) {
  const [choice, setChoice] = useState<string | null>(null)
  const [showHint, setShowHint] = useState(false)
  const name = useId()
  const quiz = policy.quiz
  if (!quiz) return null

  if (passed) {
    return (
      <div className="mt-4 rounded-2xl border border-done-ink/20 bg-done-wash p-3.5 text-sm leading-relaxed text-done-ink">
        Unlocked. You passed the quiz, so “{title}” can be built now.
      </div>
    )
  }
  if (attempted) {
    return (
      <div className="mt-4 rounded-2xl border border-gate/40 bg-gate-wash p-3.5 text-sm leading-relaxed">
        <p className="font-medium text-gate-ink">Not quite. “{title}” stays locked.</p>
        <p className="mt-1 text-ink">Hint: {quiz.hint}</p>
        <p className="mt-1.5 text-[12px] text-dim">The quiz allows one attempt. Ask your instructor about a retry.</p>
      </div>
    )
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (choice) onAnswer(choice)
  }

  return (
    <form onSubmit={submit} className="mt-4 rounded-2xl border border-gate/40 bg-gate-wash p-3.5">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-gate-ink">
        <LockIcon className="size-3.5" />
        “{title}” is locked until you pass this quiz
      </div>
      <fieldset className="mt-2">
        <legend className="text-sm leading-relaxed text-ink">{quiz.question}</legend>
        <div className="mt-2 space-y-1.5">
          {quiz.options.map((o) => (
            <label
              key={o.id}
              className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm leading-snug transition-colors ${
                choice === o.id ? 'border-gate-ink bg-surface' : 'border-line bg-surface/70 hover:bg-surface'
              }`}
            >
              <input
                type="radio"
                name={name}
                value={o.id}
                checked={choice === o.id}
                onChange={() => setChoice(o.id)}
                className="mt-0.5 accent-[var(--color-gate-ink)]"
              />
              <span className="text-ink">{o.text}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {showHint ? (
        <p className="mt-2 text-[13px] text-ink">Hint: {quiz.hint}</p>
      ) : (
        <button type="button" onClick={() => setShowHint(true)} className="mt-2 cursor-pointer text-[13px] font-medium text-gate-ink underline underline-offset-2">
          Show a hint
        </button>
      )}
      <button
        type="submit"
        disabled={!choice}
        className="mt-2.5 min-h-11 w-full cursor-pointer rounded-xl bg-gate-ink text-sm font-semibold text-surface transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gate-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        Submit answer
      </button>
      <p className="mt-2 text-[11px] leading-snug text-dim">You get one attempt.</p>
    </form>
  )
}

interface Routing {
  steps: Record<string, StepMeta>
  preset: RoutingPreset
  apiSpendUsd: number
}

function Body({
  d,
  onBack,
  isSample,
  guard,
  hostStatus,
  headmaster,
  onChangeHeadmaster,
  onAnswer,
  routing,
  connectionProblem,
  onReconnect,
}: {
  d: Detail
  onBack: () => void
  isSample: boolean
  guard: Guardrails
  hostStatus: Record<string, HostItemStatus>
  headmaster: Headmaster
  onChangeHeadmaster: (id: string) => void
  onAnswer: (itemId: string, optionId: string) => void
  routing: Routing
  connectionProblem?: string
  onReconnect: (agentId: string) => void
}) {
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
          {d.plan ? `${d.agentCount} agent${d.agentCount === 1 ? '' : 's'} · headmaster ${headmaster.name}` : 'Planning…'}
        </div>
        {d.request && (
          <div className="my-4 rounded-2xl border border-line bg-ground/60 p-3.5 text-sm leading-relaxed">
            <span className="text-dim">You said: </span>“{d.request.text}”
          </div>
        )}
        {d.plan && <p className="text-sm leading-relaxed text-dim">{d.plan.rationale}</p>}
        <div className="mt-4 rounded-2xl border border-line bg-ground/60 p-3.5">
          <label htmlFor="headmaster" className="text-[13px] font-semibold text-ink">
            Headmaster
          </label>
          <p className="mt-0.5 text-[12px] text-dim">Talks with you, relays plans and questions, and reports results. Quorum does the orchestration.</p>
          <select
            id="headmaster"
            value={headmaster.id}
            onChange={(e) => onChangeHeadmaster(e.target.value)}
            className="mt-2 min-h-10 w-full cursor-pointer rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-acc"
          >
            {headmasterOptions().map((o) => (
              <option key={o.id} value={o.id} disabled={!o.available} className="bg-surface">
                {o.name}
                {o.id === 'voiceos' ? ' (default)' : ''}
                {!o.available ? ' · can’t connect' : ''}
              </option>
            ))}
          </select>
        </div>
        <Progress value={progressOf(items)} />
        <Row label="Agents" value={String(d.agentCount)} />
        <Row label="Parts done" value={`${items.filter((w) => w.status === 'done').length} of ${items.length}`} />
        {items.some((w) => guard.policies[w.id]?.quiz) && (
          <Row label="Locked parts" value={String(items.filter((w) => w.status !== 'done' && decisionFor(guard, w.id) === 'locked').length)} />
        )}
        <Row label="Routing preset" value={routing.preset} />
        <p className="-mt-1 pb-2 text-right text-[12px] text-dim tabular-nums">{weightsLabel(routing.preset)}</p>
        <Row label="Est. tokens" value={formatTokens(tokens)} />
        <Row label="Est. API spend" value={IS_DESKTOP ? 'Provider-dependent' : formatUsd(routing.apiSpendUsd)} />
        {d.request && <Row label="Started" value={timeAgo(d.request.createdAt)} />}
        <BackButton onBack={onBack} isSample={isSample} />
      </>
    )
  }
  const a = d.agent
  const quizzed = a.items.filter((w) => guard.policies[w.id]?.quiz && (w.status !== 'done' || guard.passed.includes(w.id)))
  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="mt-1 flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-[-0.02em] outline-none">
        <i className="size-3.5 shrink-0 rounded-full" style={{ background: a.c2 }} aria-hidden="true" />
        {a.name}
      </h2>
      <div className="text-sm font-medium text-acc">{a.access ? ACCESS_LONG[a.access] : 'Not registered'}</div>
      {a.status === "Can't connect" && (
        <div role="alert" className="mt-3 rounded-2xl border border-error/25 bg-error-wash p-3.5 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-error">
            <i className="size-2 rounded-full bg-current" aria-hidden="true" />
            Can’t connect
          </p>
          <p className="mt-1 text-ink">{connectionProblem ?? 'Quorum can’t reach this AI right now.'} Its work is paused.</p>
          <button
            type="button"
            onClick={() => onReconnect(a.id)}
            className="mt-2.5 min-h-10 cursor-pointer rounded-xl bg-ink px-3.5 text-[13px] font-semibold text-surface transition hover:brightness-125 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
          >
            Reconnect
          </button>
        </div>
      )}
      <p className="mt-1 text-sm text-dim">{a.costSummary}</p>
      {a.needsConsent && (
        <p className="mt-2 inline-flex rounded-full border border-line bg-ground px-2.5 py-1 text-[12px] font-medium text-ink">Paid per token · asks before spending</p>
      )}
      {quizzed.map((w) => (
        <QuizCard
          key={w.id}
          title={w.title}
          policy={guard.policies[w.id]}
          passed={guard.passed.includes(w.id)}
          attempted={guard.attempted.includes(w.id)}
          onAnswer={(optionId) => onAnswer(w.id, optionId)}
        />
      ))}
      <Progress value={a.progress} />
      <Row label="Status" value={a.status} />
      <Row label="Steps done" value={`${a.items.filter((w) => w.status === 'done').length} of ${a.items.length}`} />
      <Row label="Plan" value={a.planConfirmed ? 'Confirmed' : 'Not confirmed · free-tier limits assumed'} />
      <Row label="Est. tokens" value={formatTokens(a.tokens)} />
      <QualityTable quality={a.quality} />
      <WorkList items={a.items} guard={guard} host={hostStatus} steps={routing.steps} quality={a.quality} preset={routing.preset} showCost={a.needsConsent} />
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
    </>
  )
}

export default function DetailPanel({
  detail,
  onBack,
  isSample,
  guard,
  hostStatus,
  headmaster,
  onChangeHeadmaster,
  onAnswer,
  routing,
  connectionProblem,
  onReconnect,
}: {
  detail: Detail | null
  onBack: () => void
  isSample: boolean
  guard: Guardrails
  hostStatus: Record<string, HostItemStatus>
  headmaster: Headmaster
  onChangeHeadmaster: (id: string) => void
  onAnswer: (itemId: string, optionId: string) => void
  connectionProblem?: string
  onReconnect: (agentId: string) => void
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
          <Body d={detail} onBack={onBack} isSample={isSample} guard={guard} hostStatus={hostStatus} headmaster={headmaster} onChangeHeadmaster={onChangeHeadmaster} onAnswer={onAnswer} routing={routing} connectionProblem={connectionProblem} onReconnect={onReconnect} />
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

export type { Detail, Routing }
