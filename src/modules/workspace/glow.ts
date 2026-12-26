// The Graph Engine's materials (NoteGraph.tsx), in the texture of Arcanus's orb (sphere/orb.ts): lines are traces of light
// that twinkle, with pulses running along them and now and then a spike; a node is shaded like the orb's core, hot where it
// faces you and deeper at its rim, with no glow round it. The lines add their light to what is behind them.
import * as THREE from "three";

/** Shared by the materials of one picture: one write drives them all. `uFlow` 0 stills the pulses (reduced motion). */
export type Light = { uTime: { value: number }; uFlow: { value: number } };
export const light = (): Light => ({ uTime: { value: 0 }, uFlow: { value: 1 } });

const HOT = new THREE.Color("#fff1c9");

/** Light laid on what is there: the colour comes out already scaled by its alpha, as the clear canvas behind wants it. */
const ADDED = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;
const PREMULTIPLY = /* glsl */ `
  #include <colorspace_fragment>
  gl_FragColor.rgb = min(gl_FragColor.rgb, 1.0);
  gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
`;

// The geometry needs `lineDistance` (computeLineDistances): the dashes, the pulses and the twinkle are all laid along it.
const TRACE_VERTEX = /* glsl */ `
  attribute float lineDistance;
  varying float vAt;
  varying vec3 vTint;
  void main() {
    vAt = lineDistance;
    #ifdef USE_COLOR
    vTint = color;
    #else
    vTint = vec3(1.0);
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TRACE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHot;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uFlow;
  uniform vec2 uDash; // drawn, then left out; no dashes when the second is 0
  varying float vAt;
  varying vec3 vTint;
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  void main() {
    if (uDash.y > 0.0 && mod(vAt, uDash.x + uDash.y) > uDash.x) discard;
    float run = vAt / 0.9 - uTime * 0.28; // a pulse every 0.9 of length, running from the first end to the second
    float pulse = smoothstep(0.1, 0.0, abs(fract(run) - 0.5)) * uFlow;
    float fires = step(0.84, hash(floor(run))) * uFlow; // some pulses are a neuron's spike
    float twinkle = 0.85 + 0.15 * sin(uTime * 2.0 + vAt * 7.0);
    float glow = uOpacity * 0.65 * (twinkle + pulse * (1.4 + fires * 2.6));
    vec3 c = mix(uColor * vTint, uHot, clamp(pulse * (0.35 + 0.65 * fires), 0.0, 1.0));
    gl_FragColor = vec4(c * glow, 1.0);
    ${PREMULTIPLY}
  }
`;

/** A line of light. Its brightness is `uniforms.uOpacity`. With `vertexColors`, the geometry's `color` tints it. */
export function trace(lit: Light, color: THREE.Color, opacity: number, { dash, vertexColors = false }: { dash?: [number, number]; vertexColors?: boolean } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...lit, uColor: { value: color }, uHot: { value: HOT }, uOpacity: { value: opacity }, uDash: { value: new THREE.Vector2(...(dash ?? [1, 0])) } },
    vertexShader: TRACE_VERTEX,
    fragmentShader: TRACE_FRAGMENT,
    vertexColors,
    ...ADDED,
  });
}

// For instanced meshes: each instance has its own place, size and colour.
const NODE_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vTint;
  void main() {
    #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
    #else
    vTint = vec3(1.0);
    #endif
    vNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const NODE_FRAGMENT = /* glsl */ `
  uniform vec3 uHot;
  uniform float uOpacity;
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vTint;
  void main() {
    float f = pow(clamp(normalize(vNormal).z, 0.0, 1.0), 1.4);
    float beat = 1.0 + 0.04 * sin(uTime * 5.76); // the orb's resting pulse, 55 a minute
    gl_FragColor = vec4(mix(vTint, uHot, f * f * 0.55) * (0.3 + 0.85 * f) * beat, uOpacity);
    #include <colorspace_fragment>
  }
`;

/** A node: a small core of light. `uniforms.uOpacity` counts only when it is `transparent`. */
export function node(lit: Light, transparent = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...lit, uHot: { value: HOT }, uOpacity: { value: 1 } },
    vertexShader: NODE_VERTEX,
    fragmentShader: NODE_FRAGMENT,
    transparent,
  });
}
