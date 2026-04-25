import './style.css'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { createCaveMesh } from './scene/cave'
import { createCloudTexture, createEnvironmentSegment, createStarTexture, createTrailStarSystem, updateTrailStars } from './scene/environment'
import { distanceFadeFar, distanceFadeNear, laneColors, laneOffsets, pathFrame, segmentLength, segmentsAhead, segmentsBehind, speed } from './scene/path'
import { applyTrackGradient, createTrackSegment } from './scene/tracks'
import type { FogEntry, SegmentData } from './scene/types'
import type { TrackFadeUniforms } from './scene/tracks'
import type { TrackGradientUniforms } from './scene/tracks'

const app = document.querySelector<HTMLDivElement>('#app')

if (!app) {
  throw new Error('App root not found')
}

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x02030a)
scene.fog = new THREE.Fog(0x02030a, 180, 560)

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 3000)

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 0.98
app.appendChild(renderer.domElement)

const fpsPanel = document.createElement('div')
fpsPanel.className = 'fps-panel'
fpsPanel.textContent = 'FPS 0'
app.appendChild(fpsPanel)

const rhythmPanel = document.createElement('div')
rhythmPanel.className = 'fps-panel'
rhythmPanel.style.top = '52px'
rhythmPanel.textContent = 'Score 0 | Combo 0 | Last -'
app.appendChild(rhythmPanel)

const composer = new EffectComposer(renderer)
composer.setSize(window.innerWidth, window.innerHeight)

const renderPass = new RenderPass(scene, camera)
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.56, 0.26, 0.58)
composer.addPass(renderPass)
composer.addPass(bloomPass)

const ambientLight = new THREE.AmbientLight(0xffffff, 0.8)
const directionalLight = new THREE.DirectionalLight(0xaec8ff, 1.5)
directionalLight.position.set(8, 20, 12)
const hemisphereLight = new THREE.HemisphereLight(0x7a88ff, 0x080816, 1.15)
scene.add(ambientLight, directionalLight, hemisphereLight)

const playerGlowVertexShader = `
varying vec2 vUv;
varying vec3 vWorldPosition;

void main() {
  vUv = uv;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`

const playerGlowFragmentShader = `
varying vec2 vUv;
varying vec3 vWorldPosition;
uniform float trackBaseHue;
uniform float trackSaturation;
uniform float trackLightness;
uniform float trackHueScale;
uniform float trackLaneShift;
uniform float trackTravelDistance;
uniform float trackFadeNear;
uniform float trackFadeFar;
uniform float glowOpacity;

vec3 hueToRgb(float hue) {
  vec3 rgb = abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0;
  return clamp(rgb, 0.0, 1.0);
}

vec3 hslToRgb(vec3 hsl) {
  vec3 rgb = hueToRgb(hsl.x);
  float chroma = (1.0 - abs(2.0 * hsl.z - 1.0)) * hsl.y;
  return (rgb - 0.5) * chroma + hsl.z;
}

float trackVisibility() {
  float aheadDistance = max(0.0, vWorldPosition.z - trackTravelDistance);
  return 1.0 - smoothstep(trackFadeNear, trackFadeFar, aheadDistance);
}

vec3 trackEnergyColor() {
  float hue = fract(trackBaseHue + trackLaneShift + vWorldPosition.z * trackHueScale);
  vec3 color = hslToRgb(vec3(hue, trackSaturation, trackLightness));
  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float boost = mix(1.9, 1.15, smoothstep(0.16, 0.72, luminance));
  return mix(color, vec3(1.0), 0.18) * boost;
}

void main() {
  vec2 centered = (vUv - 0.5) * 2.0;
  float diamond = max(abs(centered.x), abs(centered.y));
  float core = exp(-pow(diamond * 8, 2.0)) * 0.62;
  float halo = exp(-pow(diamond * 1.15, 2.0)) * 0.68;
  float edgeFade = 1.0 - smoothstep(0.78, 1.0, diamond);
  float shape = clamp((core + halo) * edgeFade, 0.0, 1.0);
  float visibility = trackVisibility();
  float alpha = shape * glowOpacity * visibility;
  vec3 color = trackEnergyColor() * (0.82 + shape * 0.85);
  gl_FragColor = vec4(color, alpha);
}
`

