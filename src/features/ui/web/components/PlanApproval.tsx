'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { OrchestrationPlan, UserRequest } from '../../../../types'
import {
  CONNECTION_PROBLEMS,
  QUALITY,
  REGISTRATIONS,
  displayName,
  formatUsd,
  qualityBar,
  requiresConsent,
  weightsLabel,
  type RoutingPreset,
  type StepMeta,
} from '@/lib/bernard'
import { IS_DESKTOP } from '@/lib/desktop-client'
import { colourFor, formatTokens } from '@/lib/galaxy'
import type { ProjectFile } from '@/lib/mock'

export type OutputFormat = 'markdown' | 'pdf' | 'word' | 'text' | 'folder'

/** What the user approved, recorded with the plan (README section 10: format and destination). */
export interface ApprovedOutput {
  format: OutputFormat
  destination: 'workspace'
}

const FORMATS: Array<{ value: OutputFormat; label: string }> = [
  { value: 'folder', label: 'Project folder' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'pdf', label: 'PDF' },
  { value: 'word', label: 'Word' },
  { value: 'text', label: 'Plain text' },
]

/** What a step costs in words: only API-key agents are billed per token. */
function costOf(agentId: string, step: StepMeta | undefined) {
  const reg = REGISTRATIONS[agentId]
  if (IS_DESKTOP && reg?.mode === 'api-key') return 'Provider-billed · amount unavailable'
  if (!reg) return 'Unknown'
  if (requiresConsent(reg.mode)) return step ? `est. ${formatUsd(step.estCostUsd)}` : 'Billed per token'
  if (reg.mode === 'local-model') return 'Free (local)'
  return reg.mode === 'cli-free' ? 'Free plan' : 'In subscription'
}

