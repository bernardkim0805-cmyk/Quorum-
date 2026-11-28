'use client'

import { useEffect, useRef, useState } from 'react'
import type { VoiceCommand, VoiceResult } from '@/lib/voiceos'

const AGENTS = [
  { name: 'Gemini', initial: 'G', colour: '#76a9ff', role: 'Research', task: 'Audience, requirements, and evidence', share: 25, messages: ['I’ll identify the audience and turn the request into requirements.', 'Research brief ready: students need clear explanations, useful examples, and control over how much AI helps.'] },
  { name: 'Codex', initial: 'C', colour: '#70d9b2', role: 'Build', task: 'Architecture and implementation plan', share: 35, messages: ['I can work in parallel with research. I’ll map the API and the project structure.', 'Implementation outline ready: request intake → routing → approval → agent execution → shared result.'] },
  { name: 'Claude', initial: '✳', colour: '#e7ac88', role: 'Synthesize', task: 'Combine the research and build plan', share: 25, messages: ['I’m waiting for the research brief and architecture outline.', 'Both inputs are available. I’m combining them into a clear launch plan with milestones and ownership.'] },
  { name: 'GPT', initial: '◉', colour: '#c0a5ff', role: 'Review', task: 'Review the combined deliverable', share: 15, messages: ['I’ll review the combined plan after synthesis.', 'Review complete for this sample: responsibilities are clear, dependencies are explicit, and the next steps are ready to present.'] },
]
const INITIAL_REQUEST = 'Build a launch plan for an AI study companion. Research the audience, design the workflow, outline the API, and review the final plan.'