const playerShip = new THREE.Group()
type HitResult = 'perfect' | 'great' | 'good' | 'miss'
type DirectionPress = 'left' | 'right'

type HitNote = {
  z: number
  laneIndex: number
  group: THREE.Group
  coreMaterial: THREE.MeshStandardMaterial
  active: boolean
}

type DirectionNote = {
  z: number
  laneIndex: number
  requiredDirection: DirectionPress
  group: THREE.Group
  ringMaterial: THREE.MeshStandardMaterial
  markerMaterial: THREE.MeshStandardMaterial
  active: boolean
}

const initialLaneIndex = Math.floor(laneOffsets.length * 0.5)
const laneColorHsl = laneColors.map((laneColor) => {
  const color = new THREE.Color(laneColor)
  const hsl = { h: 0, s: 0, l: 0 }
  color.getHSL(hsl)
  return hsl
})
const initialLaneColor = laneColorHsl[initialLaneIndex]
const playerHullMaterial = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xffffff,
  emissiveIntensity: 1.05,
  roughness: 0.2,
  metalness: 0.1,
  transparent: true,
  opacity: 1,
})
const playerGlowUniforms = {
  trackBaseHue: { value: initialLaneColor.h },
  trackSaturation: { value: Math.min(initialLaneColor.s * 1.05, 1) },
  trackLightness: { value: Math.min(initialLaneColor.l * 0.98, 1) },
  trackHueScale: { value: 0.00032 },
  trackLaneShift: { value: initialLaneIndex * 0.08 },
  trackTravelDistance: { value: 0 },
  trackFadeNear: { value: distanceFadeNear },
  trackFadeFar: { value: distanceFadeFar },
  glowOpacity: { value: 0.09 },
}
const playerGlowMaterial = new THREE.ShaderMaterial({
  uniforms: playerGlowUniforms,
  vertexShader: playerGlowVertexShader,
  fragmentShader: playerGlowFragmentShader,
  transparent: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
})
applyTrackGradient(playerHullMaterial, initialLaneIndex)
playerGlowMaterial.userData.trackFadeUniforms = {
  travelDistance: playerGlowUniforms.trackTravelDistance,
  fadeNear: playerGlowUniforms.trackFadeNear,
  fadeFar: playerGlowUniforms.trackFadeFar,
} satisfies TrackFadeUniforms
const playerHull = new THREE.Mesh(
  new THREE.PlaneGeometry(1.5, 1.5).rotateZ(Math.PI * 0.25).rotateX(-Math.PI * 0.5),
  playerHullMaterial
)
playerHull.scale.set(0.80, 1, 0.6)

const playerGlow = new THREE.Mesh(
  new THREE.PlaneGeometry(3.2, 3.2).rotateZ(Math.PI * 0.25).rotateX(-Math.PI * 0.5),
  playerGlowMaterial
)
playerGlow.position.y = 0.01
playerGlow.scale.set(0.96, 1, 1.95)
playerShip.add(playerGlow, playerHull)
scene.add(playerShip)

const hitNoteWindowPerfect = 6
const hitNoteWindowGreat = 10
const hitNoteWindowGood = 14
const hitNoteSpawnStart = 120
const hitNoteSpawnStep = 34
const hitNoteCount = 90
const hitNotes: HitNote[] = []
const directionNoteSpawnStart = 190
const directionNoteSpawnStep = 74
const directionNoteCount = 30
const directionNotes: DirectionNote[] = []
let score = 0
let combo = 0
let lastHitResult: HitResult | '-' = '-'

const activeSegments = new Map<number, SegmentData>()

function disposeGroup(group: THREE.Group) {
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose()
      const material = object.material
      if (Array.isArray(material)) {
        material.forEach((item) => item.dispose())
      } else {
        material.dispose()
      }
    }
    if (object instanceof THREE.Points) {
      object.geometry.dispose()
      object.material.dispose()
    }
    if (object instanceof THREE.Line) {
      object.geometry.dispose()
      object.material.dispose()
    }
    if (object instanceof THREE.Sprite) {
      object.material.dispose()
    }
  })
}
const starTexture = createStarTexture()
const cloudTexture = createCloudTexture()
const trailStarSystem = createTrailStarSystem(starTexture)
scene.add(trailStarSystem.group)

