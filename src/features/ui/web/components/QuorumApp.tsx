'use client'

import dynamic from 'next/dynamic'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { OrchestrationPlan, UserRequest } from '../../../../types'
import type { UIRequestInput } from '../../contracts'
import type { HostItemStatus, LiveView } from '@/lib/host'
import { createUIIntegration } from '../../integration'
import { agentDirectory, PLANNING_TOKENS_ESTIMATE, SAMPLE_FILES, SAMPLE_PROJECTS, startMockOrchestrator, startProjectRun, type MockRun, type ProjectFile } from '@/lib/mock'
import { PROJECT_ID, buildAgentBodies, colourFor, isSettled, progressOf, titleFor } from '@/lib/galaxy'
import { NO_GUARDRAILS, checkQuiz, type Guardrails } from '@/lib/justin'
import { CONNECTION_PROBLEMS, CONNECT_OPTIONS, restoreSampleAgents, REGISTRATIONS, connectAgent, displayName, presetFor, requiresConsent, type AccessMode, type ConnectOption, type StepMeta } from '@/lib/bernard'
import DetailPanel, { type Detail } from './DetailPanel'
import RequestBar from './RequestBar'
import Sidebar, { type ProjectSummary } from './Sidebar'
import ConnectPanel from './ConnectPanel'
import PlanApproval, { type ApprovedOutput } from './PlanApproval'
import WorkDivision from './WorkDivision'
import { VOICEOS_ID, headmasterFor } from '@/lib/headmaster'
import { applyDetection, scanThisComputer, type DetectionSummary } from '@/lib/detect'
import SettingsDialog from './SettingsDialog'
import { useSettings } from '@/lib/settings'
import { IS_DESKTOP, startDesktopRun, loadDesktopConnections, connectDesktop } from '@/lib/desktop-client'
import { findVoiceProject, makeVoiceRequest, type VoiceCommand, type VoiceResult } from '@/lib/voiceos'
import DemoWorkspace from './DemoWorkspace'
const VideoMode = dynamic(() => import('./VideoMode'), { ssr: false })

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
  /** Justin's Student Guardrails for this project: per-item policies, passed and attempted quizzes. */
  guard: Guardrails
  steps: Record<string, StepMeta>
  /** Live item states from the host (renderItemStatus); the plan alone only says done or not. */
  hostStatus: Record<string, HostItemStatus>
  /** Plan approval (main README section 4): nothing runs until the user approves. */
  approval: 'pending' | 'approved' | 'cancelled'
  output?: ApprovedOutput
  planningTokens: number
  /** Agent id of this project's headmaster, or 'voiceos' (the default). */
  headmaster: string
  example: boolean
}

const SEEDED: Project[] = SAMPLE_PROJECTS.map((p) => ({
  id: p.request.id,
  title: p.title,
  request: p.request,
  plan: p.plan,
  guard: p.guard,
  hostStatus: {},
  approval: 'approved' as const,
  planningTokens: 0,
  headmaster: VOICEOS_ID,
  steps: p.steps,
  example: true,
}))

function summarise(p: Project): ProjectSummary {
  const items = p.plan?.workItems ?? []
  const done = items.filter((w) => w.status === 'done').length
  const colours = [...new Set(items.map((w) => w.assignedAgentId))].map((id) => colourFor(id)[1])
  if (IS_DESKTOP && !p.request.text) return { id: p.id, title: p.title, status: 'Ready to start', tone: 'planning' as const, agentColours: [], updatedAt: p.request.createdAt, example: false }
  let status = 'Splitting the work…'
  let tone: ProjectSummary['tone'] = 'planning'
  if (p.approval === 'pending' && p.plan) {
    status = 'Waiting for your approval'
  } else if (p.approval === 'cancelled') {
    status = 'Cancelled'
  } else if (p.plan && items.length && items.every((w) => isSettled(w, p.guard))) {
    status = 'Done'
    tone = 'done'
  } else if (p.plan) {
    status = `${done} of ${items.length} parts done`
    tone = 'working'
  }
  return { id: p.id, title: p.title, status, tone, agentColours: colours, updatedAt: p.request.createdAt, example: p.example }
}

