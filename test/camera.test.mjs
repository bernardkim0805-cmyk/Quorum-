import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { createFrameWindow, createObservationLoop } from '../src/features/camera/observation.mjs'
import { createVisionService, validateInput, LIMITS } from '../src/features/camera/core.mjs'
import { createLocalExecutor, createOpenAIExecutor, OPENAI_PRICING } from '../src/features/camera/executors.mjs'
import { createGestureGate } from '../src/features/camera/gestures.mjs'
import { createOutputGate, toVoiceOSResult } from '../src/features/camera/output.mjs'
const presentation = (text = 'A visible structure. Check its support.', kind = 'update') => ({kind,text,spokenSummary:'Check the support.',uncertainty:'',memory:'A visible structure.',artifactBrief:''})
// Minimal JPEG header for validator tests only; provider calls are injected.
const jpeg = Buffer.from([255,216,255,192,0,17,8,0,64,0,64,3,1,17,0,2,17,0,3,17,0,255,217])
const input = () => ({ mode: 'workspace', goal: 'Check this project', history: '', frames: [{ timestamp: new Date().toISOString(), data: 'data:image/jpeg;base64,' + jpeg.toString('base64') }] })
function setup(fetchImpl = async () => ({ ok: true, json: async () => ({ status: 'completed', usage: { input_tokens: 100, output_tokens: 50 }, output: [{ content: [{ type: 'output_text', text: JSON.stringify(presentation()) }] }] }) })) {
  let time = 0
  const ledgerPath = join(mkdtempSync(join(tmpdir(), 'quorum-camera-test-')), 'ledger.json')
  return { service: createVisionService({ executor: createOpenAIExecutor({key:'synthetic',fetchImpl}), ledgerPath, now: () => time }), advance: n => time += n, ledgerPath }
}
test('consent and Learning mode fail closed before provider access', async () => {
  const { service } = setup(() => assert.fail('No outbound call allowed'))
  assert.throws(() => service.start({ mode: 'workspace', consent: false }), /consent/)
  assert.throws(() => service.start({ mode: 'learning', consent: true }), /learning/)
  assert.throws(() => validateInput({ ...input(), mode: 'learning' }), /learning/)
})
test('only bounded JPEG data accepted; URLs and oversized dimensions rejected', () => {
  assert.throws(() => validateInput({ ...input(), frames: [{ timestamp: new Date().toISOString(), data: 'https://example.com/private' }] }), /frame/)
  const b = Buffer.from(jpeg); b.writeUInt16BE(4096, 9)
  assert.throws(() => validateInput({ ...input(), frames: [{ timestamp: new Date().toISOString(), data: 'data:image/jpeg;base64,' + b.toString('base64') }] }), /dimensions/)
})
test('usage, cadence, session expiration and stop are enforced', async () => {
  const { service, advance } = setup(), { id } = service.start({ mode: 'workspace', consent: true })
  const result = await service.analyze(id, input())
  assert.equal(result.metrics.costUsd, 0.00035)
  assert.equal(result.metrics.costProvenance, 'list_price_estimate')
  assert.equal(result.metrics.pricingVersion, OPENAI_PRICING.pricingVersion)
  await assert.rejects(service.analyze(id, input()), /rate_limit/)
  advance(LIMITS.durationMs)
  await assert.rejects(service.analyze(id, input()), /expired/)
  service.stop(id)
})
test('held gesture emits once; brief tracking loss does not repeat; release rearms', () => {
  const events = [], gate = createGestureGate(e => events.push(e))
  for (let t = 0; t < 2000; t += 80) gate('thumbs_up', .95, t)
  assert.equal(events.length, 1)
  gate('', 0, 2000); gate('thumbs_up', .95, 2080); gate('thumbs_up', .95, 2240)
  assert.equal(events.length, 1)
  gate('', 0, 2400); gate('', 0, 2720); gate('thumbs_up', .95, 2800); gate('thumbs_up', .95, 2960)
  assert.equal(events.length, 2)
})
test('unknown failed attempts retain budget across restart and stop paid calls', async () => {
  let calls = 0
  const s = setup(async () => { calls++; throw Error('secret provider body') })
  const { id } = s.service.start({ consent: true, mode: 'workspace' })
  for (let i = 0; i < 10; i++) { await assert.rejects(s.service.analyze(id, input()), /unavailable/); s.advance(5000) }
  await assert.rejects(s.service.analyze(id, input()), /budget/)
  assert.equal(calls, 10)
  assert.ok(Math.abs(JSON.parse(readFileSync(s.ledgerPath)).reservedOrSpentUsd - .5) < .00001)
  const resumed = createVisionService({ executor: createOpenAIExecutor({ key:'synthetic', fetchImpl:async () => { throw Error() } }), ledgerPath: s.ledgerPath })
  assert.ok(resumed.start({ consent: true, mode: 'workspace' }).id)
})
test('stop aborts in-flight requests and prevents late output', async () => {
  let release
  const s = setup(async () => new Promise(resolve => { release = resolve }))
  const { id } = s.service.start({ consent: true, mode: 'workspace' })
  const pending = s.service.analyze(id, input()); s.service.stop(id)
  release({ ok: true, json: async () => ({ status: 'completed', output: [] }) })
  await assert.rejects(pending, /cancelled/)
})