function createSegment(index: number) {
  const zStart = index * segmentLength
  const zEnd = zStart + segmentLength
  const coreMaterials: THREE.MeshStandardMaterial[] = []
  const glowMaterialsLocal: THREE.MeshBasicMaterial[] = []
  const fogEntries: FogEntry[] = []
  const { mesh: caveMesh, material: caveMaterial } = createCaveMesh(zStart, zEnd)
  const trackGroup = createTrackSegment(index, coreMaterials, glowMaterialsLocal)
  const environmentGroup = createEnvironmentSegment(starTexture, cloudTexture, zStart, zEnd, fogEntries)

  const segment: SegmentData = {
    index,
    caveMesh,
    trackGroup,
    environmentGroup,
    caveMaterial,
    coreMaterials,
    glowMaterials: glowMaterialsLocal,
    fogEntries,
  }

  activeSegments.set(index, segment)
  scene.add(caveMesh, trackGroup, environmentGroup)
}

function removeSegment(index: number) {
  const segment = activeSegments.get(index)
  if (!segment) return
  scene.remove(segment.caveMesh, segment.trackGroup, segment.environmentGroup)
  segment.caveMesh.geometry.dispose()
  segment.caveMaterial.dispose()
  disposeGroup(segment.trackGroup)
  disposeGroup(segment.environmentGroup)
  activeSegments.delete(index)
}

function ensureSegments(travelDistance: number) {
  const currentIndex = Math.floor(travelDistance / segmentLength)
  const minIndex = currentIndex - segmentsBehind
  const maxIndex = currentIndex + segmentsAhead

  for (let index = minIndex; index <= maxIndex; index += 1) {
    if (!activeSegments.has(index)) {
      createSegment(index)
    }
  }

  const stale: number[] = []
  activeSegments.forEach((_, index) => {
    if (index < minIndex || index > maxIndex) {
      stale.push(index)
    }
  })

  stale.forEach(removeSegment)
}

const clock = new THREE.Clock()
const lookAheadDistance = 18
const cameraLift = 7
const cameraPullback = 9
const cameraLookDown = 5
const shipFollowDistance = 5.4
const shipLift = 0
const laneSwitchSmoothness = 22
const shipBankSmoothness = 12
const shipBankStrength = 0.012
const shipBankMax = 0.32
const playerShipOffset = new THREE.Vector3()
const playerCameraOffset = new THREE.Vector3()
const playerLookOffset = new THREE.Vector3()
const playerShipRotationMatrix = new THREE.Matrix4()
const playerShipQuaternion = new THREE.Quaternion()
let targetLaneIndex = initialLaneIndex
let laneOffsetCurrent = laneOffsets[targetLaneIndex]
let laneOffsetVelocity = 0
let shipBankCurrent = 0
let lastFrameTimestamp = performance.now()
let fpsSampleElapsed = 0
let fpsSampleFrames = 0

function updateTrackFadeUniforms(
  material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.ShaderMaterial,
  travelDistance: number
) {
  const trackFadeUniforms = material.userData.trackFadeUniforms as TrackFadeUniforms | undefined
  if (!trackFadeUniforms) return
  trackFadeUniforms.travelDistance.value = travelDistance
  trackFadeUniforms.fadeNear.value = distanceFadeNear
  trackFadeUniforms.fadeFar.value = distanceFadeFar
}

function laneContinuousIndexFromOffset(offset: number) {
  const firstOffset = laneOffsets[0]
  const lastOffset = laneOffsets[laneOffsets.length - 1]
  const laneSpan = Math.max(0.0001, lastOffset - firstOffset)
  const normalized = THREE.MathUtils.clamp((offset - firstOffset) / laneSpan, 0, 1)
  return normalized * (laneOffsets.length - 1)
}

function sampleLaneGradient(offset: number) {
  const continuousIndex = laneContinuousIndexFromOffset(offset)
  const indexLow = Math.floor(continuousIndex)
  const indexHigh = Math.min(laneColorHsl.length - 1, indexLow + 1)
  const t = THREE.MathUtils.clamp(continuousIndex - indexLow, 0, 1)
  const low = laneColorHsl[indexLow]
  const high = laneColorHsl[indexHigh]
  const baseHue = THREE.MathUtils.lerp(low.h, high.h, t)
  const saturation = THREE.MathUtils.lerp(low.s, high.s, t)
  const lightness = THREE.MathUtils.lerp(low.l, high.l, t)
  const laneShift = continuousIndex * 0.08
  return { baseHue, saturation, lightness, laneShift }
}

