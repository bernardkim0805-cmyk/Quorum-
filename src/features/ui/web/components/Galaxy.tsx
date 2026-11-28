'use client'

import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import LockIcon from './LockIcon'
import { PROJECT_ID, type AgentBody, type GateState, type MarbleTexture, type OrbState } from '@/lib/galaxy'
import { bubblePositions, swirlGeometry } from '@/lib/marble'
import { HUB_NAME } from '@/lib/mock'

type Registry = Map<string, { obj: THREE.Object3D; r: number }>

export const GATE_ID = 'gate'

interface GalaxyProps {
  agents: AgentBody[]
  focusedId: string | null
  onFocus: (id: string) => void
  reduceMotion: boolean
  projectStatus: string
  gate: GateState | null
  complete: boolean
  /** Pixels covered on the left (the project sidebar); the scene re-centres in the space that's left. */
  leftInset?: number
}

const HOME = new THREE.Vector3(0, 23, 43)
const PROJECT_RADIUS = 3
const HUB_GLASS = '#CFE3F2' // clear, faintly blue glass: the hub holds every colour, so it owns none
const HUB_DOT = '#6B8FB0'
const GATE_COLOUR = '#E26B1B'
const INK = '#0E1526'
const WHITE = new THREE.Color('#ffffff')

// How each state reads in the glass. Queued keeps the glass clear and pales the ribbon toward white;
// every other state shows the ribbon at full colour. The label carries the rest.
const LOOK: Record<OrbState, { pale: number; frost: number }> = {
  queued: { pale: 0.6, frost: 0.03 },
  working: { pale: 0, frost: 0 },
  done: { pale: 0, frost: 0 },
  waiting: { pale: 0, frost: 0 },
}

// ---------- the marble ----------

function Marble({
  radius,
  glass,
  style,
  seed,
  state,
  slow,
  onClick,
  bodyRef,
  flare,
}: {
  radius: number
  glass: string
  style: MarbleTexture
  seed: string
  state: OrbState
  slow: number
  onClick: (e: ThreeEvent<MouseEvent>) => void
  bodyRef?: MutableRefObject<THREE.Mesh | null>
  flare?: MutableRefObject<number>
}) {
  const swirlMat = useRef<THREE.MeshStandardMaterial>(null)
  const shellMat = useRef<THREE.MeshPhysicalMaterial>(null)
  const geo = useMemo(() => swirlGeometry(radius, style), [radius, style])
  const bubbles = useMemo(() => bubblePositions(radius, seed), [radius, seed])
  const tint = useMemo(() => new THREE.Color(glass), [glass])
  const shellColour = useMemo(() => WHITE.clone().lerp(tint, 0.08), [tint])
  const look = useRef({ ...LOOK[state] })
  useEffect(() => () => geo.dispose(), [geo])

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    const L = LOOK[state]
    const k = 1 - Math.exp(-dt * 4) // ease between states instead of snapping
    look.current.pale += (L.pale - look.current.pale) * k
    look.current.frost += (L.frost - look.current.frost) * k
    // vertex colours carry the bands; a white emissive lift pales them when queued (and for the finish flare)
    if (swirlMat.current) swirlMat.current.emissiveIntensity = look.current.pale + (flare?.current ?? 0)
    if (shellMat.current) shellMat.current.roughness = 0.05 + look.current.frost
  })

  return (
    <group>
      {/* the swirl stays still inside the glass */}
      <mesh geometry={geo} raycast={() => null}>
        <meshStandardMaterial ref={swirlMat} vertexColors side={THREE.DoubleSide} roughness={0.18} metalness={0} emissive="#ffffff" emissiveIntensity={0} />
      </mesh>
      {bubbles.map((p, i) => (
        <mesh key={i} position={p} raycast={() => null}>
          <sphereGeometry args={[radius * (0.018 + (i % 3) * 0.008), 12, 12]} />
          <meshStandardMaterial color="#ffffff" roughness={0.1} transparent opacity={0.55} />
        </mesh>
      ))}
      <RimTint radius={radius} color={glass} />
      <mesh ref={bodyRef} onClick={onClick}>
        <sphereGeometry args={[radius, 96, 96]} />
        <meshPhysicalMaterial
          ref={shellMat}
          transmission={1}
          roughness={0.05}
          ior={1.5}
          thickness={1.5}
          color={shellColour}
          attenuationColor={glass}
          attenuationDistance={radius * 16}
          clearcoat={1}
          clearcoatRoughness={0.02}
          specularIntensity={1}
          envMapIntensity={1.2}
        />
      </mesh>
    </group>
  )
}

