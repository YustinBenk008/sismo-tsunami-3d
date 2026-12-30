/**
 * Shaders GLSL hiperrealistas de nueva generación:
 * 1. Océano y Tsunami de 128 muestras con cresta rompiente, scattering subsuperficial turquesa,
 *    espuma orgánica multicapa, agua lodosa en inundación urbana y niebla atmosférica integrada.
 * 2. Océano infinito hasta el horizonte (elimina bordes cuadrados del mapa).
 * 3. Cielo atmosférico Rayleigh/Mie con disco solar, halo cálido y capa de nubes procedurales animadas.
 */

import * as THREE from 'three';
import { HEIGHT_SCALE, WORLD_SIZE } from './terrainMath.js';

export const PROFILE_SAMPLES = 128;

export function createOceanMaterial(city) {
  const profileArray = new Float32Array(PROFILE_SAMPLES);

  const uniforms = {
    uTime: { value: 0 },
    uProfile: { value: profileArray },
    uWorldHalf: { value: WORLD_SIZE * 0.5 },
    uHeightScale: { value: HEIGHT_SCALE },
    uSunDir: { value: new THREE.Vector3(-0.65, 0.55, 0.45).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1d6) },
    uSkyHorizon: { value: new THREE.Color(0x8bb6d4) },
    uSkyZenith: { value: new THREE.Color(0x1e4c7a) },
    uFogColor: { value: new THREE.Color(0x8bb4cf) },
    uFogDensity: { value: 0.0012 },
    uDeepColor: { value: new THREE.Color(city.palette.oceanDeep) },
    uShallowColor: { value: new THREE.Color(city.palette.oceanShallow) },
    uMuddyColor: { value: new THREE.Color(0x473d30) },
    uFoamColor: { value: new THREE.Color(0xf6faff) },
    uWaveEnergy: { value: 0.2 },
    uCutawayAlpha: { value: 0.95 },
    uNightFactor: { value: 0.0 },
  };

  const vertexShader = /* glsl */ `
    #define PROFILE_SAMPLES 128

    uniform float uTime;
    uniform float uProfile[PROFILE_SAMPLES];
    uniform float uWorldHalf;
    uniform float uHeightScale;
    uniform float uWaveEnergy;

    attribute float aTerrainH;
    attribute float aCoastOffset;

    varying vec3 vWorldPos;
    varying float vWaterDepth;
    varying float vWaveSlope;
    varying float vCrestFactor;
    varying float vInlandFactor;
    varying float vCamDist;

    float sampleProfile(float worldX) {
      float u = clamp((worldX + uWorldHalf) / (2.0 * uWorldHalf), 0.0, 1.0);
      float fIdx = u * float(PROFILE_SAMPLES - 1);
      int idx0 = int(floor(fIdx));
      int idx1 = min(idx0 + 1, PROFILE_SAMPLES - 1);
      float frac = fIdx - float(idx0);
      return mix(uProfile[idx0], uProfile[idx1], frac);
    }

    void main() {
      vec3 pos = position;
      float effectiveX = pos.x - aCoastOffset;

      // Sutil enfoque de bahía en el centro (z ≈ 0)
      float bayFocus = 1.0 + 0.12 * exp(-pow(pos.z / 210.0, 2.0));
      float etaM = sampleProfile(effectiveX) * bayFocus;
      float etaPrevM = sampleProfile(effectiveX - 5.2) * bayFocus;
      float etaNextM = sampleProfile(effectiveX + 5.2) * bayFocus;
      float slopeX = (etaPrevM - etaNextM) / 10.4;

      // Oleaje oceánico de Gerstner multi-frecuencia
      float t = uTime;
      float w1 = sin(pos.x * 0.095 - t * 1.9 + pos.z * 0.032);
      float w2 = sin(pos.x * 0.22 - t * 2.8 - pos.z * 0.075);
      float w3 = cos(pos.z * 0.16 + pos.x * 0.14 - t * 2.2);
      float swell = w1 * 0.28 + w2 * 0.13 + w3 * 0.10;

      // Turbulencia y encrespamiento en el frente de ola del tsunami
      float boreTurbulence =
        abs(slopeX) * 0.65 * (sin(pos.z * 0.22 + t * 4.8) * 0.55 + cos(pos.x * 0.34 - t * 6.0) * 0.45);

      float waterMeters = etaM + swell * (0.65 + uWaveEnergy * 0.72) + boreTurbulence;
      float waterY = waterMeters * uHeightScale;

      // Desplazamiento horizontal hacia adelante de la cresta rompiente (efecto "curl" del tsunami)
      float curlPush = clamp(slopeX * 1.15, -1.6, 4.2) * uHeightScale;
      pos.x += curlPush + w1 * 0.18;
      pos.y = waterY;

      vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
      vWorldPos = worldPosition.xyz;
      vWaterDepth = (waterY - aTerrainH) / uHeightScale;
      vWaveSlope = slopeX;
      vCrestFactor = clamp((etaM - 1.2) / 14.0, 0.0, 1.6);
      vInlandFactor = smoothstep(-3.0, 42.0, effectiveX);
      vCamDist = length(cameraPosition - worldPosition.xyz);

      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSkyZenith;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform vec3 uDeepColor;
    uniform vec3 uShallowColor;
    uniform vec3 uMuddyColor;
    uniform vec3 uFoamColor;
    uniform float uWaveEnergy;
    uniform float uCutawayAlpha;
    uniform float uNightFactor;

    varying vec3 vWorldPos;
    varying float vWaterDepth;
    varying float vWaveSlope;
    varying float vCrestFactor;
    varying float vInlandFactor;
    varying float vCamDist;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = rot * p * 2.08 + vec2(11.7, 5.3);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      if (vWaterDepth < -0.14) discard;

      vec2 uv = vWorldPos.xz;
      float t = uTime;

      // Capas detalladas de micro-oleaje para normales cristalinas y reflejos nítidos
      float n1 = fbm(uv * 0.11 + vec2(-t * 0.48, t * 0.14));
      float n2 = fbm(uv * 0.31 + vec2(-t * 1.05, -t * 0.28));
      float n3 = noise(uv * 0.92 + vec2(-t * 1.9, t * 0.62));
      float n4 = noise(uv * 2.1 + vec2(-t * 2.8, -t * 1.1));

      float detailFade = 1.0 - smoothstep(180.0, 620.0, vCamDist);
      float nx = (n1 - 0.5) * 0.46 + (n2 - 0.5) * 0.30 + (n3 - 0.5) * 0.16 * detailFade + clamp(vWaveSlope * 0.52, -0.85, 0.85);
      float nz = (n2 - 0.5) * 0.42 + (n3 - 0.5) * 0.20 * detailFade + (n4 - 0.5) * 0.12 * detailFade;
      vec3 N = normalize(vec3(nx, 1.0, nz));

      vec3 V = normalize(cameraPosition - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      // Fresnel físico de Schlick
      float cosTheta = max(dot(N, V), 0.0);
      float fresnel = 0.04 + 0.94 * pow(1.0 - cosTheta, 4.2);

      vec3 R = reflect(-V, N);
      vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(pow(max(R.y, 0.0), 0.7) * 1.3, 0.0, 1.0));

      // Color batimétrico: azul profundo -> turquesa esmeralda costero -> lodo urbano en inundación
      float shallowMask = 1.0 - smoothstep(0.6, 20.0, max(vWaterDepth, 0.0));
      vec3 waterCol = mix(uDeepColor, uShallowColor, pow(shallowMask, 0.78));

      // Subsurface scattering translúcido turquesa cuando el sol atraviesa la cresta del tsunami
      float backLight = pow(max(dot(V, -L + N * 0.5), 0.0), 3.0);
      float sssMask = (0.28 + vCrestFactor * 0.95) * (1.0 - uNightFactor * 0.78);
      waterCol += vec3(0.05, 0.42, 0.44) * backLight * sssMask;

      // Sedimentos y escombros removidos al invadir la ciudad
      float turbidity = clamp(vInlandFactor * (0.48 + vCrestFactor * 0.52) + shallowMask * uWaveEnergy * 0.34, 0.0, 0.88);
      waterCol = mix(waterCol, uMuddyColor, turbidity);

      float ndotl = max(dot(N, L), 0.0);
      vec3 diffuse = waterCol * (0.36 + 0.64 * ndotl * (1.0 - uNightFactor * 0.52));
      vec3 col = mix(diffuse, skyRefl, fresnel * (1.0 - turbidity * 0.48));

      // Camino especular solar cristalino con destellos finos (glitter)
      float specGlint = pow(max(dot(N, H), 0.0), 260.0) * 2.1;
      float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.28;
      col += uSunColor * (specGlint + specBroad) * (1.0 - uNightFactor * 0.75);

      // Espuma orgánica multicapa: rompiente + pared empinada del tsunami + borde del bore tierra adentro
      float foamNoise = fbm(uv * 0.38 + vec2(-t * 1.25, t * 0.25));
      float fineFoam = noise(uv * 1.35 + vec2(-t * 2.4, -t * 0.6));
      float foamPattern = mix(foamNoise, fineFoam, 0.35);

      float shoreFoam = (1.0 - smoothstep(0.0, 2.2, max(vWaterDepth, 0.0))) * smoothstep(0.24, 0.65, foamPattern + 0.25);
      float boreFaceFoam = smoothstep(0.14, 0.64, abs(vWaveSlope)) * smoothstep(0.20, 0.62, foamPattern + 0.28);
      float crestFoam = smoothstep(0.22, 0.90, vCrestFactor) * smoothstep(0.36, 0.74, foamPattern);
      float inlandFrontFoam = vInlandFactor * (1.0 - smoothstep(0.0, 3.8, max(vWaterDepth, 0.0))) * 0.98;

      float totalFoam = clamp(shoreFoam * 1.05 + boreFaceFoam * 1.28 + crestFoam * 0.85 + inlandFrontFoam, 0.0, 1.0);
      vec3 foamLit = uFoamColor * mix(0.26, 1.0, (0.45 + 0.55 * ndotl) * (1.0 - uNightFactor * 0.64));
      col = mix(col, foamLit, totalFoam);

      // Niebla atmosférica exponencial integrada (fusión perfecta con el horizonte infinito)
      float fogFactor = 1.0 - exp(-pow(vCamDist * uFogDensity, 2.0));
      col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

      float edgeAlpha = smoothstep(-0.12, 0.32, vWaterDepth);
      float depthAlpha = mix(0.78, uCutawayAlpha, smoothstep(0.0, 6.5, max(vWaterDepth, 0.0)));
      float finalAlpha = max(edgeAlpha * depthAlpha, totalFoam * edgeAlpha);

      gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.99));
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
}

/**
 * Plano oceánico infinito exterior que envuelve la malla principal hasta el horizonte,
 * eliminando cualquier borde cuadrado visible del mar.
 */
export function createInfiniteOceanMaterial(city) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWorldHalf: { value: WORLD_SIZE * 0.5 },
      uSunDir: { value: new THREE.Vector3(-0.65, 0.55, 0.45).normalize() },
      uSunColor: { value: new THREE.Color(0xfff1d6) },
      uSkyHorizon: { value: new THREE.Color(0x8bb6d4) },
      uSkyZenith: { value: new THREE.Color(0x1e4c7a) },
      uFogColor: { value: new THREE.Color(0x8bb4cf) },
      uFogDensity: { value: 0.00115 },
      uDeepColor: { value: new THREE.Color(city.palette.oceanDeep) },
      uNightFactor: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWorldHalf;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyZenith;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uDeepColor;
      uniform float uNightFactor;

      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p = rot * p * 2.08 + vec2(11.7, 5.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        // Recortar el área cubierta por la malla principal de alta resolución (y el interior terrestre)
        if (abs(vWorldPos.x) < uWorldHalf - 1.5 && abs(vWorldPos.z) < uWorldHalf - 1.5) discard;
        if (vWorldPos.x > 12.0 && abs(vWorldPos.z) < uWorldHalf) discard;

        float dist = length(cameraPosition - vWorldPos);
        vec2 uv = vWorldPos.xz;
        float t = uTime;

        float n1 = fbm(uv * 0.11 + vec2(-t * 0.48, t * 0.14));
        float n2 = fbm(uv * 0.31 + vec2(-t * 1.05, -t * 0.28));
        float detailFade = 1.0 - smoothstep(260.0, 1100.0, dist);
        vec3 N = normalize(vec3((n1 - 0.5) * 0.44 * detailFade, 1.0, (n2 - 0.5) * 0.38 * detailFade));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float cosTheta = max(dot(N, V), 0.0);
        float fresnel = 0.04 + 0.94 * pow(1.0 - cosTheta, 4.2);
        vec3 R = reflect(-V, N);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(pow(max(R.y, 0.0), 0.7) * 1.3, 0.0, 1.0));

        float ndotl = max(dot(N, L), 0.0);
        vec3 diffuse = uDeepColor * (0.36 + 0.64 * ndotl * (1.0 - uNightFactor * 0.52));
        vec3 col = mix(diffuse, skyRefl, fresnel);

        float specGlint = pow(max(dot(N, H), 0.0), 220.0) * 1.9;
        float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.25;
        col += uSunColor * (specGlint + specBroad) * (1.0 - uNightFactor * 0.75);

        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    depthWrite: true,
  });
}

/**
 * Domo de cielo atmosférico con dispersión Rayleigh/Mie, disco solar brillante
 * y capa de nubes costeras animadas proceduralmente.
 */
export function createSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0x164e87) },
      uHorizonColor: { value: new THREE.Color(0x9bc4e0) },
      uSunDir: { value: new THREE.Vector3(-0.65, 0.55, 0.45).normalize() },
      uSunColor: { value: new THREE.Color(0xfff1d6) },
      uCloudColor: { value: new THREE.Color(0xf6f9fc) },
      uCloudOpacity: { value: 0.58 },
      uNightFactor: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uCloudColor;
      uniform float uCloudOpacity;
      uniform float uNightFactor;

      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Gradiente atmosférico Rayleigh
        vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.58));

        // Dispersión Mie alrededor del sol + disco solar
        vec3 sunD = normalize(uSunDir);
        float sunAmt = max(dot(d, sunD), 0.0);
        col += uSunColor * pow(sunAmt, 10.0) * 0.36 * (1.0 - uNightFactor * 0.65);
        col += uSunColor * smoothstep(0.9975, 0.9994, sunAmt) * 1.45;

        // Nubes costeras animadas en la bóveda celeste
        if (d.y > 0.03) {
          vec2 cloudUv = d.xz / (d.y + 0.18) * 1.45 + vec2(uTime * 0.012, uTime * 0.005);
          float c = fbm(cloudUv);
          float cloudMask = smoothstep(0.47, 0.78, c) * smoothstep(0.03, 0.24, d.y) * uCloudOpacity;
          vec3 litCloud = mix(uCloudColor * 0.72, uCloudColor + uSunColor * 0.22, pow(sunAmt, 3.0));
          col = mix(col, litCloud, cloudMask);
        }

        // Estrellas sutiles en modo noche
        if (uNightFactor > 0.5 && d.y > 0.1) {
          float starField = hash(floor(d.xz / (d.y + 0.1) * 180.0));
          if (starField > 0.9965) {
            col += vec3(0.85, 0.92, 1.0) * (uNightFactor - 0.5) * 1.4;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}
