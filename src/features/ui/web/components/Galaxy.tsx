'use client'

import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import LockIcon from './LockIcon'
import { PROJECT_ID, type AgentBody, type GateState, type OrbState } from '@/lib/galaxy'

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
}

const HOME = new THREE.Vector3(0, 20, 44)
const PROJECT_RADIUS = 3
const GATE_COLOUR = '#FF8A3D'

// How each state reads in the orb: colour saturation, brightness, rim pulse, swirl speed.
const ORB_LOOK: Record<OrbState, { sat: number; lum: number; pulse: number; spin: number }> = {
  queued: { sat: 0.25, lum: 0.55, pulse: 0, spin: 0.4 },
  working: { sat: 1, lum: 1, pulse: 0.55, spin: 1.6 },
  done: { sat: 0.9, lum: 0.92, pulse: 0, spin: 0.5 },
  waiting: { sat: 1, lum: 1, pulse: 1, spin: 0.8 },
}

// ---------- shaders ----------
const orbVertex = /* glsl */ `
varying vec3 vN; varying vec3 vP; varying vec3 vV;
void main(){
  vN = normalize(normalMatrix * normal);
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`

// Glossy energy sphere: slow inner swirl, fresnel rim, one specular highlight.
// sat/lum dim a queued agent; pulse breathes the rim of a working or waiting one.
const orbFragment = /* glsl */ `
uniform vec3 a; uniform vec3 b; uniform float t; uniform float sat; uniform float lum; uniform float pulse; uniform float clock;
varying vec3 vN; varying vec3 vP; varying vec3 vV;
void main(){
  vec3 q = normalize(vP);
  float s = sin(q.x*4. + t*.6 + sin(q.y*5. - t*.4)*1.5) * sin(q.z*4. - t*.5 + cos(q.x*3. + t*.3));
  float swirl = smoothstep(-.2, .9, s);
  float f = pow(1. - max(dot(vN, vV), 0.), 2.2);
  vec3 col = mix(b*.55, a, swirl*.7 + .15);
  col += b * f * (1.4 + pulse * (.5 + .5*sin(clock*3.2)) * 1.6);
  float g = dot(col, vec3(.299, .587, .114));
  col = mix(vec3(g), col, sat) * lum;
  vec3 L = normalize(vec3(-.4, .6, .7));
  col += vec3(1.) * pow(max(dot(reflect(-L, vN), vV), 0.), 40.) * .6 * lum;
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`

const atmoVertex = /* glsl */ `
varying vec3 vN;
void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`
const atmoFragment = /* glsl */ `
uniform vec3 c; uniform float k; varying vec3 vN;
void main(){ float i = pow(.72 - dot(vN, vec3(0., 0., 1.)), 3.) * k; gl_FragColor = vec4(c, 1.) * i;
  #include <colorspace_fragment>
}`

// ---------- pieces ----------
function Orb({ radius, c1, c2, slow, state }: { radius: number; c1: string; c2: string; slow: number; state: OrbState }) {
  const uniforms = useMemo(
    () => ({
      a: { value: new THREE.Color(c1) },
      b: { value: new THREE.Color(c2) },
      t: { value: Math.random() * 10 },
      clock: { value: 0 },
      sat: { value: 1 },
      lum: { value: 1 },
      pulse: { value: 0 },
    }),
    [c1, c2],
  )
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    const look = ORB_LOOK[state]
    const k = 1 - Math.exp(-dt * 4) // ease between states instead of snapping
    uniforms.sat.value += (look.sat - uniforms.sat.value) * k
    uniforms.lum.value += (look.lum - uniforms.lum.value) * k
    uniforms.pulse.value += (look.pulse * slow - uniforms.pulse.value) * k
    uniforms.t.value += dt * look.spin * slow
    uniforms.clock.value += dt * slow
  })
  return (
    <>
      <sphereGeometry args={[radius, 96, 96]} />
      <shaderMaterial uniforms={uniforms} vertexShader={orbVertex} fragmentShader={orbFragment} />
    </>
  )
}

