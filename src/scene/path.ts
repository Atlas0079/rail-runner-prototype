import * as THREE from 'three'

export const laneOffsets = [-10, 0, 10]
export const laneColors = [0xff55dd, 0x44ccff, 0xffb347]
// 可调参数：每个分段的长度（越大越省段数，但每段更新开销更高）
export const segmentLength = 200
export const segmentSampleCount = 200
// 可调参数：镜头后方保留段数
export const segmentsBehind = 1
// 可调参数：镜头前方预创建段数（调小可减少预创建通道长度）
export const segmentsAhead = 2
// 可调参数：飞行速度
export const speed = 80
// 可调参数：洞壁/轨道共享的远处隐藏区间（单位：世界距离）
export const distanceFadeNear = 150
export const distanceFadeFar = 200

export function pathCenter(z: number) {
  // 可调参数：路径频率（越小越平缓、越不晕）
  const sweep = z * 0.0045
  const twist = z * 0.0108
  const ripple = z * 0.031
  const envelope = 0.72 + Math.sin(z * 0.0028) * 0.28
  const crossEnvelope = 0.78 + Math.cos(z * 0.0032) * 0.22

  const x =
    Math.sin(sweep) * 34 +
    Math.sin(twist + Math.sin(sweep * 0.7) * 1.3) * 18 * envelope +
    Math.sin(ripple + Math.cos(twist * 1.9) * 0.8) * 6

  const y =
    Math.cos(sweep * 1.2 + 1.1) * 11 +
    Math.sin(twist * 1.45 + Math.cos(sweep * 1.2) * 1.05) * 8.5 * crossEnvelope +
    Math.cos(ripple * 1.15 + Math.sin(twist * 0.72) * 0.9) * 3.2

  return new THREE.Vector3(
    x,
    y,
    z
  )
}

export function pathFrame(z: number) {
  const current = pathCenter(z)
  const next = pathCenter(z + 1)
  const forward = next.clone().sub(current).normalize()
  const worldUp = new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(worldUp, forward).normalize()
  const up = new THREE.Vector3().crossVectors(forward, right).normalize()
  return { position: current, right, up, forward }
}

export function lanePosition(z: number, laneOffset: number) {
  const frame = pathFrame(z)
  return frame.position.clone().add(frame.right.multiplyScalar(laneOffset))
}

export function buildLaneCurve(laneOffset: number, zStart: number, zEnd: number) {
  const points = Array.from({ length: segmentSampleCount + 1 }, (_, index) => {
    const t = index / segmentSampleCount
    const z = THREE.MathUtils.lerp(zStart, zEnd, t)
    return lanePosition(z, laneOffset)
  })

  return new THREE.CatmullRomCurve3(points)
}
