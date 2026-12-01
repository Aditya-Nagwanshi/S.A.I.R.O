/**
 * Procedural GLSL for the S.A.I.R.O. holographic core.
 * No textures, no imported assets — every surface is generated analytically.
 *
 * Depth is the organising principle here: every material that can read as a
 * flat silhouette carries an explicit front/back term (view-space depth or
 * facing ratio) so the composition resolves as a volume instead of a disc.
 */

const NOISE = /* glsl */ `
float sairoHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float sairoNoise(vec3 x) {
  vec3 p = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(sairoHash(p + vec3(0.0, 0.0, 0.0)), sairoHash(p + vec3(1.0, 0.0, 0.0)), f.x),
      mix(sairoHash(p + vec3(0.0, 1.0, 0.0)), sairoHash(p + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(sairoHash(p + vec3(0.0, 0.0, 1.0)), sairoHash(p + vec3(1.0, 0.0, 1.0)), f.x),
      mix(sairoHash(p + vec3(0.0, 1.0, 1.0)), sairoHash(p + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}
`;

/** Shared vertex-stage depth term: 1 on the near side, 0 on the far side. */
const CAMERA_DEPTH = /* glsl */ `
uniform float uCamDist;

float sairoFront(float viewZ) {
  return clamp((uCamDist + viewZ) / 2.4 * 0.5 + 0.5, 0.0, 1.0);
}
`;

export const PARTICLE_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uLevel;
uniform float uBass;
uniform float uIntensity;
uniform float uSize;
uniform float uPixelRatio;
uniform vec3 uColorA;
uniform vec3 uColorB;

attribute float aPhase;
attribute float aScale;
attribute float aBand;

varying vec3 vColor;
varying float vAlpha;
varying float vFront;

void main() {
  vec3 base = position;
  float radius = length(base);

  // Differential orbital shear: inner particles complete their orbit sooner
  // than outer ones, so the cloud turns as a volume instead of a rigid plate.
  float angle = uTime * (0.06 + 0.16 / max(0.85, radius)) + aPhase * 0.55;
  float ca = cos(angle);
  float sa = sin(angle);
  vec3 p = vec3(base.x * ca - base.z * sa, base.y, base.x * sa + base.z * ca);

  p.y += sin(uTime * 0.55 + aPhase * 6.2831853) * 0.028 * radius;

  float breathe = 1.0
    + sin(uTime * 0.8 + aPhase * 9.0) * 0.011
    + (uLevel * 0.16 + uBass * 0.08) * (0.3 + aPhase * 0.7);
  p *= breathe;

  float wave = sin(radius * 2.6 - uTime * 1.7 + aPhase * 3.0);
  p += normalize(p + vec3(0.0001)) * wave * 0.018;

  vec4 mvPosition = viewMatrix * modelMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  float distanceToCamera = max(0.001, -mvPosition.z);
  float fog = smoothstep(11.8, 5.9, distanceToCamera);
  vFront = fog;

  float twinkle = 0.55 + 0.45 * sin(uTime * (1.1 + aPhase * 2.2) + aPhase * 20.0);
  float size = uSize * aScale * (0.6 + twinkle * 0.9) * (1.0 + uLevel * 0.6)
    * uPixelRatio * (300.0 / distanceToCamera);
  gl_PointSize = clamp(size, 0.7 * uPixelRatio, 11.0 * uPixelRatio);

  float bandMix = clamp(aBand + sin(uTime * 0.4 + aPhase * 4.0) * 0.16, 0.0, 1.0);
  vColor = mix(uColorB, uColorA, bandMix);
  vColor += uColorB * twinkle * 0.12;
  vAlpha = (0.26 + 0.74 * twinkle)
    * (0.42 + 0.58 * min(1.0, uIntensity + uLevel * 0.5))
    * (0.18 + 0.82 * fog);
}
`;

export const PARTICLE_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vFront;

void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float glow = pow(1.0 - d, 1.7);
  float core = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vColor * (0.7 + 0.6 * core), vAlpha * glow * 0.94);
}
`;