function Atmosphere({ radius, color, state }: { radius: number; color: string; state: OrbState }) {
  const uniforms = useMemo(() => ({ c: { value: new THREE.Color(color) }, k: { value: 1 } }), [color])
  useFrame((_, raw) => {
    const target = state === 'queued' ? 0.35 : 1
    uniforms.k.value += (target - uniforms.k.value) * (1 - Math.exp(-Math.min(raw, 0.05) * 4))
  })
  return (
    <mesh raycast={() => null}>
      <sphereGeometry args={[radius * 1.18, 64, 64]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={atmoVertex}
        fragmentShader={atmoFragment}
        side={THREE.BackSide}
        blending={THREE.AdditiveBlending}
        transparent
        depthWrite={false}
      />
    </mesh>
  )
}

/** A thin finished ring around a done agent. */
function DoneRing({ radius, color }: { radius: number; color: string }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  useFrame((_, raw) => {
    if (mat.current) mat.current.opacity += (0.75 - mat.current.opacity) * (1 - Math.exp(-Math.min(raw, 0.05) * 3))
  })
  return (
    <mesh rotation={[Math.PI / 2.3, 0, 0]} raycast={() => null}>
      <torusGeometry args={[radius * 1.45, radius * 0.018, 8, 128]} />
      <meshBasicMaterial ref={mat} color={color} transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}

function useGlowTexture(color: string) {
  return useMemo(() => {
    const cv = document.createElement('canvas')
    cv.width = cv.height = 256
    const g = cv.getContext('2d')!
    const c = new THREE.Color(color)
    const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128)
    gr.addColorStop(0, `rgba(${rgb},1)`)
    gr.addColorStop(0.25, `rgba(${rgb},.35)`)
    gr.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, 256, 256)
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }, [color])
}

function Glow({ color, size, dim = false }: { color: string; size: number; dim?: boolean }) {
  const map = useGlowTexture(color)
  const mat = useRef<THREE.SpriteMaterial>(null)
  useFrame((_, raw) => {
    if (mat.current) mat.current.opacity += ((dim ? 0.3 : 1) - mat.current.opacity) * (1 - Math.exp(-Math.min(raw, 0.05) * 4))
  })
  return (
    <sprite scale={[size, size, 1]} raycast={() => null}>
      <spriteMaterial ref={mat} map={map} blending={THREE.AdditiveBlending} depthWrite={false} transparent />
    </sprite>
  )
}

function Stars() {
  const geo = useMemo(() => {
    const N = 4000
    const pos = new Float32Array(N * 3)
    const col = new Float32Array(N * 3)
    const v = new THREE.Vector3()
    for (let i = 0; i < N; i++) {
      v.randomDirection().multiplyScalar(300 + Math.random() * 500)
      pos.set([v.x, v.y, v.z], i * 3)
      const t = 0.6 + Math.random() * 0.4
      col.set([t, t, t + Math.random() * 0.15], i * 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return g
  }, [])
  return (
    <points geometry={geo} raycast={() => null}>
      <pointsMaterial size={1.3} vertexColors sizeAttenuation={false} />
    </points>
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
    const m = new THREE.LineBasicMaterial({ color: 0x8ea0c8, transparent: true, opacity: 0.14 })
    return new THREE.Line(g, m)
  }, [radius])
  useFrame((_, raw) => {
    const m = line.material as THREE.LineBasicMaterial
    const target = state === 'queued' ? 0.07 : state === 'done' ? 0.22 : 0.15
    m.opacity += (target - m.opacity) * (1 - Math.exp(-Math.min(raw, 0.05) * 3))
  })
  return <primitive object={line} raycast={() => null} />
}

const clickGuard = (fn: () => void) => (e: ThreeEvent<MouseEvent>) => {
  if (e.delta > 5) return // that was a drag, not a click
  e.stopPropagation()
  fn()
}

function Project({ registry, onFocus, slow, complete, reduceMotion }: { registry: MutableRefObject<Registry>; onFocus: (id: string) => void; slow: number; complete: boolean; reduceMotion: boolean }) {
  const mesh = useRef<THREE.Mesh>(null)
  const glow = useRef<THREE.Group>(null)
  const flare = useRef(0) // seconds since the project finished; <0 means no flare running
  useEffect(() => {
    if (mesh.current) registry.current.set(PROJECT_ID, { obj: mesh.current, r: PROJECT_RADIUS })
    return () => void registry.current.delete(PROJECT_ID)
  }, [registry])
  useEffect(() => {
    flare.current = complete && !reduceMotion ? 0 : -1
  }, [complete, reduceMotion])
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    if (mesh.current) mesh.current.rotation.y += dt * 0.03 * slow
    if (!glow.current) return
    let s = 1
    if (flare.current >= 0) {
      flare.current += dt
      const t = flare.current / 2.2
      s = t >= 1 ? 1 : 1 + Math.sin(Math.PI * t) * 0.9 * (1 - t) // one swell that settles back
      if (t >= 1) flare.current = -1
    }
    glow.current.scale.setScalar(s)
  })
  return (
    <group>
      <mesh ref={mesh} onClick={clickGuard(() => onFocus(PROJECT_ID))}>
        <Orb radius={PROJECT_RADIUS} c1="#FFF4D6" c2="#FFB347" slow={slow} state={complete ? 'done' : 'working'} />
      </mesh>
      <group ref={glow}>
        <Glow color="#FFBE5A" size={24} />
      </group>
    </group>
  )
}

