import * as THREE from 'three'
import { distanceFadeFar, distanceFadeNear, pathFrame } from './path'

function hash1(value: number) {
  const x = Math.sin(value) * 43758.5453123
  return x - Math.floor(x)
}

function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const xf = x - xi
  const yf = y - yi
  const zf = z - zi

  const smooth = (t: number) => t * t * (3 - 2 * t)
  const u = smooth(xf)
  const v = smooth(yf)
  const w = smooth(zf)

  const hash = (ax: number, ay: number, az: number) => hash1(ax * 127.1 + ay * 311.7 + az * 74.7)
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t

  const n000 = hash(xi, yi, zi)
  const n100 = hash(xi + 1, yi, zi)
  const n010 = hash(xi, yi + 1, zi)
  const n110 = hash(xi + 1, yi + 1, zi)
  const n001 = hash(xi, yi, zi + 1)
  const n101 = hash(xi + 1, yi, zi + 1)
  const n011 = hash(xi, yi + 1, zi + 1)
  const n111 = hash(xi + 1, yi + 1, zi + 1)

  const nx00 = lerp(n000, n100, u)
  const nx10 = lerp(n010, n110, u)
  const nx01 = lerp(n001, n101, u)
  const nx11 = lerp(n011, n111, u)
  const nxy0 = lerp(nx00, nx10, v)
  const nxy1 = lerp(nx01, nx11, v)
  return lerp(nxy0, nxy1, w)
}

const caveSurfaceTuning = {
  baseColor: new THREE.Color(0x040614),
  shadowColor: new THREE.Color(0x12183f),
  highlightColor: new THREE.Color(0xffffff),
  flowSpeed: 0.26,
  alongTunnelScale: 0.015,
  swirlAmount: 0.48,
  aroundTunnelScale: 0.5,
  rippleFrequency: 13.5,
  rippleDrift: 2.8,
  rippleSharpness: 6.0,
  rippleWidth: 0.01,
  neonStrength: 0.92,
  fresnelStrength: 0.32,
  alphaBase: 0.0,
  alphaRipple: 0.28,
  alphaFresnel: 0.11,
}

const caveVertexShader = `
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`

const caveFragmentShader = `
  uniform float time;
  uniform vec3 baseColor;
  uniform vec3 shadowColor;
  uniform vec3 highlightColor;
  uniform float flowSpeed;
  uniform float alongTunnelScale;
  uniform float swirlAmount;
  uniform float aroundTunnelScale;
  uniform float rippleFrequency;
  uniform float rippleDrift;
  uniform float rippleSharpness;
  uniform float rippleWidth;
  uniform float neonStrength;
  uniform float fresnelStrength;
  uniform float alphaBase;
  uniform float alphaRipple;
  uniform float alphaFresnel;

  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);

    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));

    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  vec3 hueToRgb(float hue) {
    vec3 rgb = abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0;
    return clamp(rgb, 0.0, 1.0);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;

    for (int octave = 0; octave < 4; octave++) {
      value += noise2(p) * amplitude;
      p = p * 2.03 + vec2(17.1, 9.2);
      amplitude *= 0.5;
    }

    return value;
  }

  void main() {
    float angle = vUv.x * 6.28318530718;
    vec2 ringDir = vec2(cos(angle), sin(angle));
    float tunnelPosition = vWorldPosition.z * alongTunnelScale - time * flowSpeed;
    vec2 flowUv = vec2(
      ringDir.x * aroundTunnelScale + tunnelPosition * 0.34,
      ringDir.y * aroundTunnelScale + tunnelPosition
    );
    float primaryFlow = fbm(flowUv + vec2(time * flowSpeed * 0.18, time * flowSpeed * 0.9));
    float secondaryFlow = fbm(flowUv * 1.9 - vec2(time * flowSpeed * 0.55, time * flowSpeed * 1.25));
    vec2 liquidUv = vec2(
      dot(ringDir, vec2(0.72, 0.52)) + (primaryFlow - 0.5) * swirlAmount + sin(tunnelPosition * 1.4) * 0.12,
      tunnelPosition + (secondaryFlow - 0.5) * swirlAmount * 1.6
    );

    vec2 twistUvA = vec2(
      liquidUv.x + (secondaryFlow - 0.5) * swirlAmount * 2.1 + sin(liquidUv.y * 1.7 + time * flowSpeed * 2.3) * 0.22,
      liquidUv.y + (primaryFlow - 0.5) * swirlAmount * 2.2
    );
    vec2 twistUvB = vec2(
      liquidUv.x - (primaryFlow - 0.5) * swirlAmount * 2.1 + sin(liquidUv.y * 1.5 - time * flowSpeed * 2.1) * 0.2,
      liquidUv.y - (secondaryFlow - 0.5) * swirlAmount * 2.2
    );
    float alongLineDensity = max(alongTunnelScale / 0.02, 0.08);
    float aroundLineDensity = max(aroundTunnelScale / 1.0, 0.08);
    float twistA = sin(
      (twistUvA.y * alongLineDensity + twistUvA.x * rippleDrift * aroundLineDensity) * rippleFrequency +
      fbm(twistUvA * 2.2 + vec2(time * 0.5, -time * 0.3)) * 4.2 +
      time * flowSpeed * 2.8
    );
    float twistB = sin(
      (twistUvB.y * alongLineDensity - twistUvB.x * (rippleDrift * 1.25) * aroundLineDensity) * (rippleFrequency * 0.78) +
      fbm(twistUvB * 2.05 + vec2(-time * 0.46, time * 0.32)) * 4.4 -
      time * flowSpeed * 2.8
    );
    float rippleLineA = 1.0 - smoothstep(rippleWidth, 1.0, abs(twistA));
    float rippleLineB = 1.0 - smoothstep(rippleWidth * 1.25, 1.0, abs(twistB));
    float rippleCoreA = pow(clamp(rippleLineA, 0.0, 1.0), rippleSharpness);
    float rippleCoreB = pow(clamp(rippleLineB, 0.0, 1.0), rippleSharpness * 0.75);
    float rippleMask = clamp(rippleCoreA + rippleCoreB * 0.7, 0.0, 1.0);
    float rippleHalo = smoothstep(0.02, 0.95, rippleMask);

    float liquidDepth = smoothstep(0.16, 0.92, secondaryFlow);
    vec3 liquidBase = mix(baseColor, shadowColor, liquidDepth);
    float hue = fract(
      liquidUv.y * 0.05 +
      primaryFlow * 0.42 +
      secondaryFlow * 0.18 +
      dot(ringDir, vec2(0.17, -0.21))
    );
    vec3 neonColor = hueToRgb(hue);

    vec3 viewDir = normalize(cameraPosition - vWorldPosition);
    float fresnel = pow(1.0 - max(dot(viewDir, normalize(vWorldNormal)), 0.0), 3.1);
    float viewDistance = length(cameraPosition - vWorldPosition);
    float distanceFadeNear = ${distanceFadeNear.toFixed(1)};
    float distanceFadeFar = ${distanceFadeFar.toFixed(1)};
    float distanceFade = 1.0 - smoothstep(distanceFadeNear, distanceFadeFar, viewDistance);
    vec3 emissive = neonColor * rippleMask * neonStrength;
    vec3 sheen = highlightColor * (fresnel * fresnelStrength + rippleHalo * 0.035 + primaryFlow * 0.018);
    vec3 color = liquidBase + neonColor * rippleHalo * 0.08 + emissive + sheen;
    float alpha = clamp(alphaBase + rippleMask * alphaRipple + fresnel * alphaFresnel, 0.0, 0.9);
    alpha *= distanceFade;

    gl_FragColor = vec4(color, alpha);
  }
`

