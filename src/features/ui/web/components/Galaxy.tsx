'use client'

import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import LockIcon from './LockIcon'
import { PROJECT_ID, type AgentBody, type MarbleTexture, type OrbState } from '@/lib/galaxy'
import { bubblePositions, swirlGeometry } from '@/lib/marble'
import { LOGO_FILES, initialsFor, logoKeyFor } from '@/lib/logos'
import type { Headmaster } from '@/lib/headmaster'

type Registry = Map<string, { obj: THREE.Object3D; r: number }>

interface GalaxyProps {
  agents: AgentBody[]
  focusedId: string | null
  onFocus: (id: string) => void
  reduceMotion: boolean
  projectStatus: string
  complete: boolean
  /** Pixels covered on the left (the project sidebar); the scene re-centres in the space that's left. */
  leftInset?: number
  /** Night studio backdrop and light orbit lines. */
  dark?: boolean
  /** The project's headmaster, shown as the centre marble. */
  hub: Headmaster
}

const HOME = new THREE.Vector3(0, 23, 43)
const PROJECT_RADIUS = 3
const HUB_GLASS = '#CFE3F2' // clear, faintly blue glass: the hub holds every colour, so it owns none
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
  logo,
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
  /** Show the agent's logo inside the glass instead of a ribbon. */
  logo?: { key: string; initials: string; colour: string }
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
      {/* the swirl (or the agent's logo) stays still inside the glass */}
      {logo ? (
        <LogoBadge radius={radius} logo={logo} state={state} />
      ) : (
        <mesh geometry={geo} raycast={() => null}>
          <meshStandardMaterial ref={swirlMat} vertexColors side={THREE.DoubleSide} roughness={0.18} metalness={0} emissive="#ffffff" emissiveIntensity={0} />
        </mesh>
      )}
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

/** Draws the agent's logo, or an initials badge in its colour, onto a square canvas. */
function useLogoTexture(logo: { key: string; initials: string; colour: string }) {
  return useMemo(() => {
    const size = 512
    const cv = document.createElement('canvas')
    cv.width = cv.height = size
    const g = cv.getContext('2d')!
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8

    const badge = () => {
      g.clearRect(0, 0, size, size)
      const base = new THREE.Color(logo.colour)
      const deep = base.clone().multiplyScalar(0.62)
      const grad = g.createLinearGradient(0, 0, size, size)
      grad.addColorStop(0, `#${base.getHexString()}`)
      grad.addColorStop(1, `#${deep.getHexString()}`)
      g.fillStyle = grad
      g.beginPath()
      g.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = 'rgba(255,255,255,.55)'
      g.lineWidth = 10
      g.stroke()
      g.fillStyle = '#ffffff'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      const px = logo.initials.length >= 3 ? 150 : logo.initials.length === 2 ? 190 : 230
      g.font = `600 ${px}px Inter, system-ui, sans-serif`
      g.fillText(logo.initials, size / 2, size / 2 + px * 0.04)
      tex.needsUpdate = true
    }
    badge()

    // A listed brand icon replaces the initials: drawn white on the same coloured disc.
    const src = LOGO_FILES[logo.key]
    if (src) {
      const img = new Image()
      img.onload = () => {
        const glyph = document.createElement('canvas')
        glyph.width = glyph.height = size
        const gg = glyph.getContext('2d')!
        const box = size * 0.5
        gg.drawImage(img, (size - box) / 2, (size - box) / 2, box, box)
        gg.globalCompositeOperation = 'source-in' // keep the icon's shape, paint it white
        gg.fillStyle = '#ffffff'
        gg.fillRect(0, 0, size, size)
        badge()
        // clear the initials, then lay the white icon on the disc
        const base = new THREE.Color(logo.colour)
        const deep = base.clone().multiplyScalar(0.62)
        const grad = g.createLinearGradient(0, 0, size, size)
        grad.addColorStop(0, `#${base.getHexString()}`)
        grad.addColorStop(1, `#${deep.getHexString()}`)
        g.fillStyle = grad
        g.beginPath()
        g.arc(size / 2, size / 2, size * 0.4, 0, Math.PI * 2)
        g.fill()
        g.drawImage(glyph, 0, 0)
        tex.needsUpdate = true
      }
      img.src = src
    }
    return tex
  }, [logo.key, logo.initials, logo.colour])
}

