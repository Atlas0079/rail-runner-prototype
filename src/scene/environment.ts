import * as THREE from 'three'
import { pathFrame } from './path'
import type { FogEntry, TrailStarEntry } from './types'

function hash1(value: number) {
  const x = Math.sin(value) * 43758.5453123
  return x - Math.floor(x)
}

export function createStarTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Canvas 2D context not available')
  }

  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
  gradient.addColorStop(0.2, 'rgba(255, 255, 255, 0.95)')
  gradient.addColorStop(0.55, 'rgba(255, 255, 255, 0.45)')
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')

  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function createCloudTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Canvas 2D context not available')
  }

  context.clearRect(0, 0, 256, 256)

  for (let index = 0; index < 9; index += 1) {
    const x = 40 + Math.random() * 176
    const y = 40 + Math.random() * 176
    const radius = 26 + Math.random() * 54
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, 'rgba(255,255,255,0.26)')
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.18)')
    gradient.addColorStop(0.72, 'rgba(255,255,255,0.06)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function createStarfield(texture: THREE.Texture, zStart: number, zEnd: number) {
  const starCount = 1200
  const positions = new Float32Array(starCount * 3)
  const span = zEnd - zStart
  const cellSize = span / starCount
  const startCell = Math.floor(zStart / cellSize)

  for (let index = 0; index < starCount; index += 1) {
    const cell = startCell + index
    const i = index * 3
    const h0 = hash1(cell * 13.37 + 0.7)
    const h1 = hash1(cell * 19.11 + 1.9)
    const h2 = hash1(cell * 27.41 + 2.8)
    const z = cell * cellSize + h0 * cellSize
    const frame = pathFrame(z)
    const radialDistance = 60 + h1 * 180
    const angle = h2 * Math.PI * 2
    const offset = frame.right
      .clone()
      .multiplyScalar(Math.cos(angle) * radialDistance)
      .add(frame.up.clone().multiplyScalar(Math.sin(angle) * radialDistance))

    const point = frame.position.clone().add(offset)
    positions[i] = point.x
    positions[i + 1] = point.y
    positions[i + 2] = point.z
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))

  const material = new THREE.PointsMaterial({
    color: 0xffffff,
    map: texture,
    size: 1.1,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.45,
    alphaTest: 0.08,
    depthWrite: false,
  })

  return new THREE.Points(geometry, material)
}