export default function PlanApproval({
  open,
  request,
  plan,
  steps,
  preset,
  files,
  planningTokens,
  headmasterName,
  onApprove,
  onCancel,
  onReconnect,
  onClose,
}: {
  open: boolean
  request: UserRequest
  plan: OrchestrationPlan
  steps: Record<string, StepMeta>
  preset: RoutingPreset
  files: ProjectFile[]
  planningTokens: number
  /** Who relays this plan to the user (main README section 1). */
  headmasterName: string
  onApprove: (output: ApprovedOutput) => void
  onCancel: () => void
  onReconnect: (agentId: string) => void
  /** Hide the panel without deciding (it reopens from the Review plan button). */
  onClose: () => void
}) {
  const reduce = useReducedMotion()
  const heading = useRef<HTMLHeadingElement>(null)
  const formatId = useId()
  const hasCode = plan.workItems.some((w) => steps[w.id]?.stepType === 'code')
  const [format, setFormat] = useState<OutputFormat>(IS_DESKTOP ? 'markdown' : hasCode ? 'folder' : 'markdown')

  useEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true })
  }, [open])

  const byId = useMemo(() => new Map(plan.workItems.map((w) => [w.id, w])), [plan])
  const agentIds = [...new Set(plan.workItems.map((w) => w.assignedAgentId))]
  const tokens = plan.workItems.reduce((s, w) => s + w.estimatedTokens, 0)
  const apiSpend = plan.workItems.reduce((s, w) => {
    const reg = REGISTRATIONS[w.assignedAgentId]
    return reg && requiresConsent(reg.mode) ? s + (steps[w.id]?.estCostUsd ?? 0) : s
  }, 0)

  // Constraints the plan doesn't meet yet: the user should see them before approving.
  const issues: Array<{ text: string; agentId?: string }> = []
  for (const id of agentIds) {
    if (CONNECTION_PROBLEMS.has(id)) {
      const reg = REGISTRATIONS[id]
      issues.push({ text: `${reg ? displayName(reg) : id} can’t connect. Its steps will wait until you reconnect it.`, agentId: id })
    }
  }
  if (agentIds.length > request.preferences.maxParallelAgents) {
    issues.push({ text: `Uses ${agentIds.length} agents; your limit is ${request.preferences.maxParallelAgents}.` })
  }
  for (const w of plan.workItems) {
    const st = steps[w.id]
    const cell = st ? QUALITY[w.assignedAgentId]?.[st.stepType] : undefined
    if (st && cell && cell.score < qualityBar(st.stepType, st.difficulty, preset)) {
      const reg = REGISTRATIONS[w.assignedAgentId]
      issues.push({ text: `${reg ? displayName(reg) : w.assignedAgentId} is below the quality bar for “${w.title}”.` })
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          key="approval"
          aria-label="Approve the plan"
          initial={{ opacity: 0, x: reduce ? 0 : 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: reduce ? 0 : 40 }}
          transition={{ duration: reduce ? 0.15 : 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-5 right-5 top-5 z-30 flex w-[400px] flex-col rounded-2xl border border-line bg-surface shadow-card"
        >
          <div className="flex items-start justify-between gap-3 px-6 pt-6">
            <div>
              <h2 ref={heading} tabIndex={-1} className="text-[28px] font-semibold leading-tight tracking-[-0.02em] outline-none">
                Approve the plan
              </h2>
              <p className="mt-1 text-sm text-dim">Nothing runs until you approve. Relayed by {headmasterName}.</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Hide plan"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-dim transition-colors hover:bg-ground hover:text-ink focus-visible:outline-2 focus-visible:outline-acc"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-auto px-6 pb-4">
            <div className="mt-4 rounded-2xl border border-line bg-ground/60 p-3.5 text-sm leading-relaxed">
              <span className="text-dim">You asked: </span>“{request.text}”
            </div>
            {plan.rationale && <p className="mt-3 text-sm leading-relaxed text-dim">{plan.rationale}</p>}

            {issues.length > 0 && (
              <div role="alert" className="mt-4 space-y-2 rounded-2xl border border-error/25 bg-error-wash p-3.5 text-sm">
                <p className="font-semibold text-error">Before you approve</p>
                {issues.map((i, n) => (
                  <p key={n} className="text-ink">
                    {i.text}{' '}
                    {i.agentId && (
                      <button type="button" onClick={() => onReconnect(i.agentId!)} className="cursor-pointer font-semibold text-acc underline underline-offset-2">
                        Reconnect
                      </button>
                    )}
                  </p>
                ))}
              </div>
            )}

            <h3 className="mt-5 text-[13px] font-semibold text-ink">Steps</h3>
            <ol className="mt-2 space-y-2">
              {plan.workItems.map((w, n) => {
                const st = steps[w.id]
                const reg = REGISTRATIONS[w.assignedAgentId]
                const name = reg ? displayName(reg) : w.assignedAgentId
                const cell = st ? QUALITY[w.assignedAgentId]?.[st.stepType] : undefined
                const bar = st ? qualityBar(st.stepType, st.difficulty, preset) : null
                const deps = (w.dependsOn ?? []).map((d) => byId.get(d)?.title).filter(Boolean)
                return (
                  <li key={w.id} className="rounded-xl border border-line bg-ground/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <b className="text-sm font-medium leading-snug">
                        <span className="mr-1.5 text-dim tabular-nums">{n + 1}.</span>
                        {w.title}
                      </b>
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface px-2 py-0.5 text-[12px] font-medium text-ink">
                        <i className="size-2 rounded-full" style={{ background: colourFor(w.assignedAgentId)[1] }} aria-hidden="true" />
                        {name}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] text-dim">
                      {st ? `${st.stepType} · ` : ''}
                      {deps.length ? `after ${deps.join(' and ')}` : 'starts first'}
                    </p>
                    <p className="mt-1 text-[12px] text-ink">
                      {cell && bar !== null
                        ? `Why ${name}: quality ${cell.score.toFixed(1)} on ${st!.stepType} (bar ${bar}, ${cell.samples} runs)`
                        : `Why ${name}: no quality history yet for this step`}
                    </p>
                    <p className="mt-1 text-[12px] text-dim tabular-nums">
                      ~{formatTokens(w.estimatedTokens)} tokens · {costOf(w.assignedAgentId, st)}
                    </p>
                  </li>
                )
              })}
            </ol>

            <h3 className="mt-5 text-[13px] font-semibold text-ink">Estimates</h3>
            <dl className="mt-1.5 text-sm">
              <div className="flex justify-between border-t border-line py-2">
                <dt className="text-dim">Agents</dt>
                <dd className="font-medium tabular-nums">
                  {agentIds.length} of up to {request.preferences.maxParallelAgents}
                </dd>
              </div>
              <div className="flex justify-between border-t border-line py-2">
                <dt className="text-dim">Tokens</dt>
                <dd className="font-medium tabular-nums">~{formatTokens(tokens)}</dd>
              </div>
              <div className="flex justify-between border-t border-line py-2">
                <dt className="text-dim">API spend</dt>
                <dd className="font-medium tabular-nums">{IS_DESKTOP ? 'Provider-dependent' : `est. ${formatUsd(apiSpend)}`}</dd>
              </div>
              <div className="flex justify-between border-t border-line py-2">
                <dt className="text-dim">Planning so far</dt>
                <dd className="font-medium tabular-nums">~{formatTokens(planningTokens)} tokens</dd>
              </div>
              <div className="flex justify-between border-t border-line py-2">
                <dt className="text-dim">Preset</dt>
                <dd className="text-right font-medium tabular-nums">
                  {preset} <span className="block text-[12px] font-normal text-dim">{weightsLabel(preset)}</span>
                </dd>
              </div>
            </dl>

            <h3 className="mt-5 text-[13px] font-semibold text-ink">Result</h3>
            <div className="mt-2 flex items-center justify-between gap-3 text-sm">
              <span className="text-dim">Goes to your Quorum workspace as</span>
              <label htmlFor={formatId} className="sr-only">
                Output format
              </label>
              <select
                id={formatId}
                value={format}
                onChange={(e) => setFormat(e.target.value as OutputFormat)}
                className="min-h-9 cursor-pointer rounded-lg border border-line bg-ground/60 px-2 text-sm text-ink outline-none focus-visible:border-acc"
              >
                {FORMATS.filter((f) => !IS_DESKTOP || ['markdown', 'text'].includes(f.value)).map((f) => (
                  <option key={f.value} value={f.value} className="bg-surface">
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <h3 className="mt-5 text-[13px] font-semibold text-ink">Permissions</h3>
            <ul className="mt-2 space-y-1.5 text-sm text-ink">
              <li>
                <span className="text-dim">Read: </span>
                {files.length ? `the ${files.length} file${files.length === 1 ? '' : 's'} attached to this project` : 'nothing beyond your request (no files attached)'}
              </li>
              <li>
                <span className="text-dim">Write: </span>your Quorum workspace only
              </li>
              <li>
                <span className="text-dim">Paid calls: </span>
                {IS_DESKTOP ? 'Authorizes these model calls; API charges depend on your provider' : apiSpend > 0 ? 'API-key agents may spend up to the estimate above' : 'none'}
              </li>
            </ul>
          </div>

          <div className="flex gap-2 border-t border-line px-6 py-4">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-11 flex-1 cursor-pointer rounded-xl border border-line bg-surface text-sm font-semibold text-ink transition-colors hover:bg-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
            >
              Cancel request
            </button>
            <button
              type="button"
              onClick={() => onApprove({ format, destination: 'workspace' })}
              className="min-h-11 flex-[1.4] cursor-pointer rounded-xl bg-acc text-sm font-semibold text-surface transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
            >
              Approve and start
            </button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
