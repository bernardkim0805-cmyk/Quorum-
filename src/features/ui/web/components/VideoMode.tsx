'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

type Recognition = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void; abort: () => void }

/** A separate camera surface. Quorum's existing workspace is left mounted underneath. */
export default function VideoMode({ onClose, onPrepare, canPrepare }: { dark?: boolean; onClose: () => void; onPrepare: (text: string) => Promise<void>; canPrepare: boolean }) {
  const frame=useRef<HTMLIFrameElement>(null),recognition=useRef<Recognition|null>(null),voiceTimer=useRef<ReturnType<typeof setTimeout>|null>(null),voiceAction=useRef<(()=>void)|null>(null),input=useRef<HTMLInputElement>(null),busy=useRef(false),listening=useRef(false)
  const [compose,setCompose]=useState(false),[text,setText]=useState(''),[brief,setBrief]=useState(''),[sending,setSending]=useState(false),[error,setError]=useState('')
  const reduce=useReducedMotion()
  function command(action:string,extra:Record<string,unknown>={}){frame.current?.contentWindow?.postMessage({type:'quorum-camera-command',action,...extra},location.origin)}
  function stopMic(){recognition.current?.abort();listening.current=false;command('mic-state',{listening:false});if(voiceTimer.current)clearTimeout(voiceTimer.current)}
  useEffect(()=>{
    const receive=(e:MessageEvent)=>{
      if(e.origin!==location.origin||e.source!==frame.current?.contentWindow||e.data?.type!=='quorum-camera')return
      const {name,detail}=e.data
      if(name==='quorum:ended')onClose()
      if(name==='quorum:mic-request')voiceAction.current?.()
      if(name==='quorum:compose')setCompose(true)
      if(name==='quorum:camera-state'){busy.current=detail?.busy===true;if(detail?.camera==='off'||detail?.observation==='paused'){recognition.current?.abort();listening.current=false;command('mic-state',{listening:false})}}
      if(name==='quorum:artifact-request'&&typeof detail?.userRequest==='string'&&detail.userRequest.length<=1000&&typeof detail.brief==='string'&&detail.brief.length<=2000)setBrief(`User request: ${detail.userRequest}\n\nCamera context (sampled and incomplete):\n${detail.brief}\n\nUse available sources. Ask only for essential missing information; apply course rules when work is assessed.`)
    }
    const keys=(e:KeyboardEvent)=>{if(e.key==='Escape'){command('end');onClose()}else if(e.key==='Enter'&&!(e.target instanceof HTMLInputElement)&&!brief){e.preventDefault();setCompose(true)}}
    const hidden=()=>{if(document.hidden){recognition.current?.abort();listening.current=false}}
    addEventListener('message',receive);addEventListener('keydown',keys);document.addEventListener('visibilitychange',hidden)
    return()=>{removeEventListener('message',receive);removeEventListener('keydown',keys);document.removeEventListener('visibilitychange',hidden);recognition.current?.abort();if(voiceTimer.current)clearTimeout(voiceTimer.current)}
  },[onClose,brief])
  useEffect(()=>{if(compose)input.current?.focus()},[compose])
  function voice(){
    if(listening.current){stopMic();return}
    if(busy.current)return
    const api=window as unknown as {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition},Constructor=api.SpeechRecognition||api.webkitSpeechRecognition
    if(!Constructor){setCompose(true);command('status',{text:'Voice input unavailable in this browser. Type a question instead.'});return}
    const r=new Constructor();recognition.current=r;r.lang='en-US';r.continuous=false;r.interimResults=false
    r.onresult=e=>{const text=Array.from(e.results).map(row=>row[0]?.transcript||'').join(' ').trim();if(text)command('ask',{text:text.slice(0,1000)})}
    r.onerror=()=>{listening.current=false;command('mic-state',{listening:false});command('status',{text:'Microphone unavailable. Press Enter to type.'});setCompose(true)}
    r.onend=()=>{listening.current=false;command('mic-state',{listening:false});if(voiceTimer.current)clearTimeout(voiceTimer.current)}
    try{r.start();listening.current=true;command('mic-state',{listening:true});voiceTimer.current=setTimeout(()=>r.stop(),30000)}catch{setCompose(true);command('status',{text:'Microphone unavailable. Type a question instead.'})}
  }
  useEffect(()=>{voiceAction.current=voice})
  function ask(){if(!text.trim()||busy.current)return;command('ask',{text:text.trim().slice(0,1000)});setText('');setCompose(false)}
  async function prepare(){if(sending||!brief.trim()||!canPrepare)return;setSending(true);try{await onPrepare(brief);command('end');onClose()}catch{setError('Could not prepare the plan. Check your connected agent.')}finally{setSending(false)}}
  return <motion.section role="dialog" aria-modal="true" aria-label="Quorum camera mode" initial={reduce?false:{opacity:0,scale:.985,y:12}} animate={{opacity:1,scale:1,y:0}} transition={{duration:.28,ease:[.16,1,.3,1]}} className="fixed inset-2 z-[70] overflow-hidden rounded-[24px] border border-white/10 bg-[#0b0e15] shadow-2xl sm:inset-4">
    <iframe ref={frame} src="/api/camera/view" title="Camera video and call controls" allow="camera 'self'" className="absolute inset-0 h-full w-full border-0" />
    <AnimatePresence>{compose&&<motion.form key="compose" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:6}} transition={{duration:reduce?0:.18}} onSubmit={e=>{e.preventDefault();ask()}} className="absolute bottom-[150px] left-1/2 flex w-[min(560px,85%)] -translate-x-1/2 items-center gap-2 rounded-2xl border border-white/15 bg-[#151c2b]/95 p-2 shadow-2xl backdrop-blur-xl"><input ref={input} aria-label="Ask about the camera" value={text} onChange={e=>setText(e.target.value)} maxLength={1000} placeholder="Ask about what you’re showing…" className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-[#8c9bb5]"/><button type="submit" disabled={!text.trim()} aria-label="Send question" className="grid size-9 place-items-center rounded-xl bg-[#b4c9ff] text-[#172440] transition hover:bg-[#d3dfff] disabled:opacity-30">↑</button></motion.form>}</AnimatePresence>
    <AnimatePresence>{brief&&<motion.aside key="artifact" initial={{opacity:0,x:24}} animate={{opacity:1,x:0}} exit={{opacity:0,x:24}} transition={{duration:reduce?0:.25}} aria-label="Requested workspace output" className="absolute inset-y-4 right-4 flex w-[min(360px,90%)] flex-col rounded-2xl border border-white/15 bg-[#151b29]/95 p-5 text-[#e6edfc] shadow-2xl backdrop-blur-xl"><header className="flex items-center justify-between"><h2 className="text-sm font-semibold">Your workspace request</h2><button onClick={()=>setBrief('')} aria-label="Dismiss workspace request" className="rounded-lg px-2 py-1 text-[#9baac5] hover:bg-white/10">×</button></header><textarea aria-label="Review workspace request" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={6000} className="my-4 min-h-0 flex-1 resize-none rounded-xl border border-white/10 bg-black/15 p-3 text-sm outline-none focus:border-[#8daaff]"/><button onClick={()=>void prepare()} disabled={!canPrepare||sending} className="rounded-xl bg-[#a9c0ff] px-4 py-3 text-sm font-medium text-[#15213b] transition hover:bg-[#c7d7ff] disabled:opacity-40">{sending?'Preparing…':'Review plan in Quorum'}</button>{error&&<p role="alert" className="mt-3 text-xs text-red-200">{error}</p>}</motion.aside>}</AnimatePresence>
  </motion.section>
}
