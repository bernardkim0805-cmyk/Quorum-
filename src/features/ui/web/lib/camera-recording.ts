/** Browser audio capture. No vendor SpeechRecognition dependency; no audio is written to disk. */
export function encodeSpeechWav(channels: Float32Array[], sampleRate: number): Uint8Array {
  if(!channels.length||!Number.isFinite(sampleRate)||sampleRate<8000)throw Error('invalid_audio')
  const count=Math.min(320000,Math.floor(channels[0].length*16000/sampleRate))
  if(count<800)throw Error('recording_too_short')
  const bytes=new Uint8Array(44+count*2),view=new DataView(bytes.buffer)
  const tag=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i))}
  tag(0,'RIFF');view.setUint32(4,bytes.length-8,true);tag(8,'WAVE');tag(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);tag(36,'data');view.setUint32(40,count*2,true)
  for(let i=0;i<count;i++){const at=i*sampleRate/16000,left=Math.floor(at),fraction=at-left;let sample=0;for(const channel of channels){const a=channel[Math.min(left,channel.length-1)],b=channel[Math.min(left+1,channel.length-1)];sample+=(a+(b-a)*fraction)/channels.length}sample=Math.max(-1,Math.min(1,sample));view.setInt16(44+i*2,Math.round(sample*(sample<0?32768:32767)),true)}
  return bytes
}
function base64(bytes:Uint8Array){let text='';for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(text)}
export function createMicrophoneRecorder(options:{onState:(recording:boolean)=>void;onAudio:(audio:{data:string;mimeType:'audio/wav'})=>void;onError:(message:string)=>void}){
  let stream:MediaStream|null=null,recorder:MediaRecorder|null=null,timer:ReturnType<typeof setTimeout>|null=null,chunks:Blob[]=[],generation=0,active=false,starting=false,submit=false,size=0
  function release(){stream?.getTracks().forEach(t=>t.stop());stream=null;if(timer)clearTimeout(timer);timer=null;active=false;options.onState(false)}
  function stop(send=true){submit=send;if(recorder?.state==='recording')recorder.stop();release()}
  function abort(){generation++;submit=false;stop(false);chunks=[];starting=false}
  async function toggle(){
    if(active){stop(true);return}
    if(starting){abort();return}
    const ticket=++generation;starting=true
    try{
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error('unsupported')
      const acquired=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false})
      if(ticket!==generation){acquired.getTracks().forEach(t=>t.stop());return}
      stream=acquired;chunks=[];size=0;submit=true
      const mimeType=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type))
      const current=new MediaRecorder(acquired,{...(mimeType?{mimeType}:{}),audioBitsPerSecond:64000});recorder=current
      current.ondataavailable=e=>{if(ticket!==generation||!e.data.size)return;size+=e.data.size;if(size>1200000){abort();options.onError('Recording too long. Please ask a shorter question.');return}chunks.push(e.data)}
      current.onstop=async()=>{
        const parts=chunks;chunks=[]
        if(!submit||ticket!==generation)return
        let context:AudioContext|null=null
        try{
          const blob=new Blob(parts,{type:current.mimeType});if(!blob.size)throw Error('empty')
          context=new AudioContext();const decoded=await context.decodeAudioData(await blob.arrayBuffer())
          if(ticket!==generation)return
          const bytes=encodeSpeechWav(Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)),decoded.sampleRate)
          if(ticket===generation)options.onAudio({mimeType:'audio/wav',data:base64(bytes)})
          bytes.fill(0)
        }catch{if(ticket===generation)options.onError('Could not read the recording. Try speaking a little longer.')}
        finally{await context?.close().catch(()=>{})}
      }
      current.onerror=()=>{abort();options.onError('Microphone recording was interrupted.')}
      current.start(250);active=true;options.onState(true);timer=setTimeout(()=>stop(true),20000)
    }catch(e){release();if(ticket===generation)options.onError(e instanceof DOMException&&e.name==='NotAllowedError'?'Allow microphone access in your browser to speak.':'Microphone unavailable. Check your input device or use the text field.')}
    finally{if(ticket===generation)starting=false}
  }
  return {toggle,abort}
}
