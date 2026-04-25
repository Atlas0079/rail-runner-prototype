import * as THREE from 'three'
import { buildLaneCurve, distanceFadeFar, distanceFadeNear, laneColors, laneOffsets, segmentLength } from './path'

function trackColorAtZ(z: number, laneIndex: number) {
  const baseColor = new THREE.Color(laneColors[laneIndex])
  const hsl = { h: 0, s: 0, l: 0 }
  baseColor.getHSL(hsl)
  const hue = THREE.MathUtils.euclideanModulo(hsl.h + z * 0.00032 + laneIndex * 0.08, 1)
  const saturation = THREE.MathUtils.clamp(hsl.s * 1.05, 0, 1)
  const lightness = THREE.MathUtils.clamp(hsl.l * 0.98, 0, 1)
  return new THREE.Color().setHSL(hue, saturation, lightness)
}

export type TrackFadeUniforms = {
  travelDistance: { value: number }
  fadeNear: { value: number }
  fadeFar: { value: number }
}

export type TrackGradientUniforms = {
  baseHue: { value: number }
  saturation: { value: number }
  lightness: { value: number }
  laneShift: { value: number }
}

export function applyTrackGradient(material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial, laneIndex: number) {
  const baseColor = new THREE.Color(laneColors[laneIndex])
  const hsl = { h: 0, s: 0, l: 0 }
  baseColor.getHSL(hsl)
  const isCoreMaterial = material instanceof THREE.MeshStandardMaterial

  material.onBeforeCompile = (shader) => {
    shader.uniforms.trackBaseHue = { value: hsl.h }
    shader.uniforms.trackSaturation = { value: Math.min(hsl.s * 1.05, 1) }
    shader.uniforms.trackLightness = { value: Math.min(hsl.l * 0.98, 1) }
    shader.uniforms.trackHueScale = { value: 0.00032 }
    shader.uniforms.trackLaneShift = { value: laneIndex * 0.08 }
    shader.uniforms.trackTravelDistance = { value: 0 }
    shader.uniforms.trackFadeNear = { value: distanceFadeNear }
    shader.uniforms.trackFadeFar = { value: distanceFadeFar }

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vTrackWorldPosition;`
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vec4 trackWorldPosition = modelMatrix * vec4(transformed, 1.0);
vTrackWorldPosition = trackWorldPosition.xyz;`
    )

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vTrackWorldPosition;
uniform float trackBaseHue;
uniform float trackSaturation;
uniform float trackLightness;
uniform float trackHueScale;
uniform float trackLaneShift;
uniform float trackTravelDistance;
uniform float trackFadeNear;
uniform float trackFadeFar;

vec3 hueToRgb(float hue) {
  vec3 rgb = abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0;
  return clamp(rgb, 0.0, 1.0);
}

vec3 hslToRgb(vec3 hsl) {
  vec3 rgb = hueToRgb(hsl.x);
  float chroma = (1.0 - abs(2.0 * hsl.z - 1.0)) * hsl.y;
  return (rgb - 0.5) * chroma + hsl.z;
}

vec3 trackGradientColor() {
  float hue = fract(trackBaseHue + trackLaneShift + vTrackWorldPosition.z * trackHueScale);
  return hslToRgb(vec3(hue, trackSaturation, trackLightness));
}

float trackLuminance(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

vec3 trackEnergyColor() {
  vec3 color = trackGradientColor();
  float luminance = trackLuminance(color);
  float boost = mix(1.9, 1.15, smoothstep(0.16, 0.72, luminance));
  vec3 energized = mix(color, vec3(1.0), 0.18);
  return energized * boost;
}

vec3 trackShellColor() {
  vec3 energy = trackEnergyColor();
  return mix(energy, vec3(1.0), 0.28);
}

float trackVisibility() {
  float aheadDistance = max(0.0, vTrackWorldPosition.z - trackTravelDistance);
  return 1.0 - smoothstep(trackFadeNear, trackFadeFar, aheadDistance);
}`
    ).replace(
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      isCoreMaterial
        ? 'vec4 diffuseColor = vec4( trackGradientColor(), opacity * trackVisibility() );'
        : 'vec4 diffuseColor = vec4( trackShellColor(), opacity * trackVisibility() );'
    )

    if (isCoreMaterial) {
      shader.fragmentShader = shader.fragmentShader.replace(
        'vec3 totalEmissiveRadiance = emissive;',
        'vec3 totalEmissiveRadiance = trackEnergyColor() * emissive * trackVisibility();'
      )
    }

    material.userData.trackFadeUniforms = {
      travelDistance: shader.uniforms.trackTravelDistance,
      fadeNear: shader.uniforms.trackFadeNear,
      fadeFar: shader.uniforms.trackFadeFar,
    } satisfies TrackFadeUniforms
    material.userData.trackGradientUniforms = {
      baseHue: shader.uniforms.trackBaseHue,
      saturation: shader.uniforms.trackSaturation,
      lightness: shader.uniforms.trackLightness,
      laneShift: shader.uniforms.trackLaneShift,
    } satisfies TrackGradientUniforms
  }

  material.customProgramCacheKey = () => `track-gradient-${laneIndex}-${material.type}`
  material.needsUpdate = true
}

function createTrackMesh(
  laneOffset: number,
  laneIndex: number,
  zStart: number,
  zEnd: number,
  coreMaterials: THREE.MeshStandardMaterial[],
  glowMaterials: THREE.MeshBasicMaterial[]
) {
  const curve = buildLaneCurve(laneOffset, zStart, zEnd)
  const coreGeometry = new THREE.TubeGeometry(curve, 460, 0.07, 10, false)
  const glowGeometry = new THREE.TubeGeometry(curve, 460, 0.10, 10, false)
  const baseColor = trackColorAtZ((zStart + zEnd) * 0.5, laneIndex)

  const coreMaterial = new THREE.MeshStandardMaterial({
    color: baseColor,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.05,
    roughness: 0.2,
    metalness: 0.1,
    transparent: true,
    opacity: 1,
  })
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: 0.055,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  applyTrackGradient(coreMaterial, laneIndex)
  applyTrackGradient(glowMaterial, laneIndex)

  coreMaterials.push(coreMaterial)
  glowMaterials.push(glowMaterial)

  const group = new THREE.Group()
  group.add(new THREE.Mesh(coreGeometry, coreMaterial))
  group.add(new THREE.Mesh(glowGeometry, glowMaterial))
  return group
}

export function createTrackSegment(index: number, coreMaterials: THREE.MeshStandardMaterial[], glowMaterials: THREE.MeshBasicMaterial[]) {
  const group = new THREE.Group()
  const zStart = index * segmentLength
  const zEnd = zStart + segmentLength

  laneOffsets.forEach((laneOffset, laneIndex) => {
    group.add(createTrackMesh(laneOffset, laneIndex, zStart, zEnd, coreMaterials, glowMaterials))
  })

  return group
}