/**
 * The agent's logo floating inside the glass, always turned toward the viewer. Drawn as an opaque
 * cut-out (alphaTest) so the glass refracts it like the ribbons.
 */
function LogoBadge({ radius, logo, state }: { radius: number; logo: { key: string; initials: string; colour: string }; state: OrbState }) {
  const map = useLogoTexture(logo)
  const mesh = useRef<THREE.Mesh>(null)
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const camera = useThree((s) => s.camera)
  const parentQ = useMemo(() => new THREE.Quaternion(), [])
  const pale = useMemo(() => new THREE.Color('#CDD3DC'), [])
  useEffect(() => () => map.dispose(), [map])
  useFrame((_, raw) => {
    const m = mesh.current
    if (m?.parent) {
      // face the camera regardless of how the marble's parents are rotated
      m.parent.getWorldQuaternion(parentQ).invert()
      m.quaternion.copy(parentQ).multiply(camera.quaternion)
    }
    if (mat.current) {
      const target = state === 'queued' ? pale : WHITE
      mat.current.color.lerp(target, 1 - Math.exp(-Math.min(raw, 0.05) * 4))
    }
  })
  return (
    <mesh ref={mesh} raycast={() => null}>
      <planeGeometry args={[radius * 1.15, radius * 1.15]} />
      <meshBasicMaterial ref={mat} map={map} alphaTest={0.5} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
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

function OrbitRing({ radius, state, dark }: { radius: number; state: OrbState; dark: boolean }) {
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
  useEffect(() => {
    ;(line.material as THREE.LineBasicMaterial).color.set(dark ? '#E9EDF4' : INK)
  }, [line, dark])
  useFrame((_, raw) => {
    const m = line.material as THREE.LineBasicMaterial
    const target = state === 'queued' ? 0.07 : state === 'done' ? 0.16 : 0.12
    m.opacity += (target - m.opacity) * (1 - Math.exp(-Math.min(raw, 0.05) * 3))
  })
  return <primitive object={line} raycast={() => null} />
}

/** The studio sweep: white at the centre fading to pale cool grey, with a soft horizon band the glass can refract. */
function StudioSweep({ dark }: { dark: boolean }) {
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    const [c0, c1, c2, hz] = dark ? ['#232A38', '#121620', '#07090D', '60,70,90'] : ['#FFFFFF', '#EEF1F5', '#DCE1E9', '201,209,221']
    const cv = document.createElement('canvas')
    cv.width = 1024
    cv.height = 1024
    const g = cv.getContext('2d')!
    const gr = g.createRadialGradient(512, 430, 0, 512, 430, 760)
    gr.addColorStop(0, c0)
    gr.addColorStop(0.55, c1)
    gr.addColorStop(1, c2)
    g.fillStyle = gr
    g.fillRect(0, 0, 1024, 1024)
    // a faint horizon where the sweep would curve into the floor
    const band = g.createLinearGradient(0, 600, 0, 760)
    band.addColorStop(0, `rgba(${hz},0)`)
    band.addColorStop(0.5, `rgba(${hz},.35)`)
    band.addColorStop(1, `rgba(${hz},0)`)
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
  }, [scene, dark])
  return null
}

const clickGuard = (fn: () => void) => (e: ThreeEvent<MouseEvent>) => {
  if (e.delta > 5) return // that was a drag, not a click
  e.stopPropagation()
  fn()
}

function Project({
  registry,
  onFocus,
  slow,
  complete,
  reduceMotion,
  hub,
}: {
  registry: MutableRefObject<Registry>
  onFocus: (id: string) => void
  slow: number
  complete: boolean
  reduceMotion: boolean
  hub: Headmaster
}) {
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
        glass={hub.isVoiceOS ? HUB_GLASS : hub.colour}
        style="rainbow"
        seed={hub.id}
        state={complete ? 'done' : 'working'}
        slow={slow}
        onClick={clickGuard(() => onFocus(PROJECT_ID))}
        bodyRef={body}
        flare={flare}
        logo={hub.logo ?? undefined}
      />
    </group>
  )
}

function Agent({ a, focused, registry, onFocus, slow, dark }: { a: AgentBody; focused: boolean; registry: MutableRefObject<Registry>; onFocus: (id: string) => void; slow: number; dark: boolean }) {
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
      <OrbitRing radius={a.orbit} state={a.orb} dark={dark} />
      <group ref={pivot} rotation={[0, a.phase, 0]}>
        <group ref={holder} position={[a.orbit, 0, 0]}>
          <Marble
            radius={a.radius}
            glass={a.c2}
            style={a.texture}
            seed={a.id}
            state={a.orb}
            slow={slow}
            onClick={clickGuard(() => onFocus(a.id))}
            logo={{ key: logoKeyFor(a.id), initials: initialsFor(a.name), colour: a.c2 }}
          />
        </group>
      </group>
    </>
  )
}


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

