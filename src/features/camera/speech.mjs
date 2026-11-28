/** Bounded in-memory speech input. Fixed PCM format makes duration independently verifiable. */
export const SPEECH_LIMITS=Object.freeze({seconds:20,sampleRate:16000,maximumBytes:640044,reserveUsd:.01})
export const SPEECH_PRICING=Object.freeze({model:'gpt-transcribe',perMinuteUsd:.0045,pricingVersion:'openai-gpt-transcribe-list-2026-11-28'})
export function validateSpeech(input){
  if(input?.mimeType!=='audio/wav'||typeof input.data!=='string'||input.data.length>854000||!/^[A-Za-z0-9+/]+=*$/.test(input.data))throw Error('invalid_audio')
  const bytes=Buffer.from(input.data,'base64')
  if(bytes.length<1644||bytes.length>SPEECH_LIMITS.maximumBytes||bytes.toString('ascii',0,4)!=='RIFF'||bytes.readUInt32LE(4)!==bytes.length-8||bytes.toString('ascii',8,16)!=='WAVEfmt '||bytes.readUInt32LE(16)!==16||bytes.readUInt16LE(20)!==1||bytes.readUInt16LE(22)!==1||bytes.readUInt32LE(24)!==16000||bytes.readUInt32LE(28)!==32000||bytes.readUInt16LE(32)!==2||bytes.readUInt16LE(34)!==16||bytes.toString('ascii',36,40)!=='data'||bytes.readUInt32LE(40)!==bytes.length-44||(bytes.length-44)%2)throw Error('invalid_audio')
  let energy=0;for(let i=44;i<bytes.length;i+=2)energy+=(bytes.readInt16LE(i)/32768)**2
  if(Math.sqrt(energy/((bytes.length-44)/2))<.001)throw Error('no_speech_detected')
  return {bytes,seconds:(bytes.length-44)/32000}
}
export function createOpenAITranscriber({key,fetchImpl=fetch}){
  return {async transcribe(audio,signal){
    if(!key)throw Error('key_missing')
    const body=new FormData();body.append('model',SPEECH_PRICING.model);body.append('file',new Blob([audio.bytes],{type:'audio/wav'}),'question.wav')
    const response=await fetchImpl('https://api.openai.com/v1/audio/transcriptions',{method:'POST',redirect:'error',headers:{Authorization:`Bearer ${key}`},body,signal})
    if(!response.ok)throw Error('transcription_unavailable')
    const result=await response.json();if(typeof result.text!=='string'||!result.text.trim()||result.text.length>1000)throw Error('transcription_empty')
    return {text:result.text.trim(),cost:{usd:audio.seconds/60*SPEECH_PRICING.perMinuteUsd,provenance:'list_price_estimate',pricingVersion:SPEECH_PRICING.pricingVersion}}
  }}
}