function updateTrackGradientUniforms(material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial, laneOffset: number) {
  const trackGradientUniforms = material.userData.trackGradientUniforms as TrackGradientUniforms | undefined
  if (!trackGradientUniforms) return
  const gradient = sampleLaneGradient(laneOffset)
  trackGradientUniforms.baseHue.value = gradient.baseHue
  trackGradientUniforms.saturation.value = Math.min(gradient.saturation * 1.05, 1)
  trackGradientUniforms.lightness.value = Math.min(gradient.lightness * 0.98, 1)
  trackGradientUniforms.laneShift.value = gradient.laneShift
}

function updateRhythmPanel() {
  rhythmPanel.textContent = `Score ${score} | Combo ${combo} | Last ${lastHitResult.toUpperCase()}`
}

function removeHitNote(note: HitNote) {
  if (!note.active) return
  note.active = false
  scene.remove(note.group)
  note.group.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose()
    }
  })
  note.coreMaterial.dispose()
}

function removeDirectionNote(note: DirectionNote) {
  if (!note.active) return
  note.active = false
  scene.remove(note.group)
  note.group.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose()
    }
  })
  note.ringMaterial.dispose()
  note.markerMaterial.dispose()
}

function createHitNote(z: number, laneIndex: number) {
  const coreMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.08,
    roughness: 0.22,
    metalness: 0.12,
    transparent: true,
    opacity: 1,
  })
  applyTrackGradient(coreMaterial, laneIndex)

  const coreMesh = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.10, 0.1), coreMaterial)
  const group = new THREE.Group()
  group.add(coreMesh)
  scene.add(group)

  const note: HitNote = {
    z,
    laneIndex,
    group,
    coreMaterial,
    active: true,
  }
  hitNotes.push(note)
}

function createHitNoteChart() {
  const lanePattern = [1, 1, 2, 1, 0, 1, 2, 1, 0]
  for (let index = 0; index < hitNoteCount; index += 1) {
    const laneIndex = lanePattern[index % lanePattern.length]
    const jitter = Math.sin(index * 1.37) * 2.8
    const z = hitNoteSpawnStart + index * hitNoteSpawnStep + jitter
    createHitNote(z, laneIndex)
  }
}

function createDirectionNote(z: number, laneIndex: number, requiredDirection: DirectionPress) {
  const ringMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.02,
    roughness: 0.24,
    metalness: 0.1,
    transparent: true,
    opacity: 1,
  })
  const markerMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.28,
    roughness: 0.22,
    metalness: 0.12,
    transparent: true,
    opacity: 1,
  })
  applyTrackGradient(ringMaterial, laneIndex)
  applyTrackGradient(markerMaterial, laneIndex)

  const ringGroup = new THREE.Group()
  const sideLength = 3.2
  const sideThickness = 0.12
  const sideDepth = 0.16
  const ringParts = [
    { x: 1.1, y: 1.1, rot: -Math.PI * 0.25 },
    { x: 1.1, y: -1.1, rot: Math.PI * 0.25 },
    { x: -1.1, y: 1.1, rot: Math.PI * 0.25 },
    { x: -1.1, y: -1.1, rot: -Math.PI * 0.25 },
  ]

  ringParts.forEach(({ x, y, rot }) => {
    const side = new THREE.Mesh(new THREE.BoxGeometry(sideLength, sideThickness, sideDepth), ringMaterial)
    side.position.set(x, y, 0)
    side.rotation.z = rot
    ringGroup.add(side)
  })

  const markerGroup = new THREE.Group()
  const markerX = requiredDirection === 'left' ? 2.45 : -2.45
  markerGroup.position.set(markerX, 0, 0)
  const markerSegmentA = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.12, 0.12), markerMaterial)
  const markerSegmentB = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.12, 0.12), markerMaterial)
  markerSegmentA.position.set(0.0, 0.28, 0)
  markerSegmentB.position.set(0.0, -0.28, 0)
  markerSegmentA.rotation.z = -Math.PI * 0.22
  markerSegmentB.rotation.z = Math.PI * 0.22
  if (requiredDirection === 'right') {
    markerGroup.scale.x = -1
  }
  markerGroup.add(markerSegmentA, markerSegmentB)

  const judgeBar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.1, 0.14), markerMaterial)

  const group = new THREE.Group()
  group.add(ringGroup, markerGroup, judgeBar)
  scene.add(group)

  directionNotes.push({
    z,
    laneIndex,
    requiredDirection,
    group,
    ringMaterial,
    markerMaterial,
    active: true,
  })
}