/** Done or still working, right on the marble's name. */
function StatusChip({ status }: { status: string }) {
  const done = status === 'Done'
  const working = status === 'Working' || /^\d+%$/.test(status) || status === 'Planning'
  const locked = status === 'Locked'
  const broken = status === "Can't connect" || status === 'Failed'
  const tone = broken
    ? 'bg-error-wash text-error'
    : done
      ? 'bg-done-wash text-done-ink'
      : working
        ? 'bg-acc-wash text-acc'
        : locked
          ? 'bg-gate-wash text-gate-ink'
          : 'bg-ground text-dim'
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${tone}`}>
      {done && (
        <svg viewBox="0 0 12 12" aria-hidden="true" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 6.2 5 8.5l4.5-5" />
        </svg>
      )}
      {working && <i className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" aria-hidden="true" />}
      {locked && <LockIcon className="size-2.5" />}
      {broken && <i className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
      {status === 'Working' ? 'Working' : status}
    </span>
  )
}

type LabelEls = MutableRefObject<Map<string, HTMLButtonElement>>

/**
 * Plain DOM labels, moved under their marble every frame (cheaper and calmer than one React root per label).
 * Labels that would overlap are nudged down.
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
    labels.current.forEach((el, id) => {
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
  })
  return null
}

export default function Galaxy({ agents, focusedId, onFocus, reduceMotion, projectStatus, complete, leftInset = 0, dark = false, hub }: GalaxyProps) {
  const registry = useRef<Registry>(new Map())
  const labels = useRef(new Map<string, HTMLButtonElement>())
  const slow = reduceMotion ? 0.2 : 1
  const labelRef = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) labels.current.set(id, el)
    else labels.current.delete(id)
  }
  const items = [
    { id: PROJECT_ID, name: hub.name, role: 'headmaster', sub: projectStatus, colour: hub.colour },
    ...agents.map((a) => ({ id: a.id, name: a.name, role: '', sub: a.status, colour: a.c2 })),
  ]

  return (
    <>
      <Canvas
        className="!fixed inset-0 cursor-grab active:cursor-grabbing"
        dpr={[1.5, 2]}
        camera={{ fov: 45, near: 0.1, far: 2000, position: HOME.toArray() }}
        gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        aria-label={`Agent marbles: the centre marble is the headmaster, ${hub.name}; each orbiting marble is an AI agent`}
      >
        <StudioSweep dark={dark} />
        <Environment files="/hdri/studio_small_03_1k.hdr" background={false}>
          {/* rectangular softboxes: the square studio highlights in the glass */}
          <Lightformer form="rect" intensity={3} position={[-6, 9, 8]} rotation={[-Math.PI / 4, -0.5, 0]} scale={[7, 5, 1]} />
          <Lightformer form="rect" intensity={1.6} position={[8, 5, 6]} rotation={[0, Math.PI / 3, 0]} scale={[4, 6, 1]} />
        </Environment>
        <Project registry={registry} onFocus={onFocus} slow={slow} complete={complete} reduceMotion={reduceMotion} hub={hub} />
        {agents.map((a) => (
          <Agent key={a.id} a={a} focused={focusedId === a.id} registry={registry} onFocus={onFocus} slow={slow} dark={dark} />
        ))}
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
            aria-label={`${l.name}${l.role ? `, ${l.role}` : ''}, ${l.sub}. Open details`}
            style={{ display: 'none' }}
            className="pointer-events-auto absolute left-0 top-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface/90 py-1 pl-2 pr-2.5 text-[13px] font-medium text-ink shadow-[0_1px_2px_rgba(14,21,38,.06),0_4px_12px_-4px_rgba(14,21,38,.12)] transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc"
          >
            <i className="size-2 rounded-full" style={{ background: l.colour }} aria-hidden="true" />
            <b className="font-semibold">{l.name}</b>
            {l.role && <span className="text-dim">{l.role}</span>}
            <StatusChip status={l.sub} />
          </button>
        ))}
      </div>
    </>
  )
}