test('temporal analysis allows twelve frames but rejects thirteen', async () => {
  const data = input(); data.frames = Array.from({length:12},()=>data.frames[0])
  assert.equal(validateInput(data).frames.length,12)
  const {service} = setup()
  const {id} = service.start({consent:true, mode:'workspace', scope:'observation', observationConsent:true})
  assert.equal((await service.analyze(id,data)).metrics.framesSent,12)
  data.frames.push(data.frames[0])
  assert.throws(() => validateInput(data), /invalid_frames/)
})

test('observation needs separate consent, and a single-image session cannot submit a sequence', async () => {
  const {service} = setup()
  assert.throws(()=>service.start({consent:true, mode:'workspace',scope:'observation'}),/observation_consent_required/)
  assert.throws(()=>service.start({consent:true, mode:'learning',scope:'observation',observationConsent:true}),/learning_camera_blocked/)
  const {id}=service.start({consent:true, mode:'workspace'})
  const data=input();data.frames.push(data.frames[0])
  await assert.rejects(service.analyze(id,data),/observation_consent_required/)
})

test('temporal frames must be chronological and span at most thirty seconds',()=>{
  const data=input(), first=data.frames[0]
  data.frames=[{...first,timestamp:new Date(10000).toISOString()},{...first,timestamp:new Date(0).toISOString()}]
  assert.throws(()=>validateInput(data),/unordered_frames/)
  data.frames=[{...first,timestamp:new Date(0).toISOString()},{...first,timestamp:new Date(31000).toISOString()}]
  assert.throws(()=>validateInput(data),/evidence_window_exceeded/)
})

test('service uses injected executor and never fetches a provider', async () => {
  const oldFetch = globalThis.fetch; globalThis.fetch = () => assert.fail('Service must not fetch')
  let calls = 0
  try {
    const executor = { id:'registered-vision-42', billing:'local', async analyze(data, signal) { calls++; assert.equal(data.frames.length, 1); assert.ok(signal instanceof AbortSignal); return {text:'Visible project',usage:{inputTokens:null,outputTokens:null},cost:{usd:null,provenance:'local'}} } }
    const service = createVisionService({ executor, ledgerPath:join(mkdtempSync(join(tmpdir(),'quorum-inject-')),'ledger.json') })
    const {id} = service.start({consent:true,mode:'workspace'})
    assert.equal(calls,0)
    const result = await service.analyze(id,input())
    assert.equal(calls,1); assert.equal(result.executorId,executor.id); assert.equal(result.metrics.costProvenance,'local'); assert.equal(result.metrics.costUsd,null); assert.equal(result.metrics.sessionUsd,0)
  } finally { globalThis.fetch = oldFetch }
})

