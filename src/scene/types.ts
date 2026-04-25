import * as THREE from 'three'

export type FogEntry = {
  material: THREE.SpriteMaterial
  baseOpacity: number
  speed: number
  phase: number
}

export type TrailStarEntry = {
  core: THREE.Sprite
  glow: THREE.Sprite
  tailMesh: THREE.Mesh
  tailPositionAttribute: THREE.BufferAttribute
  tailMaterial: THREE.ShaderMaterial
  tailPointCount: number
  speed: number
  trailLength: number
  radialDistance: number
  angle: number
  alongOffset: number
  baseZ: number
  recycleBehind: number
  recycleAhead: number
  recycleDistance: number
  pulsePhase: number
  baseGlowOpacity: number
  tailBaseOpacity: number
  tailBaseWidth: number
}

export type SegmentData = {
  index: number
  caveMesh: THREE.Mesh
  trackGroup: THREE.Group
  environmentGroup: THREE.Group
  caveMaterial: THREE.ShaderMaterial
  coreMaterials: THREE.MeshStandardMaterial[]
  glowMaterials: THREE.MeshBasicMaterial[]
  fogEntries: FogEntry[]
}