/** Solid plasma orb. Opaque so it writes depth and occludes the far side. */
export const NUCLEUS_VERTEX = /* glsl */ `
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;
varying vec3 vLocalPosition;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vWorldPosition = world.xyz;
  vLocalPosition = position;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const NUCLEUS_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform float uTime;
uniform float uLevel;

varying vec3 vWorldNormal;
varying vec3 vWorldPosition;
varying vec3 vLocalPosition;

${NOISE}

void main() {
  vec3 normal = normalize(vWorldNormal);
  vec3 view = normalize(cameraPosition - vWorldPosition);
  vec3 light = normalize(vec3(0.45, 0.8, 0.55));

  float lambert = clamp(dot(normal, light), 0.0, 1.0);
  float fill = clamp(dot(normal, normalize(vec3(-0.55, -0.45, 0.65))), 0.0, 1.0);
  float rim = pow(1.0 - clamp(dot(normal, view), 0.0, 1.0), 2.3);
  float spec = pow(max(dot(reflect(-light, normal), view), 0.0), 26.0);

  float swirlA = sairoNoise(vLocalPosition * 2.6 + vec3(uTime * 0.32, -uTime * 0.46, uTime * 0.2));
  float swirlB = sairoNoise(vLocalPosition * 6.8 + vec3(-uTime * 0.55, uTime * 0.3, 0.0));
  float veins = smoothstep(0.42, 0.9, swirlA * 0.64 + swirlB * 0.36);
  float grain = sairoNoise(vLocalPosition * 12.0 - vec3(uTime * 0.8, 0.0, uTime * 0.4));
  float filament = smoothstep(0.94, 1.0, swirlB);

  float hotspot = pow(lambert, 5.0);

  vec3 deep = uColorB * 0.16;
  vec3 mid = mix(uColorB, uColorA, 0.7) * 0.56;
  vec3 hot = mix(uColorA, uColorC, 0.72);

  vec3 color = mix(deep, mid, pow(lambert, 1.2));
  color += mix(deep, mid, 0.65) * fill * 0.5;
  color += hot * (hotspot * 0.85 + spec * 0.85 + veins * 0.5);
  color += mix(uColorA, uColorC, 0.5) * rim * 0.62;
  color += uColorA * grain * 0.06;
  color += hot * filament * lambert * 0.35;
  color *= 0.78 + uLevel * 0.6;

  gl_FragColor = vec4(color, 1.0);
}
`;

/** Thin holographic filament shell: silhouette + meridians, glassy body. */
export const SHELL_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uLevel;

varying vec3 vWorldNormal;
varying vec3 vViewDirection;
varying vec3 vLocalPosition;

${NOISE}

void main() {
  vec3 direction = normalize(position + vec3(0.0001));
  float broad = sairoNoise(direction * 2.05 + vec3(uTime * 0.18, uTime * 0.12, -uTime * 0.1));
  float ridge = sairoNoise(direction * 5.4 + vec3(0.0, uTime * 0.3, uTime * 0.06));
  float displacement = broad * (0.04 + uLevel * 0.1) + ridge * 0.014;

  vec3 displaced = position + normal * displacement;
  vec4 world = modelMatrix * vec4(displaced, 1.0);

  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vViewDirection = normalize(cameraPosition - world.xyz);
  vLocalPosition = position;

  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const SHELL_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform float uTime;
uniform float uLevel;
uniform float uOpacity;

varying vec3 vWorldNormal;
varying vec3 vViewDirection;
varying vec3 vLocalPosition;

void main() {
  float facing = clamp(dot(normalize(vWorldNormal), normalize(vViewDirection)), 0.0, 1.0);
  float rim = pow(1.0 - abs(facing), 3.2);
  float back = gl_FrontFacing ? 1.0 : 0.16;

  float latitude = smoothstep(0.972, 1.0, abs(sin(vLocalPosition.y * 7.0 + uTime * 0.3)));
  float longitude = smoothstep(
    0.976,
    1.0,
    abs(sin(atan(vLocalPosition.z, vLocalPosition.x) * 9.0 - uTime * 0.18 + vLocalPosition.y * 1.6))
  );
  float shimmer = 0.5 + 0.5 * sin(vLocalPosition.y * 30.0 - uTime * 2.2);

  vec3 color = mix(uColorB, uColorA, rim * 0.95);
  color += uColorC * rim * 0.32;
  color += uColorA * longitude * 0.5;
  color += uColorC * shimmer * 0.03;

  float alpha = (rim * 0.46 + latitude * 0.045 + longitude * 0.14 + shimmer * 0.018)
    * uOpacity * back * (0.65 + uLevel * 0.55);

  gl_FragColor = vec4(color, alpha);
}
`;

/** HUD line rings and arcs with view-space depth shading. */
export const LINE_VERTEX = /* glsl */ `
varying float vFront;

${CAMERA_DEPTH}

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vFront = sairoFront(mvPosition.z);
}
`;

export const LINE_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorC;
uniform float uLevel;
uniform float uIntensity;
uniform float uRingOpacity;
uniform float uTime;

varying float vFront;

void main() {
  float flicker = 0.88 + 0.12 * sin(uTime * 2.2 + vFront * 4.0);
  vec3 color = mix(uColorA, uColorC, 0.16 + vFront * 0.42);
  color *= 0.55 + uIntensity * 0.9 + uLevel * 0.45;
  color *= mix(0.42, 1.3, vFront);

  float alpha = uRingOpacity * (0.28 + 0.72 * vFront) * flicker;
  gl_FragColor = vec4(color, alpha);
}
`;