test('local executor fails without automatic OpenAI fallback and rejects nonlocal endpoints', async () => {
  assert.throws(() => createLocalExecutor({baseUrl:'https://example.com'}), /local_url_invalid/)
  assert.throws(() => createLocalExecutor({baseUrl:'http://user:password@127.0.0.1'}), /local_url_invalid/)
  const seen = []
  const executor = createLocalExecutor({model:'test-vision',fetchImpl:async url => {seen.push(String(url)); throw Error('offline')}})
  const service = createVisionService({executor,ledgerPath:join(mkdtempSync(join(tmpdir(),'quorum-local-')),'ledger.json')})
  const {id} = service.start({consent:true,mode:'workspace'})
  await assert.rejects(service.analyze(id,input()),/provider_unavailable/)
  assert.deepEqual(seen,['http://127.0.0.1:11434/api/show'])
})

test('local vision uses base64 images, reports local cost, and honors cancellation signal', async () => {
  const controller = new AbortController(), seen = []
  const executor = createLocalExecutor({model:'installed-vision',fetchImpl:async(url,options)=>{
    assert.equal(options.signal,controller.signal); assert.equal(options.redirect,'error'); seen.push(JSON.parse(options.body))
    return {ok:true,json:async()=>String(url).endsWith('/api/show')?{capabilities:['vision']}:{done:true,message:{content:'An object'},prompt_eval_count:17,eval_count:5}}
  }})
  const r = await executor.analyze(input(),controller.signal)
  assert.equal(seen[1].messages[1].images.length,1)
  assert.equal(r.cost.provenance,'local'); assert.equal(r.cost.usd,null); assert.equal(r.usage.inputTokens,17)
})

test('local adapter rejects nonvision and cloud-backed model metadata before image submission', async () => {
  for (const info of [{capabilities:['completion']},{capabilities:['vision'],remote_host:'https://ollama.com'}]) {
    let calls=0
    const executor=createLocalExecutor({model:'test',fetchImpl:async()=>{calls++;return {ok:true,json:async()=>info}}})
    await assert.rejects(executor.analyze(input(),new AbortController().signal),/local_vision_required/)
    assert.equal(calls,1)
  }
})

