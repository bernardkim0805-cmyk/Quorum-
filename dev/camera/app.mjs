import { createBrowserCamera } from './browser.mjs'
import { createGestureGate } from './gestures.mjs'
import { createObservationLoop } from './observation.mjs'
import { createOutputGate, toVoiceOSResult } from './output.mjs'
const $ = id => document.getElementById(id)
const asset = path => new URL(path, document.baseURI).href
const config = await fetch(asset('config')).then(r=>r.json())
const camera = createBrowserCamera($('preview')), gate = createOutputGate()
const hostEvents=new Set(['quorum:camera-state','quorum:status','quorum:transcript','quorum:ended','quorum:mic-request','quorum:compose','quorum:caption','quorum:user-question','quorum:artifact-request','quorum:gesture','quorum:control'])
let session=null, enabled=false, busy=false, starting=false, ending=false, generation=0, history='', recognizer=null, lastVideoTime=-1, totalUsd=config.usage?.totalUsd||0, sessionUsd=0, calls=0, started=0, lastState=''
function emit(name,detail){
  window.dispatchEvent(new CustomEvent(name,{detail}))
  if(window.parent && window.parent!==window && hostEvents.has(name))window.parent.postMessage({type:'quorum-camera',name,detail},window.location.origin)
}
async function post(path,data){const response=await fetch(asset(path),{method:'POST',headers:{'Content-Type':'application/json','X-Quorum-Token':config.csrf},body:JSON.stringify(data)});const body=await response.json();if(!response.ok)throw Error(body.error||'request_failed');return body}
function activity(text){$('activity').textContent=text;emit('quorum:status',{text})}
function sync(){
  const state=observation.state();document.body.dataset.paused=String(state.paused)
  $('pause').disabled=!enabled||starting; $('mic').disabled=!enabled||starting||busy
  $('pause').ariaLabel=state.paused?'Resume camera':'Pause camera';$('pause').dataset.tip=state.paused?'Resume':'Pause'
  $('stateLabel').textContent=starting?'Connecting':state.paused?'Paused':enabled?'Camera live':'Camera off'
  $('activity').dataset.busy=String(busy)
  const fraction=Math.min(1,Math.max(totalUsd/config.limits.totalUsd,sessionUsd/config.limits.sessionUsd,calls/config.limits.calls,started?(performance.now()-started)/config.limits.durationMs:0))
  $('usageFill').style.width=Math.round(fraction*100)+'%';$('allowance').ariaValueNow=String(Math.round(fraction*100));$('allowance').dataset.near=String(fraction>.85)
  const stateEvent={camera:enabled?'preview':'off',observation:state.running?'observing':state.paused?'paused':'off',busy},serialized=JSON.stringify(stateEvent)
  if(serialized!==lastState){lastState=serialized;emit('quorum:camera-state',stateEvent)}
}
async function discardSession(){generation++;history='';const id=session;session=null;window.speechSynthesis?.cancel();if(id)await post('stop',{id}).catch(()=>{})}
async function ensureSession(ticket,state){
  if(session)return true
  const created=await post('session',{consent:true,observationConsent:true,mode:'workspace',executor:'openai',scope:'observation'})
  if(ticket!==generation||ending){await post('stop',{id:created.id});return false}
  session=created.id;if(state.paused)await post('pause',{id:session});return true
}
function updateUsage(m){totalUsd=m.totalUsd;sessionUsd=m.sessionUsd;calls=m.calls;sync()}
async function voice(audio){
  if(busy||starting||ending||!enabled)return
  if(config.learning){activity('Camera analysis is unavailable in Learning mode.');return}
  if(!config.configured){activity('The server API connection is not configured.');return}
  const ticket=generation;busy=true;activity('Transcribing…');sync();let text=''
  try{
    if(!await ensureSession(ticket,observation.state()))return
    const result=await post('transcribe',{id:session,...audio});updateUsage(result.metrics)
    if(ticket!==generation||ending)return
    text=result.text;emit('quorum:transcript',{text})
  }catch(e){const errors={no_speech_detected:'No speech detected. Please try again.',budget_limit:'Session allowance reached.',rate_limit:'One moment — please try again in a few seconds.'};if(!ending&&ticket===generation)activity(errors[e.message]||'Could not transcribe. Check the microphone and API connection.')}
  finally{busy=false;sync()}
  if(text&&ticket===generation&&!ending)await ask(text)
}
const observation=createObservationLoop({limits:config.limits,capture:async()=>{const frame=await camera.capture();return {timestamp:frame.timestamp,data:frame.previewUrl}},onStop:reason=>{if(!ending&&reason!=='ended')void end()},onError:()=>activity('Camera interrupted. End the session and try again.')})
async function open(){
  if(starting||enabled||ending)return
  starting=true;sync()
  try{await camera.start();if(ending){camera.stop();return}enabled=Boolean($('preview').srcObject);if(!enabled)throw Error();started=performance.now();observation.start();$('loading').hidden=true;activity('')}
  catch{camera.stop();enabled=false;$('loading').hidden=false;$('loadingText').textContent='Camera unavailable. Check the browser camera permission.';$('retry').hidden=false;document.querySelector('.orbit').hidden=true}
  finally{starting=false;sync()}
}
async function end(){if(ending)return;ending=true;camera.stop();enabled=false;observation.stop('ended');$('caption').hidden=true;gate.reset();sync();emit('quorum:ended',null);await discardSession()}
async function pause(){
  if(!enabled||starting)return
  const state=observation.state()
  try{
    if(state.paused){if(session)await post('resume',{id:session});$('preview').srcObject?.getVideoTracks().forEach(t=>{t.enabled=true});await $('preview').play();if(!observation.resume())throw Error('session_expired');activity('')}
    else{generation++;observation.pause();$('preview').pause();$('preview').srcObject?.getVideoTracks().forEach(t=>{t.enabled=false});window.speechSynthesis?.cancel();sync();if(session)await post('pause',{id:session});activity('')}
  }catch{activity('Session ended. Reopen Camera mode.')}finally{sync()}
}
function speak(result){
  const text=result.presentation?.spokenSummary;if(!text||!result.questionId)return
  const synth=window.speechSynthesis,voice=synth?.getVoices().find(v=>v.localService===true&&v.lang.startsWith('en'))
  if(voice&&window.SpeechSynthesisUtterance){synth.cancel();const speech=new window.SpeechSynthesisUtterance(text);speech.voice=voice;synth.speak(speech)}
}
async function ask(text){
  if(busy||starting||ending||!enabled)return
  if(typeof text!=='string'||!text.trim()||text.length>1000)return
  if(config.learning){activity('Camera analysis is unavailable in Learning mode.');return}
  if(!config.configured){activity('The server API connection is not configured.');return}
  const state=observation.state(),ticket=generation,displayEpoch=gate.epoch();let frames=observation.snapshot()
  if(!frames.length&&state.paused){activity('Resume to give me a fresh view.');return}
  busy=true;activity('Thinking…');sync()
  try{
    if(!frames.length){const frame=await camera.capture();frames=[{timestamp:frame.timestamp,data:frame.previewUrl}]}
    if(ticket!==generation||ending)return
    if(!await ensureSession(ticket,state))return
    const question=await post('question',{id:session,text:text.trim(),source:'ui'});emit('quorum:user-question',{text:text.trim(),timestamp:new Date().toISOString()})
    if(ticket!==generation||ending)return
    const result=await post('analyze',{id:session,mode:'workspace',goal:'Answer the user about what is visible or what happened in these camera samples.',history,frames,answerQuestion:true})
    updateUsage(result.metrics)
    if(ticket!==generation||ending||result.stale)return
    history=(result.presentation?.memory||result.observations||'').slice(-2000)
    emit('quorum:visual',result)
    if(gate.accept(result,displayEpoch)){$('caption').textContent=result.presentation?.spokenSummary||result.presentation?.text||result.observations;$('caption').hidden=false;emit('quorum:caption',toVoiceOSResult(result));speak(result)}
    if(result.artifactRequest)emit('quorum:artifact-request',result.artifactRequest)
    activity('')
  }catch(e){
    const messages={rate_limit:'One moment — please ask again in a few seconds.',budget_limit:'Session allowance reached.',paused_evidence_expired:'Resume to give me a fresh view.',session_expired:'Session ended. Reopen Camera mode.',provider_rate_or_credit_limit:'The API connection has reached its current limit.'}
    if(!ending&&ticket===generation)activity(messages[e.message]||'Could not answer. Please try again.')
  }finally{frames.length=0;busy=false;sync()}
}
const gesture=createGestureGate(g=>{if(!enabled)return;emit('quorum:gesture',g);if(g.gesture==='open_palm'){emit('quorum:control',{eventId:g.eventId,kind:'cancel',source:'gesture'});if(observation.state().running)void pause()}})
async function gestures(){try{const {FilesetResolver,GestureRecognizer}=await import('./vendor/vision_bundle.mjs');recognizer=await GestureRecognizer.createFromOptions(await FilesetResolver.forVisionTasks(asset('vendor/wasm')),{baseOptions:{modelAssetPath:asset('vendor/gesture_recognizer.task'),delegate:'CPU'},runningMode:'VIDEO',numHands:2})}catch{/* Buttons remain available if local gesture assets are missing. */}}
$('pause').onclick=pause;$('end').onclick=end;$('retry').onclick=open;$('mic').onclick=()=>emit('quorum:mic-request',null)
window.addEventListener('message',e=>{
  if(e.origin!==window.location.origin||e.source!==window.parent||e.data?.type!=='quorum-camera-command')return
  if(e.data.action==='ask')void ask(e.data.text)
  if(e.data.action==='voice')void voice(e.data.audio)
  if(e.data.action==='mic-state'){$('mic').dataset.listening=String(e.data.listening===true);$('mic').ariaLabel=e.data.listening?'Stop microphone':'Speak a question';if(!busy)activity(e.data.listening?'Listening… click the mic again to send':'')}
  if(e.data.action==='status')activity(String(e.data.text||'').slice(0,160))
  if(e.data.action==='end')void end()
})
document.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();emit('quorum:compose',null)}if(e.key==='Escape')void end();if(e.key==='Backspace'&&e.ctrlKey){gate.clear();$('caption').hidden=true}})
document.addEventListener('visibilitychange',()=>{if(document.hidden)void end()});window.addEventListener('pagehide',()=>{void end()})
setInterval(()=>{sync();const video=$('preview');if(!enabled||!observation.state().running||!recognizer||!video.videoWidth||video.currentTime===lastVideoTime)return;try{lastVideoTime=video.currentTime;const g=recognizer.recognizeForVideo(video,performance.now()).gestures.flat().filter(g=>['Open_Palm','Thumb_Up'].includes(g.categoryName)).sort((a,b)=>b.score-a.score)[0];gesture(g?({Open_Palm:'open_palm',Thumb_Up:'thumbs_up'})[g.categoryName]:'',g?.score||0,performance.now())}catch{recognizer=null}},120)
sync();await open();void gestures()