export default function DemoWorkspace({ onLive, onCamera, bindVoice }: { onLive: () => void; onCamera?: () => void; bindVoice: (handler: (command: VoiceCommand) => Promise<VoiceResult>) => void }) {
  const [project, setProject] = useState('AI study companion')
  const [request, setRequest] = useState(INITIAL_REQUEST)
  const [draft, setDraft] = useState('')
  const [phase, setPhase] = useState(0)
  const [running, setRunning] = useState(false)
  const [receivedVoice, setReceivedVoice] = useState(false)
  const [setup, setSetup] = useState(false)
  const [efficiency, setEfficiency] = useState(70)
  const [followups, setFollowups] = useState<string[]>([])
  const handler = useRef<(command: VoiceCommand) => Promise<VoiceResult>>(async () => ({ status: 'loading', message: 'Demo is loading.' }))

  function start(text?: string) {
    if (text?.trim()) setRequest(text.trim())
    setPhase(1); setRunning(true); setSetup(false); setFollowups([])
  }
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setPhase((value) => { if (value >= 5) { setRunning(false); return 5 } return value + 1 }), 2600)
    return () => clearInterval(timer)
  }, [running])
  handler.current = async (command) => {
    if (command.action === 'quorum_submit_task') setReceivedVoice(true)
    if (command.action === 'quorum_open_project') { if (command.args.project_name) setProject(command.args.project_name); return { status: 'opened', project_id: 'demo-project', message: 'Opened the demo project in Quorum. Agent replies here are simulated.' } }
    if (command.action === 'quorum_submit_task') { if (command.args.project_name) setProject(command.args.project_name); if (command.args.quality_percent !== undefined) setEfficiency(100 - command.args.quality_percent); start(command.args.instruction); return { status: 'demo_running', task_id: 'demo-project', message: 'Voice instructions received. Showing a simulated divided workflow in the Quorum demo.' } }
    if (command.action === 'quorum_list_projects') return { status: 'connected', message: 'Demo project open.', projects: [{ project_id: 'demo-project', name: project }] }
    if (command.action === 'quorum_cancel_task') { setRunning(false); return { status: 'paused', message: 'Demo playback paused.' } }
    return { status: running ? 'demo_running' : phase === 5 ? 'demo_complete' : 'demo_ready', message: 'Demo mode; agent replies are simulated.', project_name: project }
  }
  useEffect(() => { bindVoice((command) => handler.current(command)) }, [bindVoice])

  const stateFor = (index: number) => {
    if (!phase) return 'Ready'
    const begins = index < 2 ? 1 : index === 2 ? 3 : 4
    const ends = index < 2 ? 3 : index === 2 ? 4 : 5
    return phase >= ends ? 'Done' : phase >= begins ? 'Working' : 'Waiting'
  }
  const panel = 'rounded-2xl border border-white/[.09] bg-white/[.035]'
  return (
    <main className="fixed inset-0 z-[60] flex overflow-hidden bg-[#0b0e15] text-[#eef1fa]" style={{ fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }}>
      <aside className="flex w-[210px] shrink-0 flex-col border-r border-white/[.07] bg-[#10141e] px-4 py-6 max-lg:w-[175px]">
        <div className="mb-9 flex items-center gap-3 px-2"><span className="grid h-9 w-9 grid-cols-3 items-center gap-1 rounded-xl bg-white px-2"><i className="h-1.5 rounded-full bg-black"/><i className="h-1.5 rounded-full bg-black"/><i className="h-1.5 rounded-full bg-black"/></span><span className="text-xl font-semibold tracking-tight">Quorum</span></div>
        <button onClick={() => { setProject('New project'); setPhase(0); setRunning(false); setDraft('') }} className="mb-7 rounded-xl border border-white/10 px-3 py-3 text-left text-sm hover:bg-white/5">＋ New project</button>
        <button type="button" onClick={onCamera} className="mb-5 rounded-xl border border-[#7a9aff]/20 bg-[#7a9aff]/10 px-3 py-3 text-left text-sm text-[#b6c8ff]">Camera mode</button>
        <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-[.2em] text-[#6e7a91]">Workspace</p>
        <button className="rounded-xl border border-[#7a9aff]/20 bg-[#7a9aff]/10 px-3 py-3 text-left"><span className="block truncate text-sm font-medium">{project}</span><span className="mt-1 block text-xs text-[#9daecc]">{running ? 'Workflow in progress' : phase === 5 ? 'Sample complete' : 'Ready for your request'}</span></button>
        <div className="mt-7 px-2"><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#6e7a91]">Your team</p>{AGENTS.map((agent) => <div key={agent.name} className="mt-4 flex items-center gap-2 text-xs text-[#b7c1d5]"><span className="h-1.5 w-1.5 rounded-full" style={{background:agent.colour}}/>{agent.name}<span className="ml-auto text-[#68758b]">{agent.role}</span></div>)}</div>
        <div className="mt-auto rounded-xl border border-white/[.08] p-3"><div className="flex items-center gap-2 text-xs"><span className={`h-1.5 w-1.5 rounded-full ${receivedVoice ? 'bg-emerald-400' : 'bg-amber-300'}`}/>{receivedVoice ? 'Voice request received' : 'VoiceOS bridge ready'}</div><button onClick={() => setSetup(true)} className="mt-2 text-xs text-[#8eaaff]">Connect VoiceOS ↗</button></div>
        <button onClick={onLive} className="mt-4 px-2 text-left text-xs text-[#7d8ba3] hover:text-white">Open live workspace ↗</button>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col overflow-y-auto px-6 py-5">
        <header className="flex items-center justify-between gap-4"><div><div className="flex items-center gap-2 text-[11px] text-[#8b97ac]"><span>Workspace</span><span>/</span><span>{project}</span></div><h1 className="mt-2 text-2xl font-semibold tracking-tight">One request. A coordinated team.</h1></div><div className="flex items-center gap-3"><span className="rounded-full border border-amber-200/15 bg-amber-200/5 px-3 py-1.5 text-[10px] text-amber-100/80">DEMO · simulated agent replies</span><button onClick={() => { setPhase(0); setRunning(false); setFollowups([]) }} className="text-xs text-[#a5b2ca]">Reset</button></div></header>
        <div className={`${panel} mt-5 flex items-start gap-4 p-4`}><div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#8caaff]/15 text-[#a1b8ff]">◉</div><div className="min-w-0 flex-1"><div className="mb-1.5 flex items-center gap-2 text-[11px]"><span className="font-semibold text-[#a4baff]">{receivedVoice ? 'Received through the voice bridge' : 'VoiceOS · sample voice request'}</span><span className="text-[#626f87]">→ Quorum headmaster</span></div><p className="text-sm leading-relaxed text-[#dae1ef]">“{request}”</p></div><button onClick={() => start()} className="shrink-0 rounded-xl bg-[#92acff] px-4 py-2.5 text-xs font-semibold text-[#101625] hover:bg-[#b0c2ff]">{running ? 'Replay demo' : phase === 5 ? 'Replay demo' : 'Run demo'} ▷</button></div>
        <div className="mb-3 mt-5 flex items-center justify-between"><div className="flex items-center gap-3"><h2 className="text-sm font-semibold">Work division</h2><span className="text-[11px] text-[#718099]">4 agents · parallel research & build</span></div><span className="text-[11px] text-[#9aacce]">{phase === 5 ? 'Sample workflow complete' : running ? 'Coordinating…' : 'Proposed workflow'}</span></div>
        <div className="flex gap-2">{AGENTS.map((agent,index) => <div key={agent.name} className={`${panel} relative min-w-0 flex-1 p-3`} style={{borderTopColor:agent.colour,borderTopWidth:2}}><div className="flex items-center justify-between gap-2"><span className="text-[10px] text-[#75849d]">0{index+1} / {agent.role.toUpperCase()}</span><span className="text-[10px]" style={{color:stateFor(index)==='Working'?agent.colour:'#8190a7'}}>{stateFor(index)==='Working'?'● ':''}{stateFor(index)}</span></div><p className="mt-2 text-sm font-semibold">{agent.name}</p><p className="mt-1 min-h-8 text-[11px] leading-relaxed text-[#91a0b9]">{agent.task}</p><div className="mt-3 h-1 overflow-hidden rounded-full bg-white/5"><div className="h-full rounded-full transition-all duration-1000" style={{background:agent.colour,width:stateFor(index)==='Done'?'100%':stateFor(index)==='Working'?'55%':'8%'}}/></div><p className="mt-2 text-[10px] text-[#708099]">{index<2?'Runs in parallel':index===2?'← Research + build':'← Synthesis'} · {agent.share}% share</p></div>)}</div>
        <div className="mb-3 mt-5 flex items-center justify-between"><h2 className="text-sm font-semibold">Agent conversations <span className="ml-2 text-[11px] font-normal text-[#718099]">All chats, one view</span></h2><span className="text-[10px] text-[#718099]">Sample messages · no provider calls</span></div>
        <div className="grid min-h-[240px] flex-1 grid-cols-4 gap-3 max-xl:grid-cols-2">{AGENTS.map((agent,index) => <article key={agent.name} className={`${panel} flex min-w-0 flex-col overflow-hidden`}><header className="flex items-center gap-2 border-b border-white/[.06] p-3"><span className="grid h-7 w-7 place-items-center rounded-lg text-sm" style={{background:agent.colour+'18',color:agent.colour}}>{agent.initial}</span><div><h3 className="text-xs font-semibold">{agent.name}</h3><p className="text-[10px] text-[#6f7f99]">{agent.role} agent</p></div><span className="ml-auto h-1.5 w-1.5 rounded-full" style={{background:stateFor(index)==='Working'?agent.colour:'#47536a'}}/></header><div className="flex-1 space-y-3 p-3"><div className="rounded-xl bg-white/[.035] p-2.5"><p className="mb-1 text-[9px] font-medium uppercase tracking-wider text-[#7788a5]">Quorum → {agent.name}</p><p className="text-[11px] leading-relaxed text-[#b8c4d9]">{agent.task}. {index<2?'Start independently; share your findings.':'Use the previous agents’ outputs.'}</p></div><div className="rounded-xl border p-2.5" style={{borderColor:agent.colour+'20',background:agent.colour+'07'}}><p className="mb-1 text-[9px] font-medium uppercase tracking-wider" style={{color:agent.colour}}>{agent.name}</p><p className="text-[11px] leading-relaxed text-[#c5d0e2]">{stateFor(index)==='Done'?agent.messages[1]:agent.messages[0]}</p></div>{followups.map((text,i) => <div key={i} className="rounded-xl bg-white/5 p-2.5 text-[11px] text-[#b7c4db]"><span className="mb-1 block text-[9px] text-[#7f91b1]">USER FOLLOW-UP</span>{text}</div>)}{stateFor(index)==='Working'&&<p className="animate-pulse text-[10px]" style={{color:agent.colour}}>● ● ● &nbsp; Working on the sample…</p>}</div><footer className="border-t border-white/[.05] px-3 py-2 text-[9px] text-[#66758e]">{agent.share}% of sample workload · {index<2?'Independent branch':'Dependent step'}</footer></article>)}</div>
        {phase===5&&<div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-300/15 bg-emerald-300/5 px-4 py-3"><p className="text-xs text-emerald-100">✓ Demo deliverable assembled: research brief + implementation outline + launch plan + review.</p><span className="text-[10px] text-emerald-200/60">Simulated completion</span></div>}
        <form onSubmit={(event) => { event.preventDefault(); if (!draft.trim()) return; if (!phase) start(draft); else setFollowups((old)=>[...old,draft]); setDraft('') }} className={`${panel} mt-4 flex items-center gap-3 p-2.5`}><span className="px-2 text-[#8faaff]">⌘</span><input value={draft} onChange={(event)=>setDraft(event.target.value)} placeholder="Tell your team what to do, or dictate here with VoiceOS…" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-[#63728d]" aria-label="Message your team"/><label className="flex items-center gap-2 whitespace-nowrap text-[10px] text-[#a2b0c9]">Efficiency {efficiency}%<input type="range" min="0" max="100" value={efficiency} onChange={(event)=>setEfficiency(Number(event.target.value))} className="w-20 accent-[#93adff]"/></label><button className="rounded-lg bg-[#93adff] px-4 py-2 text-xs font-semibold text-[#101625]">Send ↑</button></form>
        <p className="mt-2 text-center text-[9px] text-[#5d6a82]">{efficiency}% token efficiency / {100-efficiency}% quality · Demo assignments and replies are illustrative.</p>
      </section>
      {setup&&<div className="absolute inset-0 z-10 grid place-items-center bg-black/60 backdrop-blur-sm"><section className="w-[440px] rounded-3xl border border-white/10 bg-[#151b29] p-7 shadow-2xl"><div className="flex items-center justify-between"><h2 className="text-xl font-semibold">Connect VoiceOS</h2><button onClick={()=>setSetup(false)} className="text-[#8998b2]">✕</button></div><p className="mt-3 text-sm leading-relaxed text-[#b2bfd4]">The Quorum MCP bridge is included. Install its folder in VoiceOS once, then speak directly to this workspace.</p><ol className="mt-5 space-y-3 text-sm text-[#c9d3e5]"><li>1. Open VoiceOS Settings → Agent Mode → Integrations.</li><li>2. Choose Install from folder.</li><li>3. Select the Quorum-VoiceOS folder in Downloads.</li><li>4. Say “Tell Quorum to build my project.”</li></ol><p className="mt-4 rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-[#91a2bf]">For the presentation, you can also dictate into the message box or press Run demo. Agent replies remain clearly marked as samples.</p><button onClick={()=>{ void window.quorumVoice?.openSetup?.() }} className="mt-5 w-full rounded-xl bg-[#93adff] py-3 text-sm font-semibold text-[#111827]">Open integration folder</button></section></div>}
    </main>
  )
}