function Agent({ a, focused, registry, onFocus, slow }: { a: AgentBody; focused: boolean; registry: MutableRefObject<Registry>; onFocus: (id: string) => void; slow: number }) {
  const pivot = useRef<THREE.Group>(null)
  const holder = useRef<THREE.Group>(null)
  const mesh = useRef<THREE.Mesh>(null)

  useEffect(() => {
    if (holder.current) registry.current.set(a.id, { obj: holder.current, r: a.radius })
    return () => void registry.current.delete(a.id)
  }, [registry, a.id, a.radius])

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    if (pivot.current) pivot.current.rotation.y += dt * a.speed * 0.15 * (focused ? 0.25 : 1) * slow
    if (mesh.current) mesh.current.rotation.y += dt * 0.25 * slow
  })

  return (
    <>
      <OrbitRing radius={a.orbit} state={a.orb} />
      <group ref={pivot} rotation={[0, a.phase, 0]}>
        <group ref={holder} position={[a.orbit, 0, 0]}>
          <group rotation={[0, 0, 0.2]}>
            <mesh ref={mesh} onClick={clickGuard(() => onFocus(a.id))}>
              <Orb radius={a.radius} c1={a.c1} c2={a.c2} slow={slow} state={a.orb} />
            </mesh>
            <Atmosphere radius={a.radius} color={a.c2} state={a.orb} />
            {a.orb === 'done' && <DoneRing radius={a.radius} color={a.c1} />}
          </group>
          <Glow color={a.c2} size={a.radius * 6} dim={a.orb === 'queued'} />
        </group>
      </group>
    </>
  )
}

/** Dashed tether from the Tutor to the agent holding the locked work, flowing toward the lock. */
function GateTether({ registry, from, to, slow }: { registry: MutableRefObject<Registry>; from: string; to: string; slow: number }) {
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()])
    const m = new THREE.LineDashedMaterial({ color: GATE_COLOUR, dashSize: 0.6, gapSize: 0.45, transparent: true, opacity: 0.85, depthWrite: false })
    return new THREE.Line(g, m)
  }, [])
  const mid = useMemo(() => new THREE.Object3D(), [])
  const a = useMemo(() => new THREE.Vector3(), [])
  const b = useMemo(() => new THREE.Vector3(), [])

  useEffect(() => {
    registry.current.set(GATE_ID, { obj: mid, r: 0.4 })
    return () => void registry.current.delete(GATE_ID)
  }, [registry, mid])
  useEffect(() => () => {
    line.geometry.dispose()
    ;(line.material as THREE.Material).dispose()
  }, [line])

  useFrame((_, raw) => {
    const p = registry.current.get(from)
    const q = registry.current.get(to)
    if (!p || !q) return void (line.visible = false)
    line.visible = true
    p.obj.getWorldPosition(a)
    q.obj.getWorldPosition(b)
    // stop short of each orb's surface
    const dir = b.clone().sub(a).normalize()
    a.addScaledVector(dir, p.r * 1.3)
    b.addScaledVector(dir, -q.r * 1.3)
    line.geometry.setFromPoints([a, b])
    line.computeLineDistances()
    // flowing dashes: shift the distances so the pattern travels toward the locked agent
    const dist = line.geometry.getAttribute('lineDistance') as THREE.BufferAttribute
    const shift = (performance.now() / 1000) * 1.2 * slow
    dist.setX(0, dist.getX(0) - shift)
    dist.setX(1, dist.getX(1) - shift)
    dist.needsUpdate = true
    mid.position.copy(a).lerp(b, 0.5)
  })
  return (
    <>
      <primitive object={line} raycast={() => null} />
      <primitive object={mid} />
    </>
  )
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

/** Flies the camera to the focused orb, then follows it around its orbit. */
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
        tgt = new THREE.Vector3()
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
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={!reduceMotion}
      dampingFactor={0.06}
      enablePan={false}
      minDistance={2.5}
      maxDistance={120}
    />
  )
}

