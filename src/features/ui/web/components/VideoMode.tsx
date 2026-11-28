'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

type Caption = { timestamp: string; displayText: string; uncertainty: string }
type Artifact = { questionId: string; userRequest: string; brief: string; requiresHostReview: boolean }

/** Camera capture/inference stays in its owning service. This panel only presents and hands off requests. */
export default function VideoMode({ onClose, onPrepare, canPrepare }: { onClose: () => void; onPrepare: (text: string) => Promise<void>; canPrepare: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [caption,setCaption] = useState<Caption | null>(null)
  const [brief,setBrief] = useState('')
  const [sending,setSending] = useState(false)
  const [error,setError] = useState('')
  const close = useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    close.current?.focus()
    const receive = (e: MessageEvent) => {
      if(e.origin !== location.origin || e.source !== frame.current?.contentWindow || e.data?.type !== 'quorum-camera') return
      const {name,detail} = e.data
      if(name === 'quorum:output-cleared') setCaption(null)
      if(name === 'quorum:caption' && typeof detail?.displayText === 'string' && detail.displayText.length <= 1400) setCaption({timestamp:String(detail.timestamp),displayText:detail.displayText,uncertainty:String(detail.uncertainty || '').slice(0,400)})
      if(name === 'quorum:artifact-request') {
        const a=detail as Artifact
        if(typeof a?.userRequest === 'string' && a.userRequest.length <= 1000 && typeof a.brief === 'string' && a.brief.length <= 2000) setBrief(`User request: ${a.userRequest}\n\nCamera context (sampled and incomplete):\n${a.brief}\n\nUse only supplied sources; ask for missing notes, requirements or course rules before drafting.`)
      }
    }
    const escape = (e: KeyboardEvent) => {if(e.key === 'Escape') onClose()}
    addEventListener('message',receive);addEventListener('keydown',escape)
    return ()=>{removeEventListener('message',receive);removeEventListener('keydown',escape)}
  },[onClose])
  async function prepare() {
    if(!brief.trim() || sending || !canPrepare) return
    setSending(true);setError('')
    try {await onPrepare(brief);onClose()} catch {setError('Could not prepare the request. Check the connected agents.')} finally {setSending(false)}
  }
  function trapFocus(e: KeyboardEvent<HTMLElement>) {
    if(e.key !== 'Tab') return
    const controls=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),textarea,iframe'))
    const first=controls[0],last=controls.at(-1)
    if(e.shiftKey && document.activeElement===first){e.preventDefault();last?.focus()}
    else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus()}
  }
  return <section role="dialog" aria-modal="true" aria-label="Quorum camera mode" onKeyDown={trapFocus} className="fixed inset-2 z-[60] flex flex-col overflow-hidden rounded-2xl border border-line bg-ground shadow-card sm:inset-5">
    <header className="flex items-center justify-between gap-4 border-b border-line bg-surface px-5 py-3"><div><h2 className="font-semibold text-ink">Camera mode</h2><p className="text-xs text-dim">Show your work · ask questions · get useful answers in Quorum</p></div><button ref={close} type="button" onClick={onClose} className="rounded-lg border border-line px-3 py-2 text-sm text-ink">Close & stop camera</button></header>
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <iframe ref={frame} src="/api/camera/view" title="Camera controls and live video" allow="camera 'self'" className="min-h-[60vh] min-w-0 flex-1 border-0 bg-ground" />
      <aside aria-label="Camera output and workspace request" className="w-full overflow-auto border-t border-line bg-surface p-5 lg:w-[340px] lg:shrink-0 lg:border-l lg:border-t-0">
        <h3 className="text-sm font-semibold text-ink">Current answer</h3><div role="status" className="mt-3 whitespace-pre-wrap text-sm text-ink">{caption ? <><time className="mb-2 block text-xs text-dim">{new Date(caption.timestamp).toLocaleTimeString()}</time>{caption.displayText}{caption.uncertainty && <p className="mt-2 text-xs text-dim">{caption.uncertainty}</p>}</> : <p className="text-dim">Useful updates and answers appear here. Ask in the camera panel by typing or dictating into the question field.</p>}</div>
        <h3 className="mt-8 text-sm font-semibold text-ink">Create in workspace</h3><p className="mt-2 text-xs text-dim">Longer work follows Quorum’s normal request and plan approval. Add complete readable sources; camera memory does not retain every page.</p>
        <label htmlFor="camera-workspace-brief" className="mt-4 block text-xs text-dim">Review your request and visual context</label><textarea id="camera-workspace-brief" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={6000} rows={8} className="mt-2 w-full rounded-xl border border-line bg-ground p-3 text-sm text-ink" placeholder="Ask the camera to prepare a lesson or other document request, or write your request here." />
        <button type="button" disabled={!brief.trim() || sending || !canPrepare} onClick={()=>void prepare()} className="mt-3 w-full rounded-xl bg-acc px-4 py-3 text-sm font-semibold text-surface disabled:opacity-40">{sending ? 'Preparing…' : 'Prepare workspace plan'}</button>
        {!canPrepare && <p className="mt-2 text-xs text-dim">Real workspace execution requires the desktop backend. This browser preview uses sample orchestration; camera answers are real.</p>}
        <p className="mt-3 text-xs text-dim">Workspace planning and execution have separate API costs. Camera spending limits cover camera inference only. No agents launch from camera updates automatically.</p>{error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
      </aside>
    </div>
  </section>
}