function caveRadius(z: number, angle: number) {
  const circleX = Math.cos(angle)
  const circleY = Math.sin(angle)
  const baseRadius = 26
  const large = (noise3(z * 0.018, circleX * 1.4, circleY * 1.4) - 0.5) * 13
  const medium = (noise3(z * 0.042 + 17, circleX * 2.8, circleY * 2.8) - 0.5) * 5.5
  const fine = (noise3(z * 0.09 + 41, circleX * 5.2, circleY * 5.2) - 0.5) * 1.8
  const ridge = Math.pow(Math.abs(Math.sin(angle * 3 + z * 0.045)), 3) * 3.8
  return baseRadius + large + medium + fine + ridge
}

export function createCaveMesh(zStart: number, zEnd: number) {
  const radialSegments = 40
  const lengthSegments = 120
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let ringIndex = 0; ringIndex <= lengthSegments; ringIndex += 1) {
    const t = ringIndex / lengthSegments
    const z = THREE.MathUtils.lerp(zStart, zEnd, t)
    const frame = pathFrame(z)

    for (let radialIndex = 0; radialIndex <= radialSegments; radialIndex += 1) {
      const angle = (radialIndex / radialSegments) * Math.PI * 2
      const radius = caveRadius(z, angle)
      const radialDirection = frame.right
        .clone()
        .multiplyScalar(Math.cos(angle))
        .add(frame.up.clone().multiplyScalar(Math.sin(angle)))
        .normalize()

      const point = frame.position.clone().add(radialDirection.clone().multiplyScalar(radius))
      positions.push(point.x, point.y, point.z)
      uvs.push(radialIndex / radialSegments, z * 0.03)
      normals.push(-radialDirection.x, -radialDirection.y, -radialDirection.z)
    }
  }

  const ringStride = radialSegments + 1
  for (let ringIndex = 0; ringIndex < lengthSegments; ringIndex += 1) {
    for (let radialIndex = 0; radialIndex < radialSegments; radialIndex += 1) {
      const a = ringIndex * ringStride + radialIndex
      const b = a + ringStride
      const c = b + 1
      const d = a + 1
      indices.push(a, b, d)
      indices.push(b, c, d)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)

  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      baseColor: { value: caveSurfaceTuning.baseColor.clone() },
      shadowColor: { value: caveSurfaceTuning.shadowColor.clone() },
      highlightColor: { value: caveSurfaceTuning.highlightColor.clone() },
      flowSpeed: { value: caveSurfaceTuning.flowSpeed },
      alongTunnelScale: { value: caveSurfaceTuning.alongTunnelScale },
      swirlAmount: { value: caveSurfaceTuning.swirlAmount },
      aroundTunnelScale: { value: caveSurfaceTuning.aroundTunnelScale },
      rippleFrequency: { value: caveSurfaceTuning.rippleFrequency },
      rippleDrift: { value: caveSurfaceTuning.rippleDrift },
      rippleSharpness: { value: caveSurfaceTuning.rippleSharpness },
      rippleWidth: { value: caveSurfaceTuning.rippleWidth },
      neonStrength: { value: caveSurfaceTuning.neonStrength },
      fresnelStrength: { value: caveSurfaceTuning.fresnelStrength },
      alphaBase: { value: caveSurfaceTuning.alphaBase },
      alphaRipple: { value: caveSurfaceTuning.alphaRipple },
      alphaFresnel: { value: caveSurfaceTuning.alphaFresnel },
    },
    vertexShader: caveVertexShader,
    fragmentShader: caveFragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  })

  const mesh = new THREE.Mesh(geometry, material)
  return { mesh, material }
}