type LabelEls = MutableRefObject<Map<string, HTMLButtonElement>>

/** Plain DOM labels, moved under their orb every frame (cheaper and calmer than one React root per label). */
function LabelSync({ registry, labels, focusedId }: { registry: MutableRefObject<Registry>; labels: LabelEls; focusedId: string | null }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const p = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    labels.current.forEach((el, id) => {
      const body = registry.current.get(id)
      // the focused orb already has the panel; its label would sit on its own glow
      if (!body || id === focusedId) return void (el.style.display = 'none')
      body.obj.getWorldPosition(p)
      p.y -= body.r * 1.25
      p.project(camera)
      const visible = p.z > -1 && p.z < 1
      el.style.display = visible ? 'flex' : 'none'
      if (visible) el.style.transform = `translate(${((p.x + 1) / 2) * size.width}px, ${((1 - p.y) / 2) * size.height}px) translate(-50%, 0)`
    })
  })
  return null
}

export default function Galaxy({ agents, focusedId, onFocus, reduceMotion, projectStatus, gate, complete }: GalaxyProps) {
  const registry = useRef<Registry>(new Map())
  const labels = useRef(new Map<string, HTMLButtonElement>())
  const slow = reduceMotion ? 0.2 : 1
  const labelRef = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) labels.current.set(id, el)
    else labels.current.delete(id)
  }
  const showTether = !!gate && !gate.passed && !!gate.gateAgentId && !!gate.lockedAgentId && gate.gateAgentId !== gate.lockedAgentId
  const items = [
    { id: PROJECT_ID, name: 'Project', sub: projectStatus, colour: '#FFC56B' },
    ...agents.map((a) => ({ id: a.id, name: a.name, sub: a.status, colour: a.c2 })),
  ]

  return (
    <>
      <Canvas
        className="!fixed inset-0 cursor-grab active:cursor-grabbing"
        dpr={[1, 2]}
        camera={{ fov: 45, near: 0.1, far: 2000, position: HOME.toArray() }}
        gl={{ antialias: true }}
        aria-label="3D galaxy: the centre orb is the project, each orbiting orb is an agent"
      >
        <color attach="background" args={['#03040A']} />
        <Stars />
        <Project registry={registry} onFocus={onFocus} slow={slow} complete={complete} reduceMotion={reduceMotion} />
        {agents.map((a) => (
          <Agent key={a.id} a={a} focused={focusedId === a.id} registry={registry} onFocus={onFocus} slow={slow} />
        ))}
        {showTether && <GateTether registry={registry} from={gate!.gateAgentId!} to={gate!.lockedAgentId!} slow={slow} />}
        <CameraRig registry={registry} focusedId={focusedId} reduceMotion={reduceMotion} />
        <LabelSync registry={registry} labels={labels} focusedId={focusedId} />
      </Canvas>
      <div className="pointer-events-none fixed inset-0 z-[5] overflow-hidden">
        {items.map((l) => (
          <button
            key={l.id}
            ref={labelRef(l.id)}
            type="button"
            onClick={() => onFocus(l.id)}
            aria-label={`${l.name}, ${l.sub}. Open details`}
            style={{ display: 'none' }}
            className="pointer-events-auto absolute left-0 top-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-space/70 py-1 pl-2 pr-2.5 text-xs font-medium text-ink backdrop-blur-sm transition-colors hover:bg-space/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
          >
            <i className="size-1.5 rounded-full" style={{ background: l.colour }} aria-hidden="true" />
            <b className="font-medium">{l.name}</b>
            <span className="text-dim">{l.sub}</span>
          </button>
        ))}
        {showTether && (
          <button
            ref={labelRef(GATE_ID)}
            type="button"
            onClick={() => gate?.gateAgentId && onFocus(gate.gateAgentId)}
            aria-label={`${gate!.lockedTitle} is locked until you explain ${gate!.gate.concept}. Open the concept check`}
            style={{ display: 'none' }}
            className="pointer-events-auto absolute left-0 top-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#FF8A3D]/40 bg-space/80 py-1 pl-2 pr-2.5 text-xs font-medium text-[#FFC9A3] backdrop-blur-sm transition-colors hover:bg-space focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
          >
            <LockIcon className="size-3.5" />
            {gate!.lockedTitle} locked
          </button>
        )}
      </div>
    </>
  )
}