test('camera mode auto-starts locally, analyzes only an explicit question, and pause/end control the tracks',async()=>{
  const source=readFileSync(new URL('../dev/camera/app.mjs',import.meta.url),'utf8').replace(/^import .*\n/gm,'')
  const elements=new Map(),timers=[],listeners=new Map(),requests=[],events=[];let time=0
  const track={enabled:true,stopped:false},parent={postMessage:e=>events.push(e)}
  function element(id){if(!elements.has(id))elements.set(id,{textContent:'',hidden:false,disabled:false,dataset:{},style:{},videoWidth:640,currentTime:0,async play(){this.paused=false},pause(){this.paused=true}});return elements.get(id)}
  const context=vm.createContext({console,URL,performance:{now:()=>time},CustomEvent:class{},createOutputGate,toVoiceOSResult,document:{baseURI:'http://camera.test/',body:{dataset:{}},getElementById:element,querySelector:()=>element('orbit'),addEventListener:(name,fn)=>listeners.set(name,fn)},window:{parent,location:{origin:'http://camera.test'},dispatchEvent(){},addEventListener:(name,fn)=>listeners.set(name,fn)},setInterval:fn=>{timers.push(fn);return fn},createObservationLoop:options=>createObservationLoop({...options,now:()=>time,schedule:fn=>{timers.push(fn);return fn},cancelSchedule:fn=>{const index=timers.indexOf(fn);if(index>=0)timers.splice(index,1)}}),createGestureGate:()=>()=>{},createBrowserCamera:()=>({async start(){element('preview').srcObject={getVideoTracks:()=>[track]}},stop(){track.stopped=true;element('preview').srcObject=null},async capture(){return {timestamp:new Date(time).toISOString(),previewUrl:input().frames[0].data}}}),fetch:async(path,options)=>{
    const route=new URL(path).pathname
    if(route==='/config')return {json:async()=>({configured:true,csrf:'test',limits:LIMITS,usage:{totalUsd:0}})}
    const data=JSON.parse(options.body);requests.push({route,data})
    return {ok:true,json:async()=>route==='/session'?{id:'session'}:route==='/question'?{questionId:'q'}:route==='/analyze'?{questionId:'q',occurredAt:new Date(time).toISOString(),presentation:presentation('Short answer','answer'),observations:'Short answer',metrics:{calls:1,totalUsd:.001,sessionUsd:.001}}:{stopped:true}}
  }})
  await vm.runInContext('(async()=>{'+source+'})()',context)
  assert.ok(element('preview').srcObject,'opening Camera mode starts the camera without another app prompt')
  for(let i=0;i<40;i++){time+=500;for(const timer of [...timers])await timer()}
  assert.equal(requests.length,0,'watching alone must not create an AI session or send frames')
  listeners.get('message')({origin:'http://camera.test',source:parent,data:{type:'quorum-camera-command',action:'ask',text:'What happened?'}})
  await new Promise(setImmediate)
  const analyses=requests.filter(r=>r.route==='/analyze');assert.equal(analyses.length,1);assert.ok(analyses[0].data.frames.length>2&&analyses[0].data.frames.length<=12)
  for(let i=0;i<20;i++){time+=500;for(const timer of [...timers])await timer()}
  assert.equal(requests.filter(r=>r.route==='/analyze').length,1)
  await element('pause').onclick();assert.equal(track.enabled,false);assert.equal(element('preview').paused,true);assert.equal(element('pause').ariaLabel,'Resume camera')
  await element('pause').onclick();assert.equal(track.enabled,true);assert.equal(element('preview').paused,false)
  await element('end').onclick();assert.equal(track.stopped,true);assert.equal(element('preview').srcObject,null);assert.ok(events.some(e=>e.name==='quorum:ended'))
})
test('frame window bounds age, count and bytes, and selects ordered frames including endpoints',()=>{
  const window=createFrameWindow({maxFrames:60,maxBytes:100000,windowMs:30000})
  for(let i=0;i<120;i++) window.add({timestamp:new Date(i*500).toISOString(),data:'frame'+i},i*500)
  assert.equal(window.stats().frames,60)
  const selected=window.select(59500,12)
  assert.equal(selected.length,12);assert.equal(selected[0].data,'frame60');assert.equal(selected.at(-1).data,'frame119')
  assert.equal(window.select(100000,12).length,0)
  const small=createFrameWindow({maxBytes:10});small.add({timestamp:'a',data:'123456'},0);small.add({timestamp:'b',data:'123456'},1)
  assert.equal(small.stats().frames,1);assert.equal(small.stats().bytes,6);small.clear();assert.equal(small.stats().bytes,0)
})

test('observation samples locally over time but no timer can invoke an executor',async()=>{
  let time=0,captures=0,calls=0
  const loop=createObservationLoop({now:()=>time,schedule:()=>1,cancelSchedule(){},capture:async()=>{captures++;return {timestamp:new Date(time).toISOString(),data:'frame'+time}},analyze:()=>{calls++;assert.fail('No timer may analyze')}})
  await loop.tick();assert.equal(captures,0);assert.equal(loop.start(),true);assert.equal(loop.start(),false)
  for(let i=0;i<=120;i++){time=i*500;await loop.tick()}
  assert.equal(calls,0);assert.ok(captures>100);assert.equal(loop.snapshot().length,12);assert.ok(loop.state().frames<=60)
  loop.stop();assert.equal(loop.state().frames,0);time+=5000;await loop.tick();assert.equal(calls,0)
})

test('a late local capture is discarded after stop',async()=>{
  let release
  const loop=createObservationLoop({schedule:()=>1,cancelSchedule(){},capture:()=>new Promise(resolve=>release=resolve)})
  loop.start();const pending=loop.tick();loop.stop('consent_revoked');release({timestamp:new Date().toISOString(),data:'x'});await pending
  assert.equal(loop.state().bytes,0);assert.equal(loop.state().running,false)
})