/** Solid gyroscopic ring: real tube geometry plus a travelling energy head. */
export const RING_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vFront;

${CAMERA_DEPTH}

void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vFront = sairoFront(mvPosition.z);
}
`;

export const RING_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorC;
uniform float uTime;
uniform float uLevel;
uniform float uIntensity;
uniform float uOpacity;
uniform float uSegments;
uniform float uHead;

varying vec2 vUv;
varying float vFront;

void main() {
  float phase = fract(vUv.x - uHead);
  float head = exp(-pow(phase * 7.0, 2.0)) + exp(-pow((phase - 1.0) * 7.0, 2.0));
  float dash = smoothstep(0.42, 0.92, abs(sin(vUv.x * 3.14159265 * uSegments + uTime * 0.35)));
  float tube = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);

  vec3 color = mix(uColorA, uColorC, 0.15 + head * 0.75);
  color *= 0.75 + uIntensity * 0.7 + uLevel * 0.55;

  float alpha = (0.2 + dash * 0.34 + head * 1.2) * tube * uOpacity * mix(0.16, 1.0, vFront);
  gl_FragColor = vec4(color, alpha);
}
`;

/** Expanding spherical energy pulse (volumetric, not a flat shockwave ring). */
export const WAVE_VERTEX = /* glsl */ `
varying vec3 vWorldNormal;
varying vec3 vViewDirection;
varying vec3 vLocalPosition;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vViewDirection = normalize(cameraPosition - world.xyz);
  vLocalPosition = position;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const WAVE_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorC;
uniform float uTime;
uniform float uLevel;
uniform float uOpacity;

varying vec3 vWorldNormal;
varying vec3 vViewDirection;
varying vec3 vLocalPosition;

void main() {
  float facing = clamp(dot(normalize(vWorldNormal), normalize(vViewDirection)), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.6);
  float band = smoothstep(0.94, 1.0, abs(sin(vLocalPosition.y * 9.0 + uTime * 1.4)));
  float back = gl_FrontFacing ? 1.0 : 0.3;

  vec3 color = mix(uColorA, uColorC, 0.28 + rim * 0.4);
  float alpha = (rim * 0.8 + band * 0.06) * uOpacity * back * (0.5 + uLevel * 0.6);
  gl_FragColor = vec4(color, alpha);
}
`;

/** Camera-facing halo; stands in for a bloom pass without a composer cost. */
export const GLOW_VERTEX = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const GLOW_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorC;
uniform float uTime;
uniform float uOpacity;

varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float halo = pow(max(0.0, 1.0 - r), 4.2);
  float core = pow(max(0.0, 1.0 - r * 2.6), 5.0);
  float flicker = 0.92 + 0.08 * sin(uTime * 1.7);

  vec3 color = mix(uColorA, uColorC, core);
  float alpha = (halo * 0.12 + core * 0.4) * uOpacity * flicker;
  gl_FragColor = vec4(color, alpha);
}
`;

export const FLOOR_VERTEX = /* glsl */ `
varying vec2 vLocal;

void main() {
  vLocal = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const FLOOR_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uTime;
uniform float uLevel;
uniform float uIntensity;

varying vec2 vLocal;

float gridLine(vec2 coord) {
  vec2 derivative = fwidth(coord);
  vec2 grid = abs(fract(coord - 0.5) - 0.5) / max(derivative, vec2(0.0001));
  return 1.0 - min(min(grid.x, grid.y), 1.0);
}

void main() {
  vec2 coord = vLocal * 0.55;
  float fine = gridLine(coord);
  float coarse = gridLine(coord * 0.2) * 0.65;
  float distanceFromCenter = length(vLocal);
  float fade = smoothstep(21.0, 1.5, distanceFromCenter);
  float ripple = 0.5 + 0.5 * sin(distanceFromCenter * 0.85 - uTime * 1.1);
  float alpha = (fine * 0.12 + coarse * 0.16) * fade * (0.8 + ripple * 0.4) * (0.5 + uIntensity);
  vec3 color = mix(uColorB, uColorA, ripple * 0.6);
  gl_FragColor = vec4(color * (0.7 + uLevel * 0.35), alpha);
}
`;

export const SHAFT_VERTEX = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const SHAFT_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorC;
uniform float uTime;
uniform float uLevel;

varying vec2 vUv;

void main() {
  float horizontal = smoothstep(0.5, 0.0, abs(vUv.x - 0.5));
  float vertical = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
  float bands = 0.7 + 0.3 * sin(vUv.y * 34.0 + uTime * 1.2);
  vec3 color = mix(uColorA, uColorC, 0.25);
  float alpha = horizontal * vertical * bands * (0.05 + uLevel * 0.06);
  gl_FragColor = vec4(color, alpha);
}
`;