function createDirectionNoteChart() {
  for (let index = 0; index < directionNoteCount; index += 1) {
    const laneIndex = index % 2 === 0 ? 0 : 2
    const requiredDirection: DirectionPress = laneIndex === 0 ? 'left' : 'right'
    const jitter = Math.cos(index * 1.19) * 4.6
    const z = directionNoteSpawnStart + index * directionNoteSpawnStep + jitter
    createDirectionNote(z, laneIndex, requiredDirection)
  }
}

function judgeHitDistance(distance: number): HitResult {
  if (distance <= hitNoteWindowPerfect) return 'perfect'
  if (distance <= hitNoteWindowGreat) return 'great'
  if (distance <= hitNoteWindowGood) return 'good'
  return 'miss'
}

function applyHitResult(result: HitResult) {
  if (result === 'perfect') {
    score += 300
    combo += 1
  } else if (result === 'great') {
    score += 180
    combo += 1
  } else if (result === 'good') {
    score += 90
    combo += 1
  } else {
    combo = 0
  }
  lastHitResult = result
  updateRhythmPanel()
}

function attemptHitNote(travelDistance: number) {
  const shipDistance = travelDistance + shipFollowDistance
  const laneContinuousIndex = laneContinuousIndexFromOffset(laneOffsetCurrent)
  const currentLaneIndex = THREE.MathUtils.clamp(Math.round(laneContinuousIndex), 0, laneOffsets.length - 1)
  let bestNote: HitNote | null = null
  let bestDistance = Number.POSITIVE_INFINITY

  hitNotes.forEach((note) => {
    if (!note.active || note.laneIndex !== currentLaneIndex) return
    const distance = Math.abs(note.z - shipDistance)
    if (distance < bestDistance) {
      bestDistance = distance
      bestNote = note
    }
  })

  if (!bestNote) {
    applyHitResult('miss')
    return
  }

  const result = judgeHitDistance(bestDistance)
  if (result === 'miss') {
    applyHitResult('miss')
    return
  }

  applyHitResult(result)
  removeHitNote(bestNote)
}

function attemptDirectionNote(direction: DirectionPress, travelDistance: number) {
  const shipDistance = travelDistance + shipFollowDistance
  const laneContinuousIndex = laneContinuousIndexFromOffset(laneOffsetCurrent)
  const currentLaneIndex = THREE.MathUtils.clamp(Math.round(laneContinuousIndex), 0, laneOffsets.length - 1)
  let bestNote: DirectionNote | null = null
  let bestDistance = Number.POSITIVE_INFINITY

  directionNotes.forEach((note) => {
    if (!note.active || note.laneIndex !== currentLaneIndex) return
    const distance = Math.abs(note.z - shipDistance)
    if (distance < bestDistance) {
      bestDistance = distance
      bestNote = note
    }
  })

  if (bestNote === null || bestDistance > hitNoteWindowGood) {
    return
  }
  const targetNote: DirectionNote = bestNote

  if (targetNote.requiredDirection !== direction) {
    applyHitResult('miss')
    removeDirectionNote(targetNote)
    return
  }

  const result = judgeHitDistance(bestDistance)
  if (result === 'miss') {
    applyHitResult('miss')
    removeDirectionNote(targetNote)
    return
  }

  applyHitResult(result)
  removeDirectionNote(targetNote)
}

