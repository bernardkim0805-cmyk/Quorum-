// Pinned local assets. This download happens during setup; webcam processing sends no frames to these hosts.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../.local/camera-assets/', import.meta.url))
const version = '1.2.3'
const names = ['vision_bundle.mjs', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm']
for (const name of [...names, 'gesture_recognizer.task']) {
  const url = name === 'gesture_recognizer.task' ? 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task' : `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${version}/${name}`
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error(`Asset download failed (${res.status}): ${name}`)
  const target = join(root, name); await mkdir(dirname(target), { recursive: true }); await writeFile(target, new Uint8Array(await res.arrayBuffer()))
  console.log('Saved ' + name)
}

