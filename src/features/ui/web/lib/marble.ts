// Procedural glass-marble interiors: thin coloured ribbons ("flames") suspended in clear glass,
// modelled on classic toy marbles. Every builder returns geometry that sits well inside the shell
// (≈0.55R), so most of the sphere reads as clear glass.
import * as THREE from 'three'
import type { MarbleTexture } from './galaxy'

// Toy-marble glass colours: saturated, but not neon.
const RED = '#E0322B'
const YELLOW = '#F5C400'
const BLUE = '#1E4FD8'
const GREEN = '#1FA34A'
const WHITE = '#F4F1EA'

interface RibbonSpec {
  length: number // along the ribbon, as a fraction of R
  width: number // across, as a fraction of R
  bend: number // how far the middle bows out, fraction of R
  twist: number // radians end to end
  taper: number // 0 = straight edges, 1 = pointed ends like a flame
  bands: string[] // colours across the width
  rotation: [number, number, number]
  offset?: [number, number, number] // fraction of R
}

const SEG_U = 48
const SEG_V = 10

function ribbon(R: number, s: RibbonSpec) {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const c = new THREE.Color()
  const v3 = new THREE.Vector3()
  const rot = new THREE.Euler(...s.rotation)
  const off = new THREE.Vector3(...(s.offset ?? [0, 0, 0])).multiplyScalar(R)
  for (let i = 0; i <= SEG_U; i++) {
    const t = (i / SEG_U) * 2 - 1 // -1..1 along the ribbon
    const half = ((s.width * R) / 2) * (1 - s.taper + s.taper * Math.sqrt(Math.max(0, 1 - t * t)))
    const ang = (s.twist * t) / 2
    for (let j = 0; j <= SEG_V; j++) {
      const v = (j / SEG_V) * 2 - 1 // -1..1 across
      const x0 = v * half
      const z0 = s.bend * R * (1 - t * t)
      v3.set(x0 * Math.cos(ang) - z0 * Math.sin(ang), (t * s.length * R) / 2, x0 * Math.sin(ang) + z0 * Math.cos(ang))
      v3.applyEuler(rot).add(off)
      pos.push(v3.x, v3.y, v3.z)
      const band = Math.min(s.bands.length - 1, Math.floor(((v + 1) / 2) * s.bands.length))
      c.set(s.bands[band])
      col.push(c.r, c.g, c.b)
    }
  }
  for (let i = 0; i < SEG_U; i++)
    for (let j = 0; j < SEG_V; j++) {
      const a = i * (SEG_V + 1) + j
      const b = a + SEG_V + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

const SPECS: Record<MarbleTexture, RibbonSpec[]> = {
  // Three pointed petals, red edged with yellow: the classic cat's eye.
  flame: [0, 1, 2].map((k) => ({
    length: 1.15,
    width: 0.32,
    bend: 0.12,
    twist: 0.9,
    taper: 1,
    bands: [YELLOW, RED, RED, WHITE],
    rotation: [-0.45, 0, (k * Math.PI * 2) / 3 + 0.3] as [number, number, number],
  })),
  // One broad curling wave, like a ribbon caught mid-fold.
  wave: [
    { length: 1.2, width: 0.62, bend: 0.32, twist: 1.1, taper: 0.55, bands: [YELLOW, YELLOW, '#9BD000'], rotation: [-0.35, 0.3, 0.5] },
  ],
  // Two parallel striped sheets.
  stripes: [
    { length: 1.1, width: 0.42, bend: 0.08, twist: 0.5, taper: 0.4, bands: [RED, YELLOW, RED], rotation: [-0.5, 0.15, 0.9], offset: [0, 0.1, 0] },
    { length: 1.0, width: 0.22, bend: 0.08, twist: 0.5, taper: 0.4, bands: [GREEN], rotation: [-0.5, 0.15, 0.9], offset: [0.12, -0.18, 0.05] },
  ],
  // A narrow two-tone band across clear glass.
  disk: [
    { length: 1.2, width: 0.36, bend: 0.1, twist: 0.35, taper: 0.5, bands: [BLUE, BLUE, RED, RED], rotation: [-0.5, 0.1, 0.4] },
  ],
  // One wide twisted rainbow ribbon: the hub, where every colour meets.
  rainbow: [
    { length: 1.25, width: 0.55, bend: 0.18, twist: 1.6, taper: 0.35, bands: [RED, YELLOW, BLUE, GREEN], rotation: [0.25, 0.4, 0.5] },
  ],
}

/** All ribbons for one marble, merged into one geometry and scaled to sit inside the glass. */
export function swirlGeometry(R: number, style: MarbleTexture) {
  const parts = SPECS[style].map((s) => ribbon(R, s))
  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  // keep every point inside ~0.62R so a clear rim of glass always shows
  merged.computeBoundingSphere()
  const r = merged.boundingSphere!.radius
  const limit = R * 0.62
  if (r > limit) merged.scale(limit / r, limit / r, limit / r)
  merged.computeVertexNormals()
  return merged
}

function mergeGeometries(gs: THREE.BufferGeometry[]) {
  let total = 0
  for (const g of gs) total += g.getAttribute('position').count
  const pos = new Float32Array(total * 3)
  const col = new Float32Array(total * 3)
  const idx: number[] = []
  let o = 0
  for (const g of gs) {
    const p = g.getAttribute('position') as THREE.BufferAttribute
    const c = g.getAttribute('color') as THREE.BufferAttribute
    pos.set(p.array as Float32Array, o * 3)
    col.set(c.array as Float32Array, o * 3)
    const gi = g.getIndex()!
    for (let i = 0; i < gi.count; i++) idx.push(gi.getX(i) + o)
    o += p.count
  }
  const m = new THREE.BufferGeometry()
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  m.setAttribute('color', new THREE.BufferAttribute(col, 3))
  m.setIndex(idx)
  return m
}

/** A few tiny trapped air bubbles, placed the same way every time for a given seed. */
export function bubblePositions(R: number, seed: string, n = 6): THREE.Vector3[] {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
  const out: THREE.Vector3[] = []
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1)
    if (v.lengthSq() > 1 || v.lengthSq() < 0.05) {
      i--
      continue
    }
    out.push(v.multiplyScalar(R * 0.82))
  }
  return out
}