function updateHitNotes(travelDistance: number, elapsedTime: number) {
  const shipDistance = travelDistance + shipFollowDistance
  hitNotes.forEach((note, index) => {
    if (!note.active) return

    if (note.z < shipDistance - hitNoteWindowGood) {
      removeHitNote(note)
      applyHitResult('miss')
      return
    }

    const frame = pathFrame(note.z)
    const laneOffset = laneOffsets[note.laneIndex]
    note.group.position.copy(frame.position)
    note.group.position.add(playerShipOffset.copy(frame.right).multiplyScalar(laneOffset))
    note.group.position.add(playerCameraOffset.copy(frame.up).multiplyScalar(0.02))

    playerShipRotationMatrix.makeBasis(frame.right, frame.up, frame.forward)
    playerShipQuaternion.setFromRotationMatrix(playerShipRotationMatrix)
    note.group.quaternion.copy(playerShipQuaternion)

    updateTrackFadeUniforms(note.coreMaterial, travelDistance)
    note.coreMaterial.emissiveIntensity = 1.1 + Math.sin(elapsedTime * 3.1 + index * 0.33) * 0.1
  })
}

function updateDirectionNotes(travelDistance: number, elapsedTime: number) {
  const shipDistance = travelDistance + shipFollowDistance
  directionNotes.forEach((note, index) => {
    if (!note.active) return

    if (note.z < shipDistance - hitNoteWindowGood) {
      removeDirectionNote(note)
      applyHitResult('miss')
      return
    }

    const frame = pathFrame(note.z)
    const laneOffset = laneOffsets[note.laneIndex]
    note.group.position.copy(frame.position)
    note.group.position.add(playerShipOffset.copy(frame.right).multiplyScalar(laneOffset))
    note.group.position.add(playerCameraOffset.copy(frame.up).multiplyScalar(0.03))

    playerShipRotationMatrix.makeBasis(frame.right, frame.up, frame.forward)
    playerShipQuaternion.setFromRotationMatrix(playerShipRotationMatrix)
    note.group.quaternion.copy(playerShipQuaternion)

    updateTrackFadeUniforms(note.ringMaterial, travelDistance)
    updateTrackFadeUniforms(note.markerMaterial, travelDistance)
    note.ringMaterial.emissiveIntensity = 1.0 + Math.sin(elapsedTime * 2.8 + index * 0.49) * 0.08
    note.markerMaterial.emissiveIntensity = 1.22 + Math.sin(elapsedTime * 3.6 + index * 0.63) * 0.12
  })
}

function shiftTargetLane(delta: number) {
  targetLaneIndex = THREE.MathUtils.clamp(targetLaneIndex + delta, 0, laneOffsets.length - 1)
}

function handleLaneInput(event: KeyboardEvent) {
  if (event.repeat) return
  const elapsedTime = clock.getElapsedTime()
  const travelDistance = 20 + elapsedTime * speed
  if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
    attemptDirectionNote('left', travelDistance)
    shiftTargetLane(1)
  }
  if (event.code === 'ArrowRight' || event.code === 'KeyD') {
    attemptDirectionNote('right', travelDistance)
    shiftTargetLane(-1)
  }
  if (event.code === 'ArrowUp' || event.code === 'KeyW') {
    attemptHitNote(travelDistance)
  }
}

function updateLaneState(deltaSeconds: number) {
  const previousOffset = laneOffsetCurrent
  const targetOffset = laneOffsets[targetLaneIndex]
  laneOffsetCurrent = THREE.MathUtils.damp(laneOffsetCurrent, targetOffset, laneSwitchSmoothness, deltaSeconds)
  laneOffsetVelocity = deltaSeconds > 0 ? (laneOffsetCurrent - previousOffset) / deltaSeconds : 0
  const targetBank = THREE.MathUtils.clamp(-laneOffsetVelocity * shipBankStrength, -shipBankMax, shipBankMax)
  shipBankCurrent = THREE.MathUtils.damp(shipBankCurrent, targetBank, shipBankSmoothness, deltaSeconds)
}

function updateCamera(travelDistance: number, laneOffset: number) {
  const frame = pathFrame(travelDistance)
  const aheadFrame = pathFrame(travelDistance + lookAheadDistance)

  ensureSegments(travelDistance)
  camera.position.copy(frame.position)
  camera.position.add(playerCameraOffset.copy(frame.right).multiplyScalar(laneOffset))
  camera.position.add(frame.up.clone().multiplyScalar(cameraLift))
  camera.position.add(frame.forward.clone().multiplyScalar(-cameraPullback))
  camera.lookAt(
    aheadFrame.position
      .clone()
      .add(playerLookOffset.copy(aheadFrame.right).multiplyScalar(laneOffset))
      .add(aheadFrame.up.clone().multiplyScalar(1.2 - cameraLookDown))
  )
}

