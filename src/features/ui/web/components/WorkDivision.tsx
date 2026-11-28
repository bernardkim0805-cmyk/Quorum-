'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import type { OrchestrationPlan } from '../../../../types'
import { IS_DESKTOP } from '@/lib/desktop-client'
import { REGISTRATIONS, displayName, formatUsd, requiresConsent, type StepMeta } from '@/lib/bernard'
import { colourFor, formatTokens } from '@/lib/galaxy'
import type { Headmaster } from '@/lib/headmaster'
import { decisionFor, type Guardrails } from '@/lib/justin'

interface Share {
  agentId: string
  name: string
  colour: string
  titles: string[]
  stepTypes: string[]
  tokens: number
  costUsd: number | null
  costLabel: string
}

/**
 * Who did what, shown when a project finishes. All numbers are the plan's estimates;
 * main's README keeps estimates and actual usage separate, so they're labelled as such.
 */
export default function WorkDivision({
  open,
  title,
  plan,
  steps,
  guard,
  headmaster,
  onClose,
}: {
  open: boolean
  title: string
  plan: OrchestrationPlan
  steps: Record<string, StepMeta>
  guard: Guardrails
  headmaster: Headmaster
  onClose: () => void
}) {
  const reduce = useReducedMotion()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true })
  }, [open])

  // The student's own part: quizzes passed to unlock assessed work, and parts done with hints only.
  const quizzes = plan.workItems.filter((w) => guard.passed.includes(w.id))
  const hinted = plan.workItems.filter((w) => decisionFor(guard, w.id) === 'guidance-only')
  const agentItems = plan.workItems.filter((w) => w.status === 'done')

  const shares: Share[] = []
  for (const w of agentItems) {
    let s = shares.find((x) => x.agentId === w.assignedAgentId)
    if (!s) {
      const reg = REGISTRATIONS[w.assignedAgentId]
      s = {
        agentId: w.assignedAgentId,
        name: reg ? displayName(reg) : w.assignedAgentId,
        colour: colourFor(w.assignedAgentId)[1],
        titles: [],
        stepTypes: [],
        tokens: 0,
        costUsd: reg && requiresConsent(reg.mode) ? 0 : null,
        costLabel: !reg ? 'Unknown' : requiresConsent(reg.mode) ? '' : reg.mode === 'local-model' ? 'Free (local)' : reg.mode === 'cli-free' ? 'Free plan' : 'In subscription',
      }
      shares.push(s)
    }
    s.titles.push(w.title)
    const st = steps[w.id]
    if (st && !s.stepTypes.includes(st.stepType)) s.stepTypes.push(st.stepType)
    s.tokens += w.estimatedTokens
    if (s.costUsd !== null) s.costUsd += st?.estCostUsd ?? 0
  }
  shares.sort((a, b) => b.tokens - a.tokens)
  const totalTokens = shares.reduce((n, s) => n + s.tokens, 0) || 1
  const apiSpend = shares.reduce((n, s) => n + (s.costUsd ?? 0), 0)

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          key="division"
          aria-label="Work division"
          initial={{ opacity: 0, x: reduce ? 0 : 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: reduce ? 0 : 40 }}
          transition={{ duration: reduce ? 0.15 : 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="fixed right-5 top-5 z-30 max-h-[calc(100%-40px)] w-[380px] overflow-auto rounded-2xl border border-line bg-surface p-6 shadow-card"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 ref={heading} tabIndex={-1} className="text-[28px] font-semibold leading-tight tracking-[-0.02em] outline-none">
                Work division
              </h2>
              <p className="mt-1 text-sm text-dim">
                {title} is done. Here’s who did what.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close work division"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-dim transition-colors hover:bg-ground hover:text-ink focus-visible:outline-2 focus-visible:outline-acc"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>

          {/* one bar, each agent's share of the tokens */}
          <div className="mt-5">
            <div className="flex h-3 overflow-hidden rounded-full bg-ground" role="img" aria-label="Share of the work by tokens">
              {shares.map((s) => (
                <i key={s.agentId} className="block h-full" style={{ width: `${(s.tokens / totalTokens) * 100}%`, background: s.colour }} />
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-dim">Share of the work by estimated tokens</p>
          </div>

          <ul className="mt-4 space-y-2">
            {shares.map((s) => (
              <li key={s.agentId} className="rounded-xl border border-line bg-ground/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <i className="size-2.5 rounded-full" style={{ background: s.colour }} aria-hidden="true" />
                    {s.name}
                  </span>
                  <span className="text-[12px] font-medium text-dim tabular-nums">{Math.round((s.tokens / totalTokens) * 100)}%</span>
                </div>
                <p className="mt-1 text-[13px] leading-snug text-ink">{s.titles.join(', ')}</p>
                <p className="mt-1 text-[12px] text-dim tabular-nums">
                  {s.stepTypes.join(' · ')} · ~{formatTokens(s.tokens)} tokens · {!IS_DESKTOP && s.costUsd !== null ? `est. ${formatUsd(s.costUsd)}` : s.costLabel}
                </p>
              </li>
            ))}
          </ul>

          {(quizzes.length > 0 || hinted.length > 0) && (
            <div className="mt-4 rounded-2xl border border-done-ink/20 bg-done-wash p-3.5 text-sm">
              <p className="font-semibold text-done-ink">Your part</p>
              <ul className="mt-1.5 space-y-1 text-ink">
                {quizzes.map((w) => (
                  <li key={w.id}>Passed the quiz that unlocked “{w.title}”</li>
                ))}
                {hinted.map((w) => (
                  <li key={w.id}>Wrote “{w.title}” yourself, with hints</li>
                ))}
              </ul>
            </div>
          )}

          <dl className="mt-4 text-sm">
            <div className="flex justify-between border-t border-line py-2">
              <dt className="text-dim">Headmaster</dt>
              <dd className="font-medium">{headmaster.name}</dd>
            </div>
            <div className="flex justify-between border-t border-line py-2">
              <dt className="text-dim">Agents</dt>
              <dd className="font-medium tabular-nums">{shares.length}</dd>
            </div>
            <div className="flex justify-between border-t border-line py-2">
              <dt className="text-dim">Steps done by agents</dt>
              <dd className="font-medium tabular-nums">
                {agentItems.length} of {plan.workItems.length}
              </dd>
            </div>
            <div className="flex justify-between border-t border-line py-2">
              <dt className="text-dim">Tokens</dt>
              <dd className="font-medium tabular-nums">~{formatTokens(totalTokens)} (estimated)</dd>
            </div>
            <div className="flex justify-between border-t border-line py-2">
              <dt className="text-dim">API spend</dt>
              <dd className="font-medium tabular-nums">{IS_DESKTOP ? 'Provider-dependent' : `est. ${formatUsd(apiSpend)}`}</dd>
            </div>
          </dl>
          <p className="mt-2 text-[12px] text-dim">These are the plan’s estimates. Actual usage replaces them once agents report it.</p>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
