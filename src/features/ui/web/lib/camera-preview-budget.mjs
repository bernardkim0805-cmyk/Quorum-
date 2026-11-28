// Strictly for the explicitly enabled, single-process local camera preview.
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import path from 'node:path'
/** @template {{usage:{inputTokens:number|null,outputTokens:number|null}}} T @param {string} dataDirectory @param {string} model @param {string} system @param {string} user @param {()=>Promise<T>} dispatch @returns {Promise<T>} */
export async function withCameraPreviewBudget(dataDirectory, model, system, user, dispatch) {
  if (model !== 'gpt-6.1-terra' || Buffer.byteLength(system + user) > 50000) throw Error('Preview request exceeds its model or input allowance.')
  const file=path.join(dataDirectory,'workspace-budget.json'), reserve=0.10, cap=0.25
  let spent=0
  try {spent=JSON.parse(readFileSync(file,'utf8')).reservedOrSpentUsd;if(!Number.isFinite(spent)||spent<0)throw Error('invalid ledger')} catch(e) {if(e.code !== 'ENOENT')throw Error('Preview budget unavailable.')}
  const save=(value)=>{mkdirSync(dataDirectory,{recursive:true,mode:0o700});writeFileSync(file+'.tmp',JSON.stringify({reservedOrSpentUsd:value,pricingVersion:'openai-terra-list-2026-11'}),{mode:0o600});renameSync(file+'.tmp',file)}
  if(spent+reserve>cap+1e-9)throw Error('Preview workspace budget reached.')
  save(spent+reserve)
  const result=await dispatch()
  const {inputTokens,outputTokens}=result.usage
  if(Number.isSafeInteger(inputTokens)&&inputTokens>=0&&Number.isSafeInteger(outputTokens)&&outputTokens>=0){
    const actual=(inputTokens+outputTokens*5)/1e6
    const current=JSON.parse(readFileSync(file,'utf8')).reservedOrSpentUsd
    save(current-reserve+actual)
  }
  return result
}

