import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const demo = fileURLToPath(new URL('../scripts/demo.mjs', import.meta.url))

function runDemo(answer: string) {
  return execFileSync(process.execPath, [
    '--experimental-strip-types', '--no-warnings', demo, 'Use 60% quality and 40% token efficiency', answer,
  ], { encoding: 'utf8', timeout: 10_000 })
}

test('the correct demo answer releases the implementation and runs review', () => {
  const output = runDemo('b')
  assert.match(output, /implementation: locked[\s\S]+implementation: done[\s\S]+review: done PASS/)
})

test('a wrong demo answer keeps the implementation and its dependent review withheld', () => {
  const output = runDemo('a')
  assert.match(output, /implementation: locked[\s\S]+review: waiting[\s\S]+stays locked/)
  assert.doesNotMatch(output, /export function|review: done/)
})