const INITIAL = IS_DESKTOP ? [{ id: 'desktop-workspace', title: 'Your workspace', request: { id: 'desktop-workspace', text: '', source: 'text' as const, preferences: { preference: 'balanced' as const, maxParallelAgents: 4 }, createdAt: new Date(0).toISOString() }, plan: { requestId: 'desktop-workspace', rationale: 'Connect an AI and launch a request.', workItems: [] }, guard: NO_GUARDRAILS, hostStatus: {}, approval: 'approved' as const, planningTokens: 0, headmaster: 'quorum', steps: {}, example: false }] : SEEDED

export default function QuorumApp() {
  const [projects, setProjects] = useState<Project[]>(INITIAL)
  const [activeId, setActiveId] = useState<string>(INITIAL[0].id)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [files, setFiles] = useState<Record<string, ProjectFile[]>>(SAMPLE_FILES)
  const [connectOpen, setConnectOpen] = useState(false)
  const [connectKey, setConnectKey] = useState<string | null>(null)
  const [approvalOpen, setApprovalOpen] = useState(true)
  const [divisionOpen, setDivisionOpen] = useState(false)
  // New projects start with the headmaster chosen in Settings (read through a ref inside the view).
  const defaultHeadmaster = useRef(IS_DESKTOP ? 'quorum' : VOICEOS_ID)
  // Bumped whenever an AI is connected, so everything reading the registry re-renders.
  const [registryVersion, setRegistryVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [explored, setExplored] = useState(false)
  const runs = useRef(new Map<string, MockRun>())
  const systemReduceMotion = useReducedMotion()
  const { settings, update: updateSettings, dark } = useSettings()
  const reduceMotion = systemReduceMotion || settings.reduceMotion
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [outputs, setOutputs] = useState<Record<string, string>>({})
  const [showResult, setShowResult] = useState(false)
  const [videoOpen, setVideoOpen] = useState(false)
  const closeVideo = useCallback(() => setVideoOpen(false), [])
  const [notice, setNotice] = useState<string | null>(null)
  const voiceNames = useRef(new Map<string, string>())
  const voiceHandler = useRef<((command: VoiceCommand) => Promise<VoiceResult>) | null>(null)
  const [demoOpen, setDemoOpen] = useState(IS_DESKTOP && process.env.NEXT_PUBLIC_QUORUM_CAMERA_PREVIEW !== '1')
  const demoVoice = useRef<((command: VoiceCommand) => Promise<VoiceResult>) | null>(null)
  const bindDemoVoice = useCallback((handler: (command: VoiceCommand) => Promise<VoiceResult>) => { demoVoice.current = handler }, [])

  const update = useCallback((id: string, patch: Partial<Project>) => {
    setProjects((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }, [])

  // The view other features call into. Plans land on whichever project made the request,
  // so projects in the background keep moving while another one is on screen.
  const view = useMemo<LiveView>(
    () => ({
      renderRequest(r) {
        // The host also renders requests the UI submitted, so adding is idempotent.
        setProjects((ps) =>
          ps.some((p) => p.id === r.id)
            ? ps
            : [{ id: r.id, title: voiceNames.current.get(r.id) ?? titleFor(r, 'New project'), request: r, plan: null, guard: NO_GUARDRAILS, steps: {}, hostStatus: {}, approval: 'pending', planningTokens: PLANNING_TOKENS_ESTIMATE, headmaster: defaultHeadmaster.current, example: false }, ...ps],
        )
        setActiveId(r.id)
        setError(null)
        setFocusedId(null)
        setApprovalOpen(true)
      },
      renderPlan(p) {
        update(p.requestId, { plan: p })
      },
      renderError(e) {
        setError(e.message)
      },
      renderItemStatus(requestId, itemId, status) {
        setProjects((ps) => ps.map((p) => (p.id === requestId && p.hostStatus[itemId] !== status ? { ...p, hostStatus: { ...p.hostStatus, [itemId]: status } } : p)))
      },
      renderResults(requestId, results) {
        setProjects((ps) =>
          ps.map((p) => (p.id === requestId ? { ...p, hostStatus: { ...p.hostStatus, ...Object.fromEntries(results.map((r) => [r.itemId, r.status])) } } : p)),
        )
      },
    }),
    [update],
  )

  const integration = useMemo(
    () =>
      createUIIntegration({
        // Until the orchestration feature lands, a stand-in answers every request.
        onRequest: (r) => {
          if (IS_DESKTOP) {
            const run = startDesktopRun(r, view, (data) => update(r.id, { steps: data.steps, planningTokens: data.planningTokens }), (text) => { setOutputs((o) => ({ ...o, [r.id]: text })); setShowResult(true) })
            runs.current.set(r.id, run)
            return
          }
          const started = startMockOrchestrator(r, view)
          runs.current.set(r.id, started.run)
          update(r.id, { guard: started.guard, steps: started.steps })
        },
      }),
    [view, update],
  )

  useEffect(() => {
    void integration.mount(view)
    const live = runs.current
    if (!IS_DESKTOP) for (const seed of SAMPLE_PROJECTS) live.set(seed.request.id, startProjectRun(seed, view))
    return () => {
      integration.unmount()
      live.forEach((r) => r.stop())
      live.clear()
    }
  }, [integration, view])

  const submit = useCallback((input: UIRequestInput) => integration.submitInput(input), [integration])
  const prepareCameraWork = useCallback(async (text: string) => {
    setDemoOpen(false)
    await integration.submitInput({ text, preference: settings.defaultPreference, maxParallelAgents: settings.defaultMaxAgents })
  }, [integration, settings.defaultPreference, settings.defaultMaxAgents])
  // The host checks the answer (the agent never sees it). One attempt per locked item; a pass unlocks it.
  const answerQuiz = useCallback(
    (itemId: string, optionId: string) => {
      setProjects((ps) =>
        ps.map((p) => {
          if (p.id !== activeId) return p
          const quiz = p.guard.policies[itemId]?.quiz
          if (!quiz || p.guard.attempted.includes(itemId)) return p
          const pass = checkQuiz(quiz, optionId)
          if (pass) runs.current.get(p.id)?.unlock(itemId)
          return {
            ...p,
            guard: {
              ...p.guard,
              attempted: [...p.guard.attempted, itemId],
              passed: pass ? [...p.guard.passed, itemId] : p.guard.passed,
            },
          }
        }),
      )
    },
    [activeId],
  )

  const active = projects.find((p) => p.id === activeId) ?? projects[0]
  const { request, plan, guard, steps } = active
  const summaries = useMemo(() => projects.map(summarise), [projects])

  // Added files are only listed: name, type and size. Contents stay on the student's computer.
  const addFiles = useCallback(
    (list: FileList) => {
      if (IS_DESKTOP) { setError('File capture is not enabled yet. Paste the relevant text into your request.'); return }
      const now = new Date().toISOString()
      const added: ProjectFile[] = Array.from(list).map((f) => ({
        refId: crypto.randomUUID(),
        name: f.name,
        mimeType: f.type || 'application/octet-stream',
        byteCount: f.size,
        addedAt: now,
        source: 'added',
      }))
      setFiles((all) => ({ ...all, [activeId]: [...added, ...(all[activeId] ?? [])] }))
    },
    [activeId],
  )
  const removeFile = useCallback(
    (refId: string) => setFiles((all) => ({ ...all, [activeId]: (all[activeId] ?? []).filter((f) => f.refId !== refId) })),
    [activeId],
  )

  const approvePlan = useCallback(
    (output: ApprovedOutput) => {
      runs.current.get(activeId)?.approve()
      update(activeId, { approval: 'approved', output })
    },
    [activeId, update],
  )
  const cancelPlan = useCallback(() => {
    runs.current.get(activeId)?.cancel()
    update(activeId, { approval: 'cancelled' })
  }, [activeId, update])

  voiceHandler.current = async (command) => {
    if (demoOpen && demoVoice.current) return demoVoice.current(command)
    if (command.action === 'quorum_list_projects') return { status: 'connected', message: 'Projects currently open in Quorum.', projects: projects.slice(0,40).map((p) => ({ project_id: p.id, name: p.title, status: summarise(p).status })) }
    const target = findVoiceProject(projects, command.args, activeId)
    if (command.action === 'quorum_open_project') {
      if (target) { setActiveId(target.id); setConnectOpen(false); setShowResult(false); return { status: 'opened', project_id: target.id, message: 'Opened ' + target.title } }
      if (!command.args.create) throw new Error('That project is not open in Quorum. Ask to create a new project, or list the open projects.')
      const title = command.args.project_name?.trim()
      if (!title) throw new Error('Give the new project a name.')
      const blank: Project = { ...INITIAL[0], id: command.id, title, request: { ...INITIAL[0].request, id: command.id, text: '', source: 'voice', createdAt: new Date().toISOString() }, plan: { requestId: command.id, rationale: 'Send instructions to start planning.', workItems: [] }, guard: NO_GUARDRAILS, hostStatus: {}, steps: {}, approval: 'approved', headmaster: 'quorum', example: false }
      setProjects((ps) => [blank, ...ps]); setActiveId(blank.id); setConnectOpen(false); setShowResult(false)
      return { status: 'opened', project_id: blank.id, message: 'Created ' + title + '. Send instructions to Quorum next.' }
    }
    if (command.action === 'quorum_submit_task') {
      if (target?.request.text && target.approval !== 'cancelled' && !outputs[target.id]) throw new Error('That project has unfinished work. Approve or cancel its current plan first.')
      const request = makeVoiceRequest(command, target, target ? outputs[target.id] : undefined, { preference: settings.defaultPreference, maxParallelAgents: settings.defaultMaxAgents })
      const title = command.args.project_name?.trim() || (target?.id === 'desktop-workspace' ? undefined : target?.title)
      if (title) voiceNames.current.set(request.id, title)
      if (target && target.id !== 'desktop-workspace') setProjects((ps) => ps.filter((p) => p.id !== target.id))
      setConnectOpen(false); setShowResult(false)
      const run = startDesktopRun(request, view, (data) => update(request.id, { steps: data.steps, planningTokens: data.planningTokens }), (text) => { setOutputs((o) => ({ ...o, [request.id]: text })); setShowResult(true) })
      runs.current.set(request.id, run)
      return { status: 'planning', task_id: request.id, project_name: title, message: 'Instructions received. Review the plan in Quorum; execution has not been approved.' }
    }
    if (!target) throw new Error('That Quorum project was not found. List the open projects first.')
    if (command.action === 'quorum_cancel_task') {
      if (outputs[target.id]) return { status: 'completed', task_id: target.id, message: 'This task already finished.' }
      runs.current.get(target.id)?.cancel(); update(target.id, { approval: 'cancelled' })
      return { status: 'cancelled', task_id: target.id, message: 'Cancellation requested in Quorum.' }
    }
    if (command.action === 'quorum_task_status') {
      const status = outputs[target.id] ? 'completed' : target.approval === 'cancelled' ? 'cancelled' : !target.request.text ? 'idle' : !target.plan ? 'planning' : !target.plan.workItems.length ? 'failed' : target.approval === 'pending' ? 'awaiting_approval' : 'running'
      return { status, task_id: target.id, project_name: target.title, message: status === 'awaiting_approval' ? 'Review and approve the plan in Quorum.' : target.title + ': ' + status }
    }
    throw new Error('Unsupported Quorum voice command.')
  }

  useEffect(() => {
    if (!IS_DESKTOP || !window.quorumVoice) return
    return window.quorumVoice.onCommand((command) => voiceHandler.current ? voiceHandler.current(command) : Promise.reject(new Error('Quorum is loading. Try again.')))
  }, [])

  useEffect(() => {
    defaultHeadmaster.current = settings.defaultHeadmaster
  }, [settings.defaultHeadmaster])

  // Find the AIs really on this computer (or put the sample agents back when that's switched off).
  const [detection, setDetection] = useState<DetectionSummary | null>(null)
  const [scanning, setScanning] = useState(false)
  const scan = useCallback(async () => {
    setScanning(true)
    try {
      const detected = await scanThisComputer()
      setDetection(IS_DESKTOP ? { scannedAt: detected.scannedAt, found: [...detected.tools.filter((t) => t.found).map((t) => t.provider), ...(detected.ollama.running ? ['Ollama'] : [])], missing: detected.tools.filter((t) => !t.found).map((t) => t.provider) } : applyDetection(detected))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t check this computer for AIs.')
    } finally {
      setScanning(false)
      setRegistryVersion((v) => v + 1)
    }
  }, [])
  useEffect(() => {
    if (settings.detectAgents) void scan()
    else {
      if (!IS_DESKTOP) restoreSampleAgents()
      setDetection(null)
      setRegistryVersion((v) => v + 1)
    }
  }, [settings.detectAgents, scan])

  useEffect(() => { if (IS_DESKTOP) void loadDesktopConnections().then(() => setRegistryVersion((v) => v + 1)).catch(() => setError('Could not load desktop connections.')) }, [])

  const changeHeadmaster = useCallback((id: string) => update(activeId, { headmaster: id }), [activeId, update])

  const selectProject = useCallback((id: string) => {
    setActiveId(id)
    setFocusedId(null)
  }, [])

  const newProject = useCallback(() => {
    setFocusedId(null)
    document.getElementById('req')?.focus()
  }, [])

  // When a project you're not looking at finishes, say so (if Settings allow it).
  const doneBefore = useRef<Set<string> | null>(null)
  useEffect(() => {
    const done = new Set(summaries.filter((p) => p.tone === 'done').map((p) => p.id))
    const before = doneBefore.current
    doneBefore.current = done
    if (!before || !settings.notifyWhenDone) return
    const finished = summaries.find((p) => done.has(p.id) && !before.has(p.id) && p.id !== activeId)
    if (finished) setNotice(`${finished.title} is done.`)
  }, [summaries, settings.notifyWhenDone, activeId])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice])

  // Cmd/Ctrl+, opens Settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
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

  const directory = useMemo(() => agentDirectory(), [registryVersion]) // eslint-disable-line react-hooks/exhaustive-deps
  const agents = useMemo(() => buildAgentBodies(plan, directory, guard, active.hostStatus), [plan, directory, guard, active.hostStatus])

  const connect = useCallback(async (option: ConnectOption, mode: AccessMode, localModel?: string, apiKey?: string) => {
    if (IS_DESKTOP) { const name = await connectDesktop(option, mode, localModel, apiKey); setRegistryVersion((v) => v + 1); return name }
    const record = connectAgent(option, mode, localModel)
    setRegistryVersion((v) => v + 1)
    return displayName(record)
  }, [])

  const openConnect = useCallback((agentId?: string) => {
    const reg = agentId ? REGISTRATIONS[agentId] : undefined
    const key = reg
      ? reg.provider === 'local-model'
        ? 'local'
        : (CONNECT_OPTIONS.find((o) => o.provider === reg.provider && (o.model ? o.model === reg.model : true))?.key ?? null)
      : null
    setFocusedId(null)
    setConnectKey(key)
    setConnectOpen(true)
  }, [])
  const isSample = active.example
  const title = active.title
  const items = plan?.workItems ?? []
  const complete = active.approval !== 'cancelled' && items.length > 0 && items.every((w) => isSettled(w, guard))

  const focus = useCallback((id: string | null) => {
    setFocusedId(id)
    if (id) setConnectOpen(false)
    if (id) setExplored(true)
  }, [])

  // Drop focus if the focused agent leaves the plan.
  useEffect(() => {
    if (focusedId && focusedId !== PROJECT_ID && !agents.some((a) => a.id === focusedId)) setFocusedId(null)
  }, [agents, focusedId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setFocusedId(null)
      setConnectOpen(false)
    }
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

  const hub = useMemo(() => headmasterFor(active.headmaster), [active.headmaster, registryVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  // Show the work division once, when the project on screen finishes.
  const wasComplete = useRef<{ id: string; done: boolean } | null>(null)
  useEffect(() => {
    const prev = wasComplete.current
    wasComplete.current = { id: active.id, done: complete }
    if (prev && prev.id === active.id && !prev.done && complete) {
      setFocusedId(null)
      setDivisionOpen(true)
    }
  }, [active.id, complete])
  useEffect(() => setDivisionOpen(false), [active.id])

  const pendingApproval = active.approval === 'pending' && !!plan
  const showApproval = pendingApproval && approvalOpen && !detail && !connectOpen
  const showDivision = !showResult && complete && divisionOpen && !detail && !connectOpen && !!plan

  const projectStatus = IS_DESKTOP && activeId === 'desktop-workspace' ? 'Ready' : active.approval === 'cancelled' ? 'Cancelled' : !plan ? 'Planning' : complete ? 'Done' : `${progressOf(items)}%`

  if (demoOpen) return <><DemoWorkspace onLive={() => setDemoOpen(false)} onCamera={() => setVideoOpen(true)} bindVoice={bindDemoVoice} />{videoOpen && <VideoMode dark onClose={closeVideo} onPrepare={prepareCameraWork} canPrepare={IS_DESKTOP} />}</>

  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'}>
      <main>
        <button type="button" onClick={() => setVideoOpen(true)} className="liquid-glass fixed right-5 top-[128px] z-30 rounded-full px-4 py-3 text-sm font-medium text-ink">Camera mode</button>
        {videoOpen && <VideoMode dark={dark} onClose={closeVideo} onPrepare={prepareCameraWork} canPrepare={IS_DESKTOP} />}
        {IS_DESKTOP && <button onClick={() => setDemoOpen(true)} className="fixed bottom-3 left-3 z-50 rounded-full border border-line bg-surface px-3 py-2 text-xs text-ink">Open presentation demo</button>}
        {IS_DESKTOP && <div className="fixed top-3 left-1/2 z-20 -translate-x-1/2 rounded-full border border-line bg-surface/90 px-4 py-2 text-xs text-dim">Desktop beta · VoiceOS project bridge · API / local-model runs {activeId !== 'desktop-workspace' && !complete && active.approval !== 'cancelled' && <button className="ml-2 text-error" onClick={cancelPlan}>Stop run</button>} {outputs[activeId] && <button className="ml-2 text-acc" onClick={() => setShowResult(true)}>View result</button>}</div>}
        {IS_DESKTOP && showResult && outputs[activeId] && <aside role="dialog" aria-label="Your result" className="fixed inset-8 z-50 flex flex-col rounded-2xl border border-line bg-surface p-6 shadow-card"><header className="flex justify-between"><h2 className="text-xl font-semibold">Your result</h2><button onClick={() => setShowResult(false)}>Close</button></header><pre className="my-5 flex-1 overflow-auto whitespace-pre-wrap text-sm">{outputs[activeId]}</pre><button className="rounded-xl bg-acc p-3 text-surface" onClick={() => { const url = URL.createObjectURL(new Blob([outputs[activeId]], { type: 'text/markdown' })); const a = document.createElement('a'); a.href = url; a.download = 'quorum-result.md'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }}>Save Markdown</button></aside>}

        <Sidebar
          open={sidebarOpen}
          onToggle={() => setSidebarOpen((o) => !o)}
          projects={summaries}
          activeId={activeId}
          onSelect={selectProject}
          onNew={newProject}
          files={files[activeId] ?? []}
          onAddFiles={addFiles}
          onRemoveFile={removeFile}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {/* No visible title: the sidebar names the project. Screen readers still get one. */}
        <h1 className="sr-only">{title}</h1>

        <RequestBar
          onSubmit={submit}
          busy={!plan}
          leftInset={sidebarOpen ? 300 : 0}
          defaultPreference={settings.defaultPreference}
          defaultMaxAgents={settings.defaultMaxAgents}
        />

        <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={updateSettings} />

        <AnimatePresence>
          {(error || notice || !explored) && (
            <motion.div
              key={error ? 'error' : notice ? `notice-${notice}` : 'hint'}
              role={error ? 'alert' : notice ? 'status' : undefined}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              style={{ left: `calc(50% + ${sidebarOpen ? 150 : 0}px)` }}
              className={`pointer-events-none fixed bottom-[86px] z-20 -translate-x-1/2 whitespace-nowrap rounded-full border px-3.5 py-2 text-[13px] ${
                error ? 'border-error/30 bg-error-wash text-error' : notice ? 'border-done-ink/25 bg-done-wash text-done-ink shadow-card' : 'border-line bg-surface text-dim shadow-card'
              }`}
            >
              {error ?? notice ?? 'Drag to rotate · scroll to zoom · click a marble'}
            </motion.div>
          )}
        </AnimatePresence>

        <Galaxy
          agents={agents}
          focusedId={focusedId}
          onFocus={focus}
          reduceMotion={reduceMotion}
          projectStatus={projectStatus}
          complete={complete}
          leftInset={sidebarOpen ? 300 : 0}
          dark={dark}
          hub={hub}
        />

        <AnimatePresence>
          {!detail && !connectOpen && !showApproval && !showDivision && (
            <motion.button
              key="connect-btn"
              type="button"
              onClick={() => openConnect()}
              aria-label="Connect an AI"
              title="Connect an AI"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="liquid-glass fixed right-5 top-5 z-30 flex h-11 cursor-pointer items-center gap-2 rounded-full pl-3 pr-4 text-[14px] font-medium text-ink transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
            >
              <span className="grid size-6 place-items-center rounded-full bg-acc text-surface">
                <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M8 3v10M3 8h10" />
                </svg>
              </span>
              Connect an AI
            </motion.button>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {pendingApproval && !showApproval && !detail && !connectOpen && (
            <motion.button
              key="review-btn"
              type="button"
              onClick={() => setApprovalOpen(true)}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="fixed right-5 top-[72px] z-30 flex h-11 cursor-pointer items-center gap-2 rounded-full bg-acc pl-4 pr-4 text-[14px] font-semibold text-surface shadow-card transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
            >
              Review plan
            </motion.button>
          )}
        </AnimatePresence>

        {plan && (
          <PlanApproval
            key={active.id}
            open={showApproval}
            request={request}
            plan={plan}
            steps={steps}
            preset={routing.preset}
            files={files[activeId] ?? []}
            planningTokens={active.planningTokens}
            headmasterName={hub.name}
            onApprove={approvePlan}
            onCancel={cancelPlan}
            onReconnect={openConnect}
            onClose={() => setApprovalOpen(false)}
          />
        )}

        <AnimatePresence>
          {complete && !showDivision && !detail && !connectOpen && (
            <motion.button
              key="division-btn"
              type="button"
              onClick={() => setDivisionOpen(true)}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="liquid-glass fixed right-5 top-[72px] z-30 flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-[14px] font-medium text-ink transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
            >
              Work division
            </motion.button>
          )}
        </AnimatePresence>

        {plan && (
          <WorkDivision
            key={`division-${active.id}`}
            open={showDivision}
            title={active.title}
            plan={plan}
            steps={steps}
            guard={guard}
            headmaster={hub}
            onClose={() => setDivisionOpen(false)}
          />
        )}

        <ConnectPanel
          open={connectOpen}
          initialKey={connectKey}
          onClose={() => setConnectOpen(false)}
          onConnect={connect}
          version={registryVersion}
          detection={detection}
          scanning={scanning}
          onScan={settings.detectAgents ? scan : undefined}
        />

        <DetailPanel detail={detail} onBack={() => setFocusedId(null)} isSample={isSample} guard={guard} hostStatus={active.hostStatus} headmaster={hub} onChangeHeadmaster={changeHeadmaster} onAnswer={answerQuiz} routing={routing} connectionProblem={detail?.kind === 'agent' ? CONNECTION_PROBLEMS.get(detail.agent.id) : undefined} onReconnect={openConnect} />
      </main>
    </MotionConfig>
  )
}



