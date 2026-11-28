'use client'

import dynamic from 'next/dynamic'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { OrchestrationPlan, UserRequest } from '../../../../types'
import type { UIOrchestrationView, UIRequestInput } from '../../contracts'
import { createUIIntegration } from '../../integration'
import {
  AGENTS,
  SAMPLE_GATE,
  SAMPLE_PLAN,
  SAMPLE_REQUEST,
  SAMPLE_STEPS,
  SAMPLE_TITLE,
  startMockOrchestrator,
  startSampleRun,
  type LearnGate,
  type MockRun,
} from '@/lib/mock'
import { PROJECT_ID, buildAgentBodies, gateState, progressOf, titleFor } from '@/lib/galaxy'
import { REGISTRATIONS, presetFor, requiresConsent, type StepMeta } from '@/lib/bernard'
import DetailPanel, { type Detail } from './DetailPanel'
import LockIcon, { ArrowIcon } from './LockIcon'
import RequestBar from './RequestBar'

// WebGL only runs in the browser.
const Galaxy = dynamic(() => import('./Galaxy'), {
  ssr: false,
  loading: () => <div className="fixed inset-0 grid place-items-center text-sm text-dim">Loading…</div>,
})

function useReducedMotion() {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    setReduce(mq.matches)
    const on = () => setReduce(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduce
}

export default function QuorumApp() {
  const [request, setRequest] = useState<UserRequest | null>(SAMPLE_REQUEST)
  const [plan, setPlan] = useState<OrchestrationPlan | null>(SAMPLE_PLAN)
  const [gate, setGate] = useState<LearnGate | null>(SAMPLE_GATE)
  const [steps, setSteps] = useState<Record<string, StepMeta>>(SAMPLE_STEPS)
  const [error, setError] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [explored, setExplored] = useState(false)
  const runRef = useRef<MockRun | null>(null)
  const reduceMotion = useReducedMotion()

  // The view other features call into. Plans for an old request are ignored.
  const currentRequestId = useRef(request?.id)
  const view = useMemo<UIOrchestrationView>(
    () => ({
      renderRequest(r) {
        currentRequestId.current = r.id
        setRequest(r)
        setPlan(null)
        setError(null)
        setFocusedId(null)
      },
      renderPlan(p) {
        if (p.requestId !== currentRequestId.current) return
        setPlan(p)
      },
      renderError(e) {
        setError(e.message)
      },
    }),
    [],
  )

  const integration = useMemo(
    () =>
      createUIIntegration({
        // Until the orchestration feature lands, a stand-in answers every request.
        onRequest: (r) => {
          runRef.current?.stop()
          const started = startMockOrchestrator(r, view)
          runRef.current = started.run
          setGate(started.gate)
          setSteps(started.steps)
        },
      }),
    [view],
  )

  useEffect(() => {
    void integration.mount(view)
    runRef.current = startSampleRun(view)
    return () => {
      integration.unmount()
      runRef.current?.stop()
    }
  }, [integration, view])

  const submit = useCallback((input: UIRequestInput) => integration.submitInput(input), [integration])
  const passGate = useCallback(() => runRef.current?.passGate(), [])

  const g = useMemo(() => gateState(plan, gate), [plan, gate])
  const agents = useMemo(() => buildAgentBodies(plan, AGENTS, g), [plan, g])
  const isSample = request?.id === SAMPLE_REQUEST.id
  const title = titleFor(request, SAMPLE_TITLE)
  const items = plan?.workItems ?? []
  const complete = items.length > 0 && items.every((w) => w.status === 'done')

  const focus = useCallback((id: string | null) => {
    setFocusedId(id)
    if (id) setExplored(true)
  }, [])

  // Drop focus if the focused agent leaves the plan.
  useEffect(() => {
    if (focusedId && focusedId !== PROJECT_ID && !agents.some((a) => a.id === focusedId)) setFocusedId(null)
  }, [agents, focusedId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFocusedId(null)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!error) return
    const t = setTimeout(() => setError(null), 6000)
    return () => clearTimeout(t)
  }, [error])

  let detail: Detail | null = null
  if (focusedId === PROJECT_ID) detail = { kind: 'project', title, request, plan, agentCount: agents.length }
  else if (focusedId) {
    const index = agents.findIndex((a) => a.id === focusedId)
    if (index >= 0) detail = { kind: 'agent', agent: agents[index], index, total: agents.length }
  }

  // Only API-key agents spend money per token; subscription, free-tier and local agents are already paid for.
  const routing = {
    steps,
    preset: presetFor(request?.preferences.preference ?? 'balanced'),
    apiSpendUsd: items.reduce((sum, w) => {
      const reg = REGISTRATIONS[w.assignedAgentId]
      return reg && requiresConsent(reg.mode) ? sum + (steps[w.id]?.estCostUsd ?? 0) : sum
    }, 0),
  }

  const projectStatus = !plan ? 'Planning' : complete ? 'Done' : `${progressOf(items)}%`
  const doneCount = items.filter((w) => w.status === 'done').length

  return (
    <MotionConfig reducedMotion="user">
      <main>
        <header className="pointer-events-none fixed left-6 top-5 z-10 max-w-[min(60vw,680px)]">
          <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.025em] text-balance">{title}</h1>
          <p className="mt-1 text-[15px] text-dim">
            {!plan
              ? 'Splitting the work…'
              : complete
                ? `Done · ${items.length} parts ready to review`
                : `${agents.length} agents working · ${doneCount} of ${items.length} parts done${isSample ? ' · example project' : ''}`}
          </p>

          <AnimatePresence mode="wait">
            {g && !g.passed && (
              <motion.button
                key="locked"
                type="button"
                onClick={() => g.gateAgentId && focus(g.gateAgentId)}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-auto mt-3 flex min-h-11 items-center gap-2.5 rounded-2xl border border-gate/40 bg-surface py-2 pl-3 pr-4 text-left text-[15px] leading-snug shadow-card transition-colors hover:border-gate/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
              >
                <LockIcon className="size-4 shrink-0 text-gate" />
                <span>
                  <span className="text-ink">“{g.lockedTitle}” is yours to learn.</span>{' '}
                  <span className="inline-flex items-center gap-1 text-gate-ink">Explain {g.gate.concept} to unlock it<ArrowIcon className="size-4" /></span>
                </span>
              </motion.button>
            )}
            {g && g.passed && !complete && (
              <motion.p
                key="unlocked"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mt-3 text-[15px] font-medium text-done-ink"
              >
                Unlocked: you explained {g.gate.concept}. “{g.lockedTitle}” is building.
              </motion.p>
            )}
          </AnimatePresence>
        </header>

        <RequestBar onSubmit={submit} busy={!!request && !plan} />

        <AnimatePresence>
          {(error || !explored) && (
            <motion.div
              key={error ? 'error' : 'hint'}
              role={error ? 'alert' : undefined}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-none fixed bottom-[86px] left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border px-3.5 py-2 text-[13px] ${
                error ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-line bg-surface text-dim shadow-card'
              }`}
            >
              {error ?? 'Drag to rotate · scroll to zoom · click a marble'}
            </motion.div>
          )}
        </AnimatePresence>

        <Galaxy
          agents={agents}
          focusedId={focusedId}
          onFocus={focus}
          reduceMotion={reduceMotion}
          projectStatus={projectStatus}
          gate={g}
          complete={complete}
        />

        <DetailPanel detail={detail} onBack={() => setFocusedId(null)} isSample={isSample} gate={g} onPassGate={passGate} routing={routing} />
      </main>
    </MotionConfig>
  )
}