function createFogField(
  texture: THREE.Texture,
  zStart: number,
  zEnd: number,
  count: number,
  radiusRange: [number, number],
  scaleRange: [number, number],
  opacityRange: [number, number],
  palette: number[],
  fogEntries: FogEntry[],
  layerSeed: number
) {
  const group = new THREE.Group()
  const span = zEnd - zStart
  const cellSize = span / count
  const startCell = Math.floor(zStart / cellSize)

  for (let index = 0; index < count; index += 1) {
    const cell = startCell + index
    const h0 = hash1(cell * 7.31 + layerSeed * 11.17 + 0.4)
    const h1 = hash1(cell * 11.73 + layerSeed * 3.91 + 1.2)
    const h2 = hash1(cell * 17.29 + layerSeed * 5.37 + 2.4)
    const h3 = hash1(cell * 23.83 + layerSeed * 9.47 + 3.7)
    const h4 = hash1(cell * 31.91 + layerSeed * 4.63 + 4.1)
    const h5 = hash1(cell * 43.07 + layerSeed * 8.71 + 5.8)
    const h6 = hash1(cell * 53.39 + layerSeed * 6.19 + 6.3)
    const h7 = hash1(cell * 67.13 + layerSeed * 2.87 + 7.9)

    const z = cell * cellSize + h0 * cellSize
    const frame = pathFrame(z)
    const radialDistance = THREE.MathUtils.lerp(radiusRange[0], radiusRange[1], h1)
    const angle = h2 * Math.PI * 2
    const alongOffset = (h3 - 0.5) * 20
    const sideways = frame.right.clone().multiplyScalar(Math.cos(angle) * radialDistance)
    const vertical = frame.up.clone().multiplyScalar(Math.sin(angle) * radialDistance * 0.55)
    const drift = frame.forward.clone().multiplyScalar(alongOffset)
    const point = frame.position.clone().add(sideways).add(vertical).add(drift)
    const colorIndex = Math.floor(h4 * palette.length) % palette.length

    const material = new THREE.SpriteMaterial({
      map: texture,
      color: palette[colorIndex],
      transparent: true,
      opacity: THREE.MathUtils.lerp(opacityRange[0], opacityRange[1], h5),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    const sprite = new THREE.Sprite(material)
    const scale = THREE.MathUtils.lerp(scaleRange[0], scaleRange[1], h6)
    sprite.position.copy(point)
    sprite.scale.set(scale, scale * THREE.MathUtils.lerp(0.65, 1.35, h7), 1)
    sprite.material.rotation = h7 * Math.PI * 2

    fogEntries.push({
      material,
      baseOpacity: material.opacity,
      speed: THREE.MathUtils.lerp(0.35, 0.9, h6),
      phase: h7 * Math.PI * 2,
    })

    group.add(sprite)
  }

  return group
}

function trailStarColor(hueSeed: number, saturationSeed: number, lightnessSeed: number) {
  return new THREE.Color().setHSL(
    hueSeed,
    THREE.MathUtils.lerp(0.72, 0.96, saturationSeed),
    THREE.MathUtils.lerp(0.58, 0.72, lightnessSeed)
  )
}

const tailVertexShader = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const tailFragmentShader = `
  uniform vec3 color;
  uniform float opacity;

  varying vec2 vUv;

  void main() {
    float widthFade = pow(max(0.0, 1.0 - abs(vUv.x * 2.0 - 1.0)), 1.9);
    float lengthFade = pow(max(0.0, 1.0 - vUv.y), 1.15);
    float headBoost = 0.72 + (1.0 - vUv.y) * 0.55;
    vec3 finalColor = mix(color, vec3(1.0), 0.24) * headBoost;
    float alpha = widthFade * lengthFade * opacity;
    gl_FragColor = vec4(finalColor, alpha);
  }
`

export function createTrailStarSystem(texture: THREE.Texture) {
  const group = new THREE.Group()
  const trailStars: TrailStarEntry[] = []
  const starCount = 22
  const recycleBehind = 10
  const recycleAhead = 260
  const recycleDistance = recycleBehind + recycleAhead
  const initialTravelDistance = 20

  for (let index = 0; index < starCount; index += 1) {
    const h0 = hash1(index * 9.13 + 0.4)
    const h1 = hash1(index * 13.91 + 1.7)
    const h2 = hash1(index * 17.47 + 2.3)
    const h3 = hash1(index * 21.37 + 3.9)
    const h4 = hash1(index * 27.61 + 4.8)
    const h5 = hash1(index * 33.19 + 5.4)
    const h6 = hash1(index * 39.43 + 6.2)
    const distribution = (index + h0) / starCount
    const speed = THREE.MathUtils.lerp(18, 72, h4)
    const trailLength = THREE.MathUtils.lerp(6, 18, h4)
    const coreScale = THREE.MathUtils.lerp(0.22, 0.36, h5)
    const glowScale = coreScale * THREE.MathUtils.lerp(3.2, 4.6, h6)
    const color = trailStarColor(
      THREE.MathUtils.euclideanModulo(h0 * 0.63 + h2 * 0.37 + h6 * 0.22, 1),
      THREE.MathUtils.euclideanModulo(h3 * 0.71 + h5 * 0.29, 1),
      THREE.MathUtils.euclideanModulo(h1 * 0.56 + h4 * 0.44, 1)
    )

    const coreMaterial = new THREE.SpriteMaterial({
      map: texture,
      color,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const glowMaterial = new THREE.SpriteMaterial({
      map: texture,
      color,
      transparent: true,
      opacity: THREE.MathUtils.lerp(0.18, 0.28, h5),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    const core = new THREE.Sprite(coreMaterial)
    const glow = new THREE.Sprite(glowMaterial)
    core.scale.set(coreScale, coreScale, 1)
    glow.scale.set(glowScale, glowScale, 1)

    const tailSpacing = 0.72
    const tailPointCount = THREE.MathUtils.clamp(Math.ceil(trailLength / tailSpacing) + 5, 12, 30)
    const tailBaseOpacity = THREE.MathUtils.lerp(0.12, 0.2, h6)
    const tailBaseWidth = glowScale * THREE.MathUtils.lerp(0.34, 0.34, h4)
    const tailPositions = new Float32Array(tailPointCount * 2 * 3)
    const tailUvs = new Float32Array(tailPointCount * 2 * 2)
    const tailIndices: number[] = []

    for (let pointIndex = 0; pointIndex < tailPointCount; pointIndex += 1) {
      const t = tailPointCount === 1 ? 0 : pointIndex / (tailPointCount - 1)
      const vertexOffset = pointIndex * 2
      tailUvs[vertexOffset * 2] = 0
      tailUvs[vertexOffset * 2 + 1] = t
      tailUvs[(vertexOffset + 1) * 2] = 1
      tailUvs[(vertexOffset + 1) * 2 + 1] = t

      if (pointIndex < tailPointCount - 1) {
        const nextVertexOffset = vertexOffset + 2
        tailIndices.push(vertexOffset, nextVertexOffset, vertexOffset + 1)
        tailIndices.push(vertexOffset + 1, nextVertexOffset, nextVertexOffset + 1)
      }
    }

    const tailGeometry = new THREE.BufferGeometry()
    const tailPositionAttribute = new THREE.BufferAttribute(tailPositions, 3)
    tailPositionAttribute.setUsage(THREE.DynamicDrawUsage)
    tailGeometry.setAttribute('position', tailPositionAttribute)
    tailGeometry.setAttribute('uv', new THREE.BufferAttribute(tailUvs, 2))
    tailGeometry.setIndex(tailIndices)

    const tailMaterial = new THREE.ShaderMaterial({
      uniforms: {
        color: { value: color.clone() },
        opacity: { value: tailBaseOpacity },
      },
      vertexShader: tailVertexShader,
      fragmentShader: tailFragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })

    const tailMesh = new THREE.Mesh(tailGeometry, tailMaterial)
    tailMesh.frustumCulled = false

    trailStars.push({
      core,
      glow,
      tailMesh,
      tailPositionAttribute,
      tailMaterial,
      tailPointCount,
      speed,
      trailLength,
      radialDistance: THREE.MathUtils.lerp(5, 16, h1),
      angle: h2 * Math.PI * 2,
      alongOffset: THREE.MathUtils.lerp(-10, 10, h3),
      baseZ: initialTravelDistance - recycleBehind + recycleDistance * distribution,
      recycleBehind,
      recycleAhead,
      recycleDistance,
      pulsePhase: h5 * Math.PI * 2,
      baseGlowOpacity: glowMaterial.opacity,
      tailBaseOpacity,
      tailBaseWidth,
    })

    group.add(tailMesh, glow, core)
  }

  return { group, trailStars }
}

function trailStarPosition(entry: TrailStarEntry, z: number) {
  const frame = pathFrame(z)
  const sideways = frame.right.clone().multiplyScalar(Math.cos(entry.angle) * entry.radialDistance)
  const vertical = frame.up.clone().multiplyScalar(Math.sin(entry.angle) * entry.radialDistance * 0.6)
  const drift = frame.forward.clone().multiplyScalar(entry.alongOffset)
  return frame.position.clone().add(sideways).add(vertical).add(drift)
}

export function updateTrailStars(trailStars: TrailStarEntry[], elapsedTime: number, travelDistance: number, cameraPosition: THREE.Vector3) {
  trailStars.forEach((entry) => {
    let headZ = entry.baseZ + elapsedTime * entry.speed
    if (headZ < travelDistance - entry.recycleBehind) {
      const distanceToRespawn = travelDistance + entry.recycleAhead - headZ
      const jumpCount = Math.max(1, Math.ceil(distanceToRespawn / entry.recycleDistance))
      entry.baseZ += entry.recycleDistance * jumpCount
      headZ += entry.recycleDistance * jumpCount
    }

    const headPoint = trailStarPosition(entry, headZ)
    entry.core.position.copy(headPoint)
    entry.glow.position.copy(headPoint)

    const glowMaterial = entry.glow.material
    if (glowMaterial instanceof THREE.SpriteMaterial) {
      glowMaterial.opacity = entry.baseGlowOpacity * (0.82 + Math.sin(elapsedTime * 2.6 + entry.pulsePhase) * 0.18)
    }

    const effectiveTrailLength = entry.trailLength
    entry.tailMaterial.uniforms.opacity.value = entry.tailBaseOpacity * (0.9 + Math.sin(elapsedTime * 2.1 + entry.pulsePhase) * 0.1)

    for (let pointIndex = 0; pointIndex < entry.tailPointCount; pointIndex += 1) {
      const t = entry.tailPointCount === 1 ? 0 : pointIndex / (entry.tailPointCount - 1)
      const sampleZ = headZ - effectiveTrailLength * t
      const point = trailStarPosition(entry, sampleZ)
      const neighborT = Math.min(1, t + 1 / Math.max(1, entry.tailPointCount - 1))
      const neighborZ = headZ - effectiveTrailLength * neighborT
      const neighborPoint = trailStarPosition(entry, neighborZ)
      const tangent = point.clone().sub(neighborPoint).normalize()
      const viewDirection = cameraPosition.clone().sub(point).normalize()
      const side = new THREE.Vector3().crossVectors(viewDirection, tangent)

      if (side.lengthSq() < 0.0001) {
        side.copy(pathFrame(sampleZ).right)
      } else {
        side.normalize()
      }

      const width = entry.tailBaseWidth * THREE.MathUtils.lerp(1.0, 0.1, Math.pow(t, 0.82))
      const left = point.clone().add(side.clone().multiplyScalar(width))
      const right = point.clone().add(side.multiplyScalar(-width))
      const vertexOffset = pointIndex * 2
      entry.tailPositionAttribute.setXYZ(vertexOffset, left.x, left.y, left.z)
      entry.tailPositionAttribute.setXYZ(vertexOffset + 1, right.x, right.y, right.z)
    }

    entry.tailPositionAttribute.needsUpdate = true
  })
}

export function createEnvironmentSegment(
  starTexture: THREE.Texture,
  cloudTexture: THREE.Texture,
  zStart: number,
  zEnd: number,
  fogEntries: FogEntry[]
) {
  const group = new THREE.Group()
  const nearFog = createFogField(cloudTexture, zStart, zEnd, 44, [14, 34], [12, 24], [0.018, 0.05], [0xffa8ef, 0x91e6ff, 0xffd18a], fogEntries, 1.0)
  const midFog = createFogField(cloudTexture, zStart, zEnd, 42, [24, 62], [20, 44], [0.016, 0.04], [0xb28cff, 0xffb3f3, 0x8fd9ff], fogEntries, 2.0)
  const farFog = createFogField(cloudTexture, zStart, zEnd, 34, [48, 112], [28, 64], [0.01, 0.026], [0x6656ff, 0xf4b4ff, 0x7bcfff], fogEntries, 3.0)
  group.add(farFog, midFog, nearFog, createStarfield(starTexture, zStart, zEnd))
  return group
}
