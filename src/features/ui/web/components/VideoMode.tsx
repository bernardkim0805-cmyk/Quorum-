'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

type Caption = { timestamp: string; displayText: string; uncertainty: string }
type Message = { id: string; role: 'user' | 'assistant'; text: string; timestamp: string }
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void; abort: () => void }

/** Presentation only. Capture, cadence, consent and inference remain in the camera service. */
export default function VideoMode({ onClose, onPrepare, canPrepare }: { onClose: () => void; onPrepare: (text: string) => Promise<void>; canPrepare: boolean }) {
  const voiceAction=useRef<(() => void) | null>(null)
  const frame=useRef<HTMLIFrameElement>(null),close=useRef<HTMLButtonElement>(null),recognition=useRef<Recognition | null>(null),voiceTimer=useRef<ReturnType<typeof setTimeout> | null>(null),log=useRef<HTMLDivElement>(null)
  const [messages,setMessages]=useState<Message[]>([]),[brief,setBrief]=useState(''),[text,setText]=useState(''),[tab,setTab]=useState<'chat' | 'workspace'>('chat'),[sending,setSending]=useState(false),[error,setError]=useState(''),[voiceConsent,setVoiceConsent]=useState(false),[listening,setListening]=useState(false),[readAloud,setReadAloud]=useState(false),[voiceStatus,setVoiceStatus]=useState(''),[cameraState,setCameraState]=useState('Camera off')
  function command(action:string,extra:Record<string,unknown>={}) {frame.current?.contentWindow?.postMessage({type:'quorum-camera-command',action,...extra},location.origin)}
  useEffect(()=>{
    close.current?.focus()
    const receive=(e:MessageEvent)=>{
      if(e.origin!==location.origin || e.source!==frame.current?.contentWindow || e.data?.type!=='quorum-camera')return
      const {name,detail}=e.data
      if(name==='quorum:output-cleared')setMessages([])
      if(name==='quorum:mic-request')voiceAction.current?.()
      if(name==='quorum:audio-state')setReadAloud(detail?.enabled === true)
      if(name==='quorum:camera-state'){setCameraState(detail?.camera==='off'?'Camera off':detail?.observation==='observing'?'Observing':detail?.observation==='paused'?'Paused · local preview':'Local preview');if(detail?.camera==='off'){recognition.current?.abort();setListening(false)}}
      if(name==='quorum:caption' && typeof detail?.displayText==='string' && detail.displayText.length<=1400){const c=detail as Caption;setMessages(m=>[...m,{id:crypto.randomUUID(),role:'assistant' as const,text:c.displayText+(c.uncertainty?'\n'+c.uncertainty:''),timestamp:c.timestamp}].slice(-20))}
      if(name==='quorum:user-question' && typeof detail?.text==='string' && detail.text.length<=1000)setMessages(m=>[...m,{id:crypto.randomUUID(),role:'user' as const,text:detail.text,timestamp:String(detail.timestamp)}].slice(-20))
      if(name==='quorum:artifact-request' && typeof detail?.userRequest==='string' && detail.userRequest.length<=1000 && typeof detail.brief==='string' && detail.brief.length<=2000){setBrief(`User request: ${detail.userRequest}\n\nCamera context (sampled and incomplete):\n${detail.brief}\n\nUse supplied visual context as incomplete evidence. Ask only for details essential to this request. Apply course rules to assessed submissions; ordinary explanations and lessons can proceed without unrelated policy questions.`);setTab('workspace')}
    }
    const escape=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape')onClose()}
    const hidden=()=>{if(document.hidden){recognition.current?.abort();setListening(false)}}
    addEventListener('message',receive);addEventListener('keydown',escape);document.addEventListener('visibilitychange',hidden)
    return ()=>{removeEventListener('message',receive);removeEventListener('keydown',escape);document.removeEventListener('visibilitychange',hidden);recognition.current?.abort();if(voiceTimer.current)clearTimeout(voiceTimer.current)}
  },[onClose])
  useEffect(()=>{log.current?.scrollTo({top:log.current.scrollHeight,behavior:'smooth'})},[messages])
  async function prepare(){if(!brief.trim()||sending||!canPrepare)return;setSending(true);setError('');try{await onPrepare(brief);onClose()}catch{setError('Could not prepare the request. Check connected agents.')}finally{setSending(false)}}
  function ask(){if(!text.trim())return;command('ask',{text:text.trim().slice(0,1000)});setText('');setError('')}
  function voice(){
    if(listening){recognition.current?.stop();return}
    if(!voiceConsent){setVoiceStatus('Allow browser voice input below first.');return}
    const api=window as unknown as {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition},Constructor=api.SpeechRecognition||api.webkitSpeechRecognition
    if(!Constructor){setVoiceStatus('Voice input is unavailable in this browser. Use Chrome, Mac dictation, or type.');return}
    const r=new Constructor();recognition.current=r;r.lang='en-US';r.continuous=false;r.interimResults=false
    r.onresult=e=>{const transcript=Array.from(e.results).map(row=>row[0]?.transcript||'').join(' ');setText(t=>(t+' '+transcript).trim().slice(0,1000));setVoiceStatus('Review the words, then Send. No AI request has been sent.')}
    r.onerror=()=>{setListening(false);setVoiceStatus('Voice input could not start. Check microphone permission or type your question.')}
    r.onend=()=>{setListening(false);if(voiceTimer.current)clearTimeout(voiceTimer.current)}
    try{r.start();setListening(true);setVoiceStatus('Listening · press Stop mic when finished.');voiceTimer.current=setTimeout(()=>r.stop(),30000)}catch{setListening(false);setVoiceStatus('Microphone unavailable. Type your question instead.')}
  }
  useEffect(()=>{voiceAction.current=voice})
  function trapFocus(e:KeyboardEvent<HTMLElement>){if(e.key!=='Tab')return;const c=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),textarea,iframe,input'));if(e.shiftKey&&document.activeElement===c[0]){e.preventDefault();c.at(-1)?.focus()}else if(!e.shiftKey&&document.activeElement===c.at(-1)){e.preventDefault();c[0]?.focus()}}
  return <section role="dialog" aria-modal="true" aria-label="Quorum camera mode" onKeyDown={trapFocus} className="fixed inset-2 z-[60] flex flex-col overflow-hidden rounded-[24px] border border-line bg-ground shadow-card sm:inset-5">
    <header className="flex items-center justify-between gap-4 border-b border-line bg-surface px-5 py-3"><div><h2 className="font-semibold text-ink">Camera mode <span className="ml-2 rounded-full bg-acc-wash px-2 py-1 text-xs font-normal text-acc">{cameraState}</span></h2><p className="mt-1 text-xs text-dim">Show your work. Ask as you go.</p></div><button ref={close} type="button" onClick={onClose} className="rounded-full border border-line px-4 py-2 text-sm text-ink">Close & end session</button></header>
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <iframe ref={frame} src="/api/camera/view" title="Live camera and call controls" allow="camera 'self'" className="min-h-[60vh] min-w-0 flex-1 border-0 bg-ground lg:min-h-0" />
      <aside aria-label="Camera conversation and workspace" className="flex min-h-0 w-full flex-col border-t border-line bg-surface lg:w-[360px] lg:shrink-0 lg:border-l lg:border-t-0">
        <div className="flex gap-2 border-b border-line p-3"><button type="button" aria-pressed={tab==='chat'} onClick={()=>setTab('chat')} className={`flex-1 rounded-full px-3 py-2 text-sm ${tab==='chat'?'bg-acc-wash text-acc':'text-dim'}`}>Conversation</button><button type="button" aria-pressed={tab==='workspace'} onClick={()=>setTab('workspace')} className={`flex-1 rounded-full px-3 py-2 text-sm ${tab==='workspace'?'bg-acc-wash text-acc':'text-dim'}`}>Workspace{brief?' · draft':''}</button></div>
        {tab==='chat'?<><div ref={log} aria-live="polite" className="min-h-[180px] flex-1 space-y-4 overflow-auto p-4">{messages.length?messages.map(m=><article key={m.id} className={`rounded-2xl p-3 text-sm ${m.role==='user'?'ml-6 bg-acc-wash text-ink':'mr-3 border border-line bg-ground text-ink'}`}><div className="mb-1 flex justify-between text-[11px] text-dim"><b>{m.role==='user'?'You':'Quorum'}</b><time>{new Date(m.timestamp).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></div><p className="whitespace-pre-wrap">{m.text}</p></article>):<div className="pt-8 text-center text-sm text-dim">A second pair of eyes.<p className="mt-2 text-xs">Open the camera, review session setup, then Start observing. Ask about what you’re showing whenever you need help.</p></div>}</div>
        <div className="border-t border-line p-4"><label htmlFor="camera-question" className="sr-only">Ask Quorum about the camera</label><textarea id="camera-question" value={text} maxLength={1000} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask()}}} rows={2} placeholder="What is this? Why did it bend?" className="w-full resize-none rounded-2xl border border-line bg-ground p-3 text-sm text-ink" /><div className="mt-2 flex gap-2"><button type="button" onClick={voice} aria-pressed={listening} className={`rounded-full border border-line px-4 py-2 text-sm ${listening?'bg-error-wash text-error':'text-ink'}`}>{listening?'Stop mic':'Use microphone'}</button><button type="button" onClick={ask} disabled={!text.trim()} className="ml-auto rounded-full bg-acc px-5 py-2 text-sm font-medium text-surface disabled:opacity-40">Send</button></div>
        <p role="status" className="mt-2 text-xs text-dim">{voiceStatus}</p><details className="mt-2 text-xs text-dim"><summary className="cursor-pointer">Voice options</summary><label className="mt-2 flex gap-2"><input type="checkbox" checked={voiceConsent} onChange={e=>{setVoiceConsent(e.target.checked);if(!e.target.checked){recognition.current?.abort();setListening(false)}}}/>Allow browser voice input. Audio may be processed by the browser’s online speech service.</label><label className="mt-2 flex gap-2"><input type="checkbox" checked={readAloud} onChange={e=>{setReadAloud(e.target.checked);command('speak',{enabled:e.target.checked})}}/>Read short answers aloud using a local device voice.</label><p className="mt-2">Voice input fills this draft; review and Send. Browser support varies. Typing and Mac/VoiceOS dictation remain available.</p></details></div></>:<div className="flex-1 overflow-auto p-4"><h3 className="text-sm font-semibold text-ink">Create something from this session</h3><p className="mt-2 text-xs text-dim">Ask for a lesson, explanation or other longer output. Add complete readable notes and review the draft below.</p><label htmlFor="camera-workspace-brief" className="mt-4 block text-xs text-dim">Request & camera context</label><textarea id="camera-workspace-brief" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={6000} rows={13} className="mt-2 w-full rounded-2xl border border-line bg-ground p-3 text-sm text-ink" placeholder="Your document request will appear here. You can also write one directly." /><button type="button" disabled={!brief.trim()||sending||!canPrepare} onClick={()=>void prepare()} className="mt-3 w-full rounded-full bg-acc px-4 py-3 text-sm font-semibold text-surface disabled:opacity-40">{sending?'Preparing…':'Prepare workspace plan'}</button>{!canPrepare&&<p className="mt-2 text-xs text-dim">Run npm run camera:preview for real workspace execution. This ordinary UI preview uses sample orchestration.</p>}<p className="mt-3 text-xs text-dim">Camera mode ends when the request goes to the normal workspace plan. Review and approve the plan before execution. Planning itself can use API tokens.</p><p className="mt-3 text-xs text-dim">Preview allowances: $0.75 camera + $0.25 workspace. Camera memory is sampled and incomplete; do not assume every page was transcribed.</p>{error&&<p role="alert" className="mt-2 text-sm text-error">{error}</p>}</div>}
      </aside>
    </div>
  </section>
}


