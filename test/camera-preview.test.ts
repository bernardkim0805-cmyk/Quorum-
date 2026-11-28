import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { withCameraPreviewBudget } from '../src/features/ui/web/lib/camera-preview-budget.mjs'

test('preview workspace reserves unknown failures and stops at its separate allowance',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'quorum-preview-'));let calls=0
  const fail=async()=>{calls++;throw Error('provider failed')}
  await assert.rejects(withCameraPreviewBudget(dir,'gpt-6.1-terra','system','user',fail),/provider failed/)
  await assert.rejects(withCameraPreviewBudget(dir,'gpt-6.1-terra','system','user',fail),/provider failed/)
  await assert.rejects(withCameraPreviewBudget(dir,'gpt-6.1-terra','system','user',fail),/budget reached/)
  assert.equal(calls,2);assert.equal(JSON.parse(readFileSync(join(dir,'workspace-budget.json'),'utf8')).reservedOrSpentUsd,.2)
})
test('preview pricing settles reported tokens and rejects unsupported models and excessive inputs before dispatch',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'quorum-preview-'));let calls=0
  const run=async()=>{calls++;return {usage:{inputTokens:100,outputTokens:100}}}
  await withCameraPreviewBudget(dir,'gpt-6.1-terra','system','user',run)
  assert.ok(Math.abs(JSON.parse(readFileSync(join(dir,'workspace-budget.json'),'utf8')).reservedOrSpentUsd-.0006)<1e-9)
  await assert.rejects(withCameraPreviewBudget(dir,'other','system','user',run),/allowance/)
  await assert.rejects(withCameraPreviewBudget(dir,'gpt-6.1-terra','system','x'.repeat(50001),run),/allowance/)
  assert.equal(calls,1)
})


test('preview auth is development-only, validates the browser Host, and rejects cross-origin writes',async()=>{
  const {authorizedDesktopRequest}=await import('../src/features/ui/web/lib/desktop-auth.ts')
  const previous={node:process.env.NODE_ENV,preview:process.env.QUORUM_CAMERA_PREVIEW,token:process.env.QUORUM_DESKTOP_TOKEN}
  try{
    process.env.QUORUM_CAMERA_PREVIEW='1';process.env.NODE_ENV='development';delete process.env.QUORUM_DESKTOP_TOKEN
    const request=(host:string,origin:string)=>new Request('http://localhost:4320/api/desktop',{method:'POST',headers:{host,origin}})
    assert.equal(authorizedDesktopRequest(request('127.0.0.1:4320','http://127.0.0.1:4320')),true)
    assert.equal(authorizedDesktopRequest(request('127.0.0.1:4320','https://evil.example')),false)
    assert.equal(authorizedDesktopRequest(request('evil.example','http://evil.example')),false)
    process.env.NODE_ENV='production';assert.equal(authorizedDesktopRequest(request('127.0.0.1:4320','http://127.0.0.1:4320')),false)
  }finally{for(const [key,value] of [['NODE_ENV',previous.node],['QUORUM_CAMERA_PREVIEW',previous.preview],['QUORUM_DESKTOP_TOKEN',previous.token]] as const){if(value===undefined)delete process.env[key];else process.env[key]=value}}
})
