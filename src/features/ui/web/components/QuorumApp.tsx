'use client'

import dynamic from 'next/dynamic'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { OrchestrationPlan, UserRequest } from '../../../../types'
import type { UIOrchestrationView, UIRequestInput } from '../../contracts'
import { createUIIntegration } from '../../integration'
import { AGENTS, SAMPLE_PROJECTS, startMockOrchestrator, startProjectRun, type LearnGate, type MockRun } from '@/lib/mock'
import { PROJECT_ID, buildAgentBodies, colourFor, gateState, progressOf, titleFor } from '@/lib/galaxy'
import { REGISTRATIONS, presetFor, requiresConsent, type StepMeta } from '@/lib/bernard'
import DetailPanel, { type Detail } from './DetailPanel'
import LockIcon, { ArrowIcon } from './LockIcon'
import RequestBar from './RequestBar'
import Sidebar, { type ProjectSummary } from './Sidebar'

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

/** One request and everything the agents did for it. */
interface Project {
  id: string
  title: string
  request: UserRequest
  plan: OrchestrationPlan | null
  gate: LearnGate | null
  steps: Record<string, StepMeta>
  example: boolean
}

const SEEDED: Project[] = SAMPLE_PROJECTS.map((p) => ({
  id: p.request.id,
  title: p.title,
  request: p.request,
  plan: p.plan,
  gate: p.gate,
  steps: p.steps,
  example: true,
}))

function summarise(p: Project): ProjectSummary {
  const items = p.plan?.workItems ?? []
  const done = items.filter((w) => w.status === 'done').length
  const g = gateState(p.plan, p.gate)
  const colours = [...new Set(items.map((w) => w.assignedAgentId))].map((id) => colourFor(id)[1])
  let status = 'Splitting the work…'
  let tone: ProjectSummary['tone'] = 'planning'
  if (p.plan && items.length && done === items.length) {
    status = 'Done'
    tone = 'done'
  } else if (g && !g.passed) {
    status = `Your turn · ${g.gate.concept}`
    tone = 'yours'
  } else if (p.plan) {
    status = `${done} of ${items.length} parts done`
    tone = 'working'
  }
  return { id: p.id, title: p.title, status, tone, agentColours: colours, updatedAt: p.request.createdAt, example: p.example }
}

export default function QuorumApp() {
  const [projects, setProjects] = useState<Project[]>(SEEDED)
  const [activeId, setActiveId] = useState<string>(SEEDED[0].id)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [explored, setExplored] = useState(false)
  const runs = useRef(new Map<string, MockRun>())
  const reduceMotion = useReducedMotion()

  const update = useCallback((id: string, patch: Partial<Project>) => {
    setProjects((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }, [])

  // The view other features call into. Plans land on whichever project made the request,
  // so projects in the background keep moving while another one is on screen.
  const view = useMemo<UIOrchestrationView>(
    () => ({
      renderRequest(r) {
        setProjects((ps) => [{ id: r.id, title: titleFor(r, 'New project'), request: r, plan: null, gate: null, steps: {}, example: false }, ...ps])
        setActiveId(r.id)
        setError(null)
        setFocusedId(null)
      },
      renderPlan(p) {
        update(p.requestId, { plan: p })
      },
      renderError(e) {
        setError(e.message)
      },
    }),
    [update],
  )

  const integration = useMemo(
    () =>
      createUIIntegration({
        // Until the orchestration feature lands, a stand-in answers every request.
        onRequest: (r) => {
          const started = startMockOrchestrator(r, view)
          runs.current.set(r.id, started.run)
          update(r.id, { gate: started.gate, steps: started.steps })
        },
      }),
    [view, update],
  )

  useEffect(() => {
    void integration.mount(view)
    const live = runs.current
    for (const seed of SAMPLE_PROJECTS) live.set(seed.request.id, startProjectRun(seed, view))
    return () => {
      integration.unmount()
      live.forEach((r) => r.stop())
      live.clear()
    }
  }, [integration, view])

  const submit = useCallback((input: UIRequestInput) => integration.submitInput(input), [integration])
  const passGate = useCallback(() => runs.current.get(activeId)?.passGate(), [activeId])

  const active = projects.find((p) => p.id === activeId) ?? projects[0]
  const { request, plan, gate, steps } = active
  const summaries = useMemo(() => projects.map(summarise), [projects])

  const selectProject = useCallback((id: string) => {
    setActiveId(id)
    setFocusedId(null)
  }, [])

  const newProject = useCallback(() => {
    setFocusedId(null)
    document.getElementById('req')?.focus()
  }, [])

  // Cmd/Ctrl+B shows or hides the project list, like most editors.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        setSidebarOpen((o) => !o)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const g = useMemo(() => gateState(plan, gate), [plan, gate])
  const agents = useMemo(() => buildAgentBodies(plan, AGENTS, g), [plan, g])
  const isSample = active.example
  const title = active.title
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
    preset: presetFor(request.preferences.preference),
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
        <Sidebar
          open={sidebarOpen}
          onToggle={() => setSidebarOpen((o) => !o)}
          projects={summaries}
          activeId={activeId}
          onSelect={selectProject}
          onNew={newProject}
        />

        <header
          className={`pointer-events-none fixed top-5 z-10 max-w-[min(50vw,640px)] transition-[left] duration-300 ease-[cubic-bezier(.16,1,.3,1)] ${
            sidebarOpen ? 'left-[324px]' : 'left-[76px]'
          }`}
        >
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

        <RequestBar onSubmit={submit} busy={!plan} leftInset={sidebarOpen ? 300 : 0} />

        <AnimatePresence>
          {(error || !explored) && (
            <motion.div
              key={error ? 'error' : 'hint'}
              role={error ? 'alert' : undefined}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              style={{ left: `calc(50% + ${sidebarOpen ? 150 : 0}px)` }}
              className={`pointer-events-none fixed bottom-[86px] z-20 -translate-x-1/2 whitespace-nowrap rounded-full border px-3.5 py-2 text-[13px] ${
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
          leftInset={sidebarOpen ? 300 : 0}
        />

        <DetailPanel detail={detail} onBack={() => setFocusedId(null)} isSample={isSample} gate={g} onPassGate={passGate} routing={routing} />
      </main>
    </MotionConfig>
  )
}