test('local observation expires and capture failure stops without retries',async()=>{
  let time=0,captures=0;const reasons=[]
  const loop=createObservationLoop({now:()=>time,schedule:()=>1,cancelSchedule(){},capture:async()=>{captures++;throw Error('device lost')},onStop:r=>reasons.push(r),onError(){}})
  loop.start();await loop.tick();await loop.tick();assert.equal(captures,1)
  loop.start();time=300000;await loop.tick();assert.equal(loop.state().frames,0);assert.deepEqual(reasons,['capture_failed','duration_limit'])
})
test('pause freezes sampling, expires retained evidence, and resume preserves the original deadline', async()=>{
  let time=0,captures=0,calls=0;const stops=[]
  const loop=createObservationLoop({now:()=>time,schedule:()=>1,cancelSchedule(){},capture:async()=>{captures++;return {timestamp:new Date(time).toISOString(),data:'x'}},analyze:async()=>{calls++;return {}},onResult(){},onStop:r=>stops.push(r)})
  loop.start();await loop.tick();time=5000;await loop.tick();assert.equal(calls,0)
  assert.equal(loop.pause(),true);const count=captures
  time=10000;await loop.tick();assert.equal(captures,count);assert.equal(calls,0);assert.ok(loop.snapshot().length)
  time=36000;await loop.tick();assert.equal(loop.snapshot().length,0)
  assert.equal(loop.resume(),true);await loop.tick();assert.equal(captures,count+1)
  time=300000;await loop.tick();assert.equal(loop.state().running,false);assert.deepEqual(stops,['duration_limit'])
})

test('paused questions are explicit, correlated, and retain the same cost and cadence limits',async()=>{
  const s=setup(),{id}=s.service.start({consent:true,mode:'workspace',scope:'observation',observationConsent:true})
  s.service.interrupt(id)
  await assert.rejects(s.service.analyze(id,input()),/observation_paused/)
  const q=s.service.question(id,{text:'Why did it bend?',source:'voiceos'})
  const result=await s.service.analyze(id,{...input(),answerQuestion:true})
  assert.equal(result.questionId,q.questionId);assert.equal(result.metrics.calls,1)
  assert.equal(s.service.latest(id,q.questionId).status,'ready')
  s.service.resume(id);await assert.rejects(s.service.analyze(id,input()),/rate_limit/)
  s.advance(5000);await s.service.analyze(id,input())
  assert.equal(s.service.latest(id,q.questionId).result.questionId,q.questionId)
  s.advance(300000);assert.throws(()=>s.service.resume(id),/expired/)
})

test('a new question suppresses the previous in-flight answer and passes question data to the executor',async()=>{
  let release,seen
  const executor={id:'registered',billing:'local',analyze:async data=>{seen=data;return new Promise(r=>release=r)}}
  const service=createVisionService({executor,ledgerPath:join(mkdtempSync(join(tmpdir(),'question-')),'ledger.json')})
  const {id}=service.start({consent:true,mode:'workspace'})
  const first=service.question(id,{text:'What is this?'})
  const pending=service.analyze(id,input());assert.equal(seen.question.id,first.questionId)
  const second=service.question(id,{text:'How do I fix it?'})
  release({text:'Old answer',presentation:presentation('Old answer','answer'),usage:{inputTokens:null,outputTokens:null},cost:{usd:null,provenance:'local'}})
  const result=await pending;assert.equal(result.stale,true);assert.equal(result.questionId,first.questionId)
  assert.equal(service.latest(id,first.questionId).result,null);assert.equal(service.latest(id,second.questionId).status,'pending')
})

test('output filtering hides unchanged, duplicate, stale and pre-clear responses but allows distinct questions',()=>{
  const gate=createOutputGate(),result={observations:'Useful change',presentation:presentation('Useful change')}
  assert.equal(gate.accept(result),true);assert.equal(gate.accept(result),false)
  assert.equal(gate.accept({...result,presentation:presentation('','unchanged')}),false)
  const before=gate.epoch();gate.clear()
  assert.equal(gate.accept({...result,questionId:'q1'},before),false)
  assert.equal(gate.accept({...result,questionId:'q1'}),true)
  assert.equal(gate.accept({...result,questionId:'q2'}),true)
  assert.equal(gate.accept({...result,questionId:'q3',stale:true}),false)
})