// Tinted glass is clear through the middle and deepens toward the rim, where light travels
// through more glass. Three's transmission applies thickness evenly, so the edge tint is a thin
// fresnel shell drawn just outside the sphere.
const rimVertex = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main(){
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`
const rimFragment = /* glsl */ `
uniform vec3 c; uniform float k;
varying vec3 vN; varying vec3 vV;
void main(){
  float f = pow(1. - max(dot(normalize(vN), normalize(vV)), 0.), 2.4);
  gl_FragColor = vec4(c, clamp(f * k, 0., .85));
  #include <colorspace_fragment>
}`

function RimTint({ radius, color }: { radius: number; color: string }) {
  const uniforms = useMemo(() => ({ c: { value: new THREE.Color(color).multiplyScalar(0.8) }, k: { value: 0.95 } }), [color])
  return (
    <mesh raycast={() => null} renderOrder={2}>
      <sphereGeometry args={[radius * 1.003, 96, 96]} />
      <shaderMaterial uniforms={uniforms} vertexShader={rimVertex} fragmentShader={rimFragment} transparent depthWrite={false} />
    </mesh>
  )
}

function OrbitRing({ radius, state }: { radius: number; state: OrbState }) {
  const line = useMemo(() => {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 256; i++) {
      const t = (i / 256) * Math.PI * 2
      pts.push(new THREE.Vector3(Math.cos(t) * radius, 0, Math.sin(t) * radius))
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts)
    const m = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.12 })
    return new THREE.Line(g, m)
  }, [radius])
  useFrame((_, raw) => {
    const m = line.material as THREE.LineBasicMaterial
    const target = state === 'queued' ? 0.07 : state === 'done' ? 0.16 : 0.12
    m.opacity += (target - m.opacity) * (1 - Math.exp(-Math.min(raw, 0.05) * 3))
  })
  return <primitive object={line} raycast={() => null} />
}

/** The studio sweep: white at the centre fading to pale cool grey, with a soft horizon band the glass can refract. */
function StudioSweep() {
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    const cv = document.createElement('canvas')
    cv.width = 1024
    cv.height = 1024
    const g = cv.getContext('2d')!
    const gr = g.createRadialGradient(512, 430, 0, 512, 430, 760)
    gr.addColorStop(0, '#FFFFFF')
    gr.addColorStop(0.55, '#EEF1F5')
    gr.addColorStop(1, '#DCE1E9')
    g.fillStyle = gr
    g.fillRect(0, 0, 1024, 1024)
    // a faint horizon where the sweep would curve into the floor
    const band = g.createLinearGradient(0, 600, 0, 760)
    band.addColorStop(0, 'rgba(201,209,221,0)')
    band.addColorStop(0.5, 'rgba(201,209,221,.35)')
    band.addColorStop(1, 'rgba(201,209,221,0)')
    g.fillStyle = band
    g.fillRect(0, 600, 1024, 160)
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    const prev = scene.background
    scene.background = tex
    return () => {
      scene.background = prev
      tex.dispose()
    }
  }, [scene])
  return null
}

const clickGuard = (fn: () => void) => (e: ThreeEvent<MouseEvent>) => {
  if (e.delta > 5) return // that was a drag, not a click
  e.stopPropagation()
  fn()
}

function Project({ registry, onFocus, slow, complete, reduceMotion }: { registry: MutableRefObject<Registry>; onFocus: (id: string) => void; slow: number; complete: boolean; reduceMotion: boolean }) {
  const body = useRef<THREE.Mesh | null>(null)
  const group = useRef<THREE.Group>(null)
  const flareT = useRef(-1) // seconds since the project finished; <0 means no flare running
  const flare = useRef(0)
  useEffect(() => {
    if (body.current) registry.current.set(PROJECT_ID, { obj: body.current, r: PROJECT_RADIUS })
    return () => void registry.current.delete(PROJECT_ID)
  }, [registry])
  useEffect(() => {
    flareT.current = complete && !reduceMotion ? 0 : -1
  }, [complete, reduceMotion])
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    let s = 1
    flare.current = 0
    if (flareT.current >= 0) {
      flareT.current += dt
      const t = flareT.current / 2.2
      const swell = t >= 1 ? 0 : Math.sin(Math.PI * t) * (1 - t) // one swell that settles back
      s = 1 + swell * 0.1
      flare.current = swell * 0.9
      if (t >= 1) flareT.current = -1
    }
    group.current?.scale.setScalar(s)
  })
  return (
    <group ref={group}>
      <Marble
        radius={PROJECT_RADIUS}
        glass={HUB_GLASS}
        style="rainbow"
        seed="voiceos"
        state={complete ? 'done' : 'working'}
        slow={slow}
        onClick={clickGuard(() => onFocus(PROJECT_ID))}
        bodyRef={body}
        flare={flare}
      />
    </group>
  )
}

function Agent({ a, focused, registry, onFocus, slow }: { a: AgentBody; focused: boolean; registry: MutableRefObject<Registry>; onFocus: (id: string) => void; slow: number }) {
  const pivot = useRef<THREE.Group>(null)
  const holder = useRef<THREE.Group>(null)

  useEffect(() => {
    if (holder.current) registry.current.set(a.id, { obj: holder.current, r: a.radius })
    return () => void registry.current.delete(a.id)
  }, [registry, a.id, a.radius])

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    if (pivot.current) pivot.current.rotation.y += dt * a.speed * 0.15 * (focused ? 0.25 : 1) * slow
  })

  return (
    <>
      <OrbitRing radius={a.orbit} state={a.orb} />
      <group ref={pivot} rotation={[0, a.phase, 0]}>
        <group ref={holder} position={[a.orbit, 0, 0]}>
          <Marble radius={a.radius} glass={a.c2} style={a.texture} seed={a.id} state={a.orb} slow={slow} onClick={clickGuard(() => onFocus(a.id))} />
        </group>
      </group>
    </>
  )
}

/** Dashed tether from the Tutor to the agent holding the locked work. It bows around the hub, never through it. */
function GateTether({ registry, from, to, slow }: { registry: MutableRefObject<Registry>; from: string; to: string; slow: number }) {
  const N = 40
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints(Array.from({ length: N + 1 }, () => new THREE.Vector3()))
    const m = new THREE.LineDashedMaterial({ color: GATE_COLOUR, dashSize: 0.6, gapSize: 0.45, transparent: true, opacity: 0.95, depthWrite: false })
    return new THREE.Line(g, m)
  }, [])
  const mid = useMemo(() => {
    const o = new THREE.Object3D()
    // spots along the curve the gate tag may sit, best first; LabelSync takes the first that collides with no other label
    o.userData.candidates = GATE_SPOTS.map(() => new THREE.Vector3())
    return o
  }, [])
  const a = useMemo(() => new THREE.Vector3(), [])
  const b = useMemo(() => new THREE.Vector3(), [])
  const ctrl = useMemo(() => new THREE.Vector3(), [])
  const pts = useMemo(() => Array.from({ length: N + 1 }, () => new THREE.Vector3()), [])
  const curve = useMemo(() => new THREE.QuadraticBezierCurve3(a, ctrl, b), [a, ctrl, b])

  useEffect(() => {
    registry.current.set(GATE_ID, { obj: mid, r: 0.4 })
    return () => void registry.current.delete(GATE_ID)
  }, [registry, mid])
  useEffect(
    () => () => {
      line.geometry.dispose()
      ;(line.material as THREE.Material).dispose()
    },
    [line],
  )

  useFrame(() => {
    const p = registry.current.get(from)
    const q = registry.current.get(to)
    if (!p || !q) return void (line.visible = false)
    line.visible = true
    p.obj.getWorldPosition(a)
    q.obj.getWorldPosition(b)
    // bow the curve away from the hub: push the control point out until the arc clears the centre marble
    ctrl.copy(a).add(b).multiplyScalar(0.5)
    ctrl.y = 0
    const flat = ctrl.length()
    const clear = PROJECT_RADIUS * 2.6
    if (flat < clear) {
      if (flat < 1e-3) ctrl.set(-(b.z - a.z), 0, b.x - a.x) // straight through the middle: bow sideways
      ctrl.setLength(clear * 2 - flat)
    }
    // stop short of each marble's surface
    const da = ctrl.clone().sub(a).normalize()
    const db = ctrl.clone().sub(b).normalize()
    a.addScaledVector(da, p.r * 1.3)
    b.addScaledVector(db, q.r * 1.3)
    for (let i = 0; i <= N; i++) curve.getPoint(i / N, pts[i])
    line.geometry.setFromPoints(pts)
    line.computeLineDistances()
    // flowing dashes toward the locked agent
    const dist = line.geometry.getAttribute('lineDistance') as THREE.BufferAttribute
    const shift = (performance.now() / 1000) * 1.2 * slow
    for (let i = 0; i <= N; i++) dist.setX(i, dist.getX(i) - shift)
    dist.needsUpdate = true
    curve.getPoint(0.5, mid.position)
    GATE_SPOTS.forEach((t, i) => curve.getPoint(t, mid.userData.candidates[i]))
  })
  return (
    <>
      <primitive object={line} raycast={() => null} />
      <primitive object={mid} />
    </>
  )
}

const GATE_SPOTS = [0.5, 0.36, 0.64, 0.24, 0.76]

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

/** Flies the camera to the focused marble, then follows it around its orbit. */
function CameraRig({ registry, focusedId, reduceMotion }: { registry: MutableRefObject<Registry>; focusedId: string | null; reduceMotion: boolean }) {
  const controls = useRef<OrbitControlsImpl>(null)
  const camera = useThree((s) => s.camera)
  const flight = useRef<null | { t: number; dur: number; fromCam: THREE.Vector3; fromTgt: THREE.Vector3; offset?: THREE.Vector3 }>(null)
  const last = useRef(new THREE.Vector3())
  const tmp = useMemo(() => new THREE.Vector3(), [])

  useEffect(() => {
    const c = controls.current
    if (!c) return
    const body = focusedId ? registry.current.get(focusedId) : undefined
    const dur = reduceMotion ? 0.01 : 1.6
    if (body) {
      body.obj.getWorldPosition(last.current)
      const dir = camera.position.clone().sub(last.current).normalize()
      dir.y = Math.max(dir.y, 0.25)
      dir.normalize()
      const k = focusedId === PROJECT_ID ? 5 : 4.2
      flight.current = { t: 0, dur, fromCam: camera.position.clone(), fromTgt: c.target.clone(), offset: dir.multiplyScalar(body.r * k) }
      c.minDistance = body.r * 1.6
    } else {
      flight.current = { t: 0, dur, fromCam: camera.position.clone(), fromTgt: c.target.clone() }
      c.minDistance = 2.5
    }
  }, [focusedId, registry, camera, reduceMotion])

  useFrame((_, raw) => {
    const c = controls.current
    if (!c) return
    const dt = Math.min(raw, 0.05)
    const body = focusedId ? registry.current.get(focusedId) : undefined
    const f = flight.current
    if (f) {
      f.t += dt / f.dur
      const k = ease(Math.min(1, f.t))
      let tgt: THREE.Vector3
      let dest: THREE.Vector3
      if (body && f.offset) {
        tgt = body.obj.getWorldPosition(tmp).clone()
        dest = tgt.clone().add(f.offset)
      } else {
        tgt = new THREE.Vector3(0, -1.5, 0) // look slightly below centre so the bottom orbit clears the request bar
        dest = HOME
      }
      camera.position.lerpVectors(f.fromCam, dest, k)
      c.target.lerpVectors(f.fromTgt, tgt, k)
      if (f.t >= 1) {
        flight.current = null
        if (body) body.obj.getWorldPosition(last.current)
      }
    } else if (body) {
      const p = body.obj.getWorldPosition(tmp)
      const d = p.clone().sub(last.current)
      camera.position.add(d)
      c.target.add(d)
      last.current.copy(p)
    }
  })

  return (
    <OrbitControls ref={controls} makeDefault target={[0, -1.5, 0]} enableDamping={!reduceMotion} dampingFactor={0.06} enablePan={false} minDistance={2.5} maxDistance={120} />
  )
}

/** Slides the scene's centre right by half the covered width (and zooms out to fit), easing with the sidebar. */
function ViewInset({ inset, reduceMotion }: { inset: number; reduceMotion: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  const current = useRef(inset)
  const applied = useRef<number | null>(null)
  useFrame((_, raw) => {
    const k = reduceMotion ? 1 : 1 - Math.exp(-Math.min(raw, 0.05) * 8)
    current.current += (inset - current.current) * k
    const x = -current.current / 2
    if (applied.current !== null && Math.abs(applied.current - x) < 0.05) return
    camera.setViewOffset(size.width, size.height, x, 0, size.width, size.height)
    // pull back a little too, so the whole system still fits the narrower space
    camera.zoom = 1 - (current.current / size.width) * 0.6
    camera.updateProjectionMatrix()
    applied.current = x
  })
  useEffect(() => {
    applied.current = null // force a re-apply after a resize
  }, [size.width, size.height])
  return null
}

type LabelEls = MutableRefObject<Map<string, HTMLButtonElement>>

/**
 * Plain DOM labels, moved under their marble every frame (cheaper and calmer than one React root per label).
 * Labels that would overlap are nudged down; the gate tag takes the first spot on its tether that is clear.
 */
function LabelSync({ registry, labels, focusedId }: { registry: MutableRefObject<Registry>; labels: LabelEls; focusedId: string | null }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const p = useMemo(() => new THREE.Vector3(), [])
  const at = useMemo(() => new THREE.Vector3(), [])
  const toScreen = (v: THREE.Vector3) => {
    p.copy(v).project(camera)
    return { x: ((p.x + 1) / 2) * size.width, y: ((1 - p.y) / 2) * size.height, ok: p.z > -1 && p.z < 1 }
  }
  useFrame(() => {
    const placed: { x: number; y: number; w: number; h: number }[] = []
    const hits = (r: { x: number; y: number; w: number; h: number }) =>
      placed.find((q) => r.x < q.x + q.w + 6 && r.x + r.w + 6 > q.x && r.y < q.y + q.h + 4 && r.y + r.h + 4 > q.y)
    const show = (el: HTMLButtonElement, x: number, y: number) => {
      el.style.display = 'flex'
      el.style.transform = `translate(${x}px, ${y}px)`
    }
    let gateEl: HTMLButtonElement | undefined
    labels.current.forEach((el, id) => {
      if (id === GATE_ID) return void (gateEl = el)
      const body = registry.current.get(id)
      // the focused marble already has the panel; its label would sit on top of it
      if (!body || id === focusedId) return void (el.style.display = 'none')
      body.obj.getWorldPosition(at)
      at.y -= body.r * 1.25
      const s = toScreen(at)
      if (!s.ok) return void (el.style.display = 'none')
      const w = el.offsetWidth || 120
      const h = el.offsetHeight || 28
      const r = { x: s.x - w / 2, y: s.y, w, h }
      for (let i = 0; i < 4; i++) {
        const q = hits(r)
        if (!q) break
        r.y = q.y + q.h + 4
      }
      placed.push(r)
      show(el, r.x, r.y)
    })
    if (gateEl) {
      const mid = registry.current.get(GATE_ID)?.obj
      const spots: THREE.Vector3[] | undefined = mid?.userData.candidates
      if (!mid || !spots) return void (gateEl.style.display = 'none')
      const w = gateEl.offsetWidth || 160
      const h = gateEl.offsetHeight || 28
      let best: { x: number; y: number } | null = null
      for (const v of spots) {
        const s = toScreen(v)
        if (!s.ok) continue
        const r = { x: s.x - w / 2, y: s.y - h / 2, w, h }
        if (!best) best = r
        if (!hits(r)) {
          best = r
          break
        }
      }
      if (best) show(gateEl, best.x, best.y)
      else gateEl.style.display = 'none'
    }
  })
  return null
}

export default function Galaxy({ agents, focusedId, onFocus, reduceMotion, projectStatus, gate, complete, leftInset = 0 }: GalaxyProps) {
  const registry = useRef<Registry>(new Map())
  const labels = useRef(new Map<string, HTMLButtonElement>())
  const slow = reduceMotion ? 0.2 : 1
  const labelRef = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) labels.current.set(id, el)
    else labels.current.delete(id)
  }
  const showTether = !!gate && !gate.passed && !!gate.gateAgentId && !!gate.lockedAgentId && gate.gateAgentId !== gate.lockedAgentId
  const items = [
    { id: PROJECT_ID, name: HUB_NAME, role: 'hub', sub: projectStatus, colour: HUB_DOT },
    ...agents.map((a) => ({ id: a.id, name: a.name, role: a.accessShort, sub: a.status, colour: a.c2 })),
  ]

  return (
    <>
      <Canvas
        className="!fixed inset-0 cursor-grab active:cursor-grabbing"
        dpr={[1.5, 2]}
        camera={{ fov: 45, near: 0.1, far: 2000, position: HOME.toArray() }}
        gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        aria-label={`Agent marbles: the centre marble is ${HUB_NAME}, each orbiting marble is an AI agent`}
      >
        <StudioSweep />
        <Environment files="/hdri/studio_small_03_1k.hdr" background={false}>
          {/* rectangular softboxes: the square studio highlights in the glass */}
          <Lightformer form="rect" intensity={3} position={[-6, 9, 8]} rotation={[-Math.PI / 4, -0.5, 0]} scale={[7, 5, 1]} />
          <Lightformer form="rect" intensity={1.6} position={[8, 5, 6]} rotation={[0, Math.PI / 3, 0]} scale={[4, 6, 1]} />
        </Environment>
        <Project registry={registry} onFocus={onFocus} slow={slow} complete={complete} reduceMotion={reduceMotion} />
        {agents.map((a) => (
          <Agent key={a.id} a={a} focused={focusedId === a.id} registry={registry} onFocus={onFocus} slow={slow} />
        ))}
        {showTether && <GateTether registry={registry} from={gate!.gateAgentId!} to={gate!.lockedAgentId!} slow={slow} />}
        <CameraRig registry={registry} focusedId={focusedId} reduceMotion={reduceMotion} />
        <LabelSync registry={registry} labels={labels} focusedId={focusedId} />
        <ViewInset inset={leftInset} reduceMotion={reduceMotion} />
      </Canvas>
      <div className="pointer-events-none fixed inset-0 z-[5] overflow-hidden">
        {items.map((l) => (
          <button
            key={l.id}
            ref={labelRef(l.id)}
            type="button"
            onClick={() => onFocus(l.id)}
            aria-label={`${l.name}, ${l.role}, ${l.sub}. Open details`}
            style={{ display: 'none' }}
            className="pointer-events-auto absolute left-0 top-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface/90 py-1 pl-2 pr-2.5 text-[13px] font-medium text-ink shadow-[0_1px_2px_rgba(14,21,38,.06),0_4px_12px_-4px_rgba(14,21,38,.12)] transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
          >
            <i className="size-2 rounded-full" style={{ background: l.colour }} aria-hidden="true" />
            <b className="font-semibold">{l.name}</b>
            {l.role !== 'hub' && <span className="text-ink/70">{l.role}</span>}
            <span className="text-dim">· {l.sub}</span>
          </button>
        ))}
        {showTether && (
          <button
            ref={labelRef(GATE_ID)}
            type="button"
            onClick={() => gate?.gateAgentId && onFocus(gate.gateAgentId)}
            aria-label={`${gate!.lockedTitle} is locked until you explain ${gate!.gate.concept}. Open the concept check`}
            style={{ display: 'none' }}
            className="pointer-events-auto absolute left-0 top-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-gate/40 bg-surface py-1 pl-2 pr-2.5 text-[13px] font-semibold text-gate-ink shadow-[0_1px_2px_rgba(14,21,38,.06),0_4px_12px_-4px_rgba(14,21,38,.12)] transition-colors hover:border-gate/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
          >
            <LockIcon className="size-3.5" />
            {gate!.lockedTitle} locked
          </button>
        )}
      </div>
    </>
  )
}
