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