test('OpenAI uses structured concise output and explicit question data without exposing credentials in results',async()=>{
  let request
  const executor=createOpenAIExecutor({key:'synthetic-secret',fetchImpl:async(url,options)=>{
    request=JSON.parse(options.body)
    return {ok:true,json:async()=>({status:'completed',usage:{input_tokens:100,output_tokens:50},output:[{content:[{type:'output_text',text:JSON.stringify(presentation('Use a wider base.','answer'))}]}]})}
  }})
  const result=await executor.analyze({...input(),question:{id:'q',text:'Why does it tilt?',source:'ui',occurredAt:new Date().toISOString()}},new AbortController().signal)
  assert.equal(request.text.format.type,'json_schema');assert.equal(request.text.format.strict,true)
  assert.equal(JSON.parse(request.input[0].content[0].text).question.text,'Why does it tilt?')
  assert.equal(result.presentation.text,'Use a wider base.');assert.equal(result.cost.pricingVersion,OPENAI_PRICING.pricingVersion)
  assert.ok(!JSON.stringify(result).includes('synthetic-secret'))
})

test('document handoff needs an explicit question and VoiceOS projection omits frames and internal memory',async()=>{
  let time=0
  const executor={id:'registered',billing:'local',async analyze(){return {text:'Document request',presentation:{...presentation('Prepare the lesson in Quorum.','artifact_request'),artifactBrief:'Use the complete supplied notes.',memory:'private working memory'},usage:{inputTokens:null,outputTokens:null},cost:{usd:null,provenance:'local'}}}}
  const service=createVisionService({executor,now:()=>time,ledgerPath:join(mkdtempSync(join(tmpdir(),'artifact-')),'ledger.json')})
  const {id}=service.start({consent:true,mode:'workspace'})
  const unasked=await service.analyze(id,input());assert.equal(unasked.artifactRequest,null);assert.equal(unasked.presentation.kind,'question')
  time=5000;const q=service.question(id,{text:'Prepare a lesson from my notes'})
  const result=await service.analyze(id,input());assert.equal(result.artifactRequest.questionId,q.questionId)
  assert.equal(result.artifactRequest.requiresHostReview,true)
  const projected=toVoiceOSResult(result);assert.equal(projected.destination,'quorum_workspace');assert.equal(projected.requestId,q.questionId)
  assert.ok(!JSON.stringify(projected).includes('private working memory'));assert.equal(projected.frames,undefined)
})




test('speech input verifies PCM format, duration and silence before a paid call',async()=>{
  const {validateSpeech}=await import('../src/features/camera/speech.mjs')
  const {encodeSpeechWav}=await import('../src/features/ui/web/lib/camera-recording.ts')
  const wav=encodeSpeechWav([Float32Array.from({length:48000},(_,i)=>.1*Math.sin(i/15))],48000)
  assert.equal(wav.length,32044);const data={mimeType:'audio/wav',data:Buffer.from(wav).toString('base64')}
  assert.equal(validateSpeech(data).seconds,1)
  const altered=Buffer.from(wav);altered.writeUInt32LE(8000,24);assert.throws(()=>validateSpeech({...data,data:altered.toString('base64')}),/invalid_audio/)
  const silent=encodeSpeechWav([new Float32Array(16000)],16000);assert.throws(()=>validateSpeech({...data,data:Buffer.from(silent).toString('base64')}),/no_speech_detected/)
  assert.equal(encodeSpeechWav([new Float32Array(16000*25)],16000).length,640044)
  assert.throws(()=>validateSpeech({...data,data:'not an audio file'}),/invalid_audio/)
})