function updatePlayerShip(travelDistance: number, laneOffset: number) {
  const shipDistance = travelDistance + shipFollowDistance
  const frame = pathFrame(shipDistance)

  playerShip.position.copy(frame.position)
  playerShip.position.add(playerCameraOffset.copy(frame.right).multiplyScalar(laneOffset))
  playerShip.position.add(playerShipOffset.copy(frame.up).multiplyScalar(shipLift))

  playerShipRotationMatrix.makeBasis(frame.right, frame.up, frame.forward)
  playerShipQuaternion.setFromRotationMatrix(playerShipRotationMatrix)
  playerShip.quaternion.copy(playerShipQuaternion)
  playerShip.rotateZ(shipBankCurrent)
}

function animate() {
  const now = performance.now()
  const frameTime = now - lastFrameTimestamp
  lastFrameTimestamp = now
  const deltaSeconds = Math.max(0.001, frameTime * 0.001)
  fpsSampleElapsed += frameTime
  fpsSampleFrames += 1

  if (fpsSampleElapsed >= 250) {
    fpsPanel.textContent = `FPS ${Math.round((fpsSampleFrames * 1000) / fpsSampleElapsed)}`
    fpsSampleElapsed = 0
    fpsSampleFrames = 0
  }

  const elapsedTime = clock.getElapsedTime()
  const travelDistance = 20 + elapsedTime * speed
  updateLaneState(deltaSeconds)
  updateCamera(travelDistance, laneOffsetCurrent)
  updatePlayerShip(travelDistance, laneOffsetCurrent)
  updateHitNotes(travelDistance, elapsedTime)
  updateDirectionNotes(travelDistance, elapsedTime)
  updateTrailStars(trailStarSystem.trailStars, elapsedTime, travelDistance, camera.position)

  const pulse = 1.02 + Math.sin(elapsedTime * 3.2) * 0.08
  const laneGradient = sampleLaneGradient(laneOffsetCurrent)
  updateTrackFadeUniforms(playerHullMaterial, travelDistance)
  updateTrackFadeUniforms(playerGlowMaterial, travelDistance)
  updateTrackGradientUniforms(playerHullMaterial, laneOffsetCurrent)
  playerGlowUniforms.trackBaseHue.value = laneGradient.baseHue
  playerGlowUniforms.trackSaturation.value = Math.min(laneGradient.saturation * 1.05, 1)
  playerGlowUniforms.trackLightness.value = Math.min(laneGradient.lightness * 0.98, 1)
  playerGlowUniforms.trackLaneShift.value = laneGradient.laneShift
  playerHullMaterial.emissiveIntensity = pulse + 0.08
  playerGlowUniforms.glowOpacity.value = 0.085 + Math.sin(elapsedTime * 3.6) * 0.01
  activeSegments.forEach((segment) => {
    segment.caveMaterial.uniforms.time.value = elapsedTime
    segment.coreMaterials.forEach((material, index) => {
      updateTrackFadeUniforms(material, travelDistance)
      material.opacity = 1
      material.emissiveIntensity = pulse + index * 0.04
    })
    segment.glowMaterials.forEach((material, index) => {
      updateTrackFadeUniforms(material, travelDistance)
      material.opacity = 0.05 + Math.sin(elapsedTime * 3.4 + index * 0.8) * 0.006
    })
    segment.fogEntries.forEach(({ material, baseOpacity, speed, phase }) => {
      material.opacity = baseOpacity * (0.82 + Math.sin(elapsedTime * speed + phase) * 0.18)
      material.rotation += 0.0007 * speed
    })
  })

  composer.render()
  requestAnimationFrame(animate)
}

function handleResize() {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  composer.setSize(window.innerWidth, window.innerHeight)
}

window.addEventListener('resize', handleResize)
window.addEventListener('keydown', handleLaneInput)

ensureSegments(20)
createHitNoteChart()
createDirectionNoteChart()
updateRhythmPanel()
animate()