test('speech uses the server key and versioned duration price without retries',async()=>{
  const {createOpenAITranscriber,validateSpeech,SPEECH_PRICING}=await import('../src/features/camera/speech.mjs')
  const {encodeSpeechWav}=await import('../src/features/ui/web/lib/camera-recording.ts')
  const wav=encodeSpeechWav([Float32Array.from({length:16000},(_,i)=>.1*Math.sin(i/15))],16000),audio=validateSpeech({mimeType:'audio/wav',data:Buffer.from(wav).toString('base64')})
  let calls=0;const controller=new AbortController()
  const transcriber=createOpenAITranscriber({key:'synthetic-secret',fetchImpl:async(url,options)=>{calls++;assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');assert.equal(options.signal,controller.signal);assert.equal(options.body.get('model'),'gpt-transcribe');assert.equal(options.body.get('file').type,'audio/wav');return {ok:true,json:async()=>({text:'What makes this stable?'})}}})
  const result=await transcriber.transcribe(audio,controller.signal);assert.equal(calls,1);assert.equal(result.text,'What makes this stable?');assert.equal(result.cost.usd,SPEECH_PRICING.perMinuteUsd/60);assert.equal(result.cost.pricingVersion,SPEECH_PRICING.pricingVersion);assert.ok(!JSON.stringify(result).includes('synthetic-secret'))
})

test('transcription shares camera budget/call limits, rejects Learning, and can immediately precede vision',async()=>{
  const {encodeSpeechWav}=await import('../src/features/ui/web/lib/camera-recording.ts')
  const data={mimeType:'audio/wav',data:Buffer.from(encodeSpeechWav([Float32Array.from({length:16000},(_,i)=>.1*Math.sin(i/15))],16000)).toString('base64')}
  const executor={id:'test',billing:'metered',async analyze(){return {text:'A brace.',usage:{inputTokens:1,outputTokens:1},cost:{usd:.0001,provenance:'list_price_estimate'}}}}
  let calls=0;const transcriber={async transcribe(){calls++;return {text:'What makes it stable?',cost:{usd:.000075,provenance:'list_price_estimate',pricingVersion:'test-speech'}}}}
  const ledgerPath=join(mkdtempSync(join(tmpdir(),'speech-budget-')),'ledger.json')
  const service=createVisionService({executor,transcriber,ledgerPath,now:()=>0}),{id}=service.start({mode:'workspace',consent:true})
  const speech=await service.transcribe(id,data);assert.equal(speech.metrics.calls,1);assert.ok(Math.abs(speech.metrics.totalUsd-.000075)<1e-9)
  await assert.rejects(service.transcribe(id,data),/rate_limit/);assert.equal(calls,1)
  service.question(id,{text:speech.text});const vision=await service.analyze(id,input());assert.equal(vision.metrics.calls,2);assert.ok(Math.abs(vision.metrics.totalUsd-.000175)<1e-9)
  assert.ok(!readFileSync(ledgerPath,'utf8').includes(data.data))
  const blocked=createVisionService({executor,transcriber,ledgerPath,learning:true});await assert.rejects(blocked.transcribe(id,data),/learning_camera_blocked/);assert.equal(calls,1)
})

test('unknown failed speech attempts retain reservations and cancellation aborts transcription',async()=>{
  const {encodeSpeechWav}=await import('../src/features/ui/web/lib/camera-recording.ts')
  const data={mimeType:'audio/wav',data:Buffer.from(encodeSpeechWav([Float32Array.from({length:16000},(_,i)=>.1*Math.sin(i/15))],16000)).toString('base64')}
  let signal,release
  const ledgerPath=join(mkdtempSync(join(tmpdir(),'speech-cancel-')),'ledger.json'),service=createVisionService({executor:{id:'test',analyze(){}},transcriber:{transcribe(audio,s){signal=s;return new Promise((resolve,reject)=>{release=reject})}},ledgerPath})
  const {id}=service.start({mode:'workspace',consent:true});const pending=service.transcribe(id,data);service.stop(id);assert.equal(signal.aborted,true);release(Error('private provider body'));await assert.rejects(pending,/cancelled/)
  assert.equal(JSON.parse(readFileSync(ledgerPath,'utf8')).reservedOrSpentUsd,.01)
})
