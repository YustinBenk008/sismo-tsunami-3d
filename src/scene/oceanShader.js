/**
 * Shader GLSL personalizado para el océano y el tren de olas de tsunami:
 * - Ondas de Gerstner multi-direccionales + someramiento (Ley de Green)
 * - Perfil físico de tsunami en tiempo real (retiro/drawdown, frente empinado de bore, crestas múltiples)
 * - Coloración batimétrica realista (azul abisal -> turquesa costero -> agua turbia con sedimentos en inundación urbana)
 * - Espuma dinámica en rompiente, frente de inundación y cresta del tsunami
 * - Reflejo Fresnel del cielo + destello especular solar sincronizado con la hora del día
 */

import * as THREE from 'three';
import { HEIGHT_SCALE, WORLD_SIZE } from './terrainMath.js';

export const PROFILE_SAMPLES = 96;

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
    uDeepColor: { value: new THREE.Color(city.palette.oceanDeep) },
    uShallowColor: { value: new THREE.Color(city.palette.oceanShallow) },
    uMuddyColor: { value: new THREE.Color(0x4b4235) },
    uFoamColor: { value: new THREE.Color(0xf2f7fb) },
    uWaveEnergy: { value: 0.2 },
    uCutawayAlpha: { value: 0.94 },
    uNightFactor: { value: 0.0 },
  };

  const vertexShader = /* glsl */ `
    #define PROFILE_SAMPLES 96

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
    varying float vTerrainH;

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
      // Compensar por la forma natural de la línea de costa para que la ola se curve en bahías
      float effectiveX = pos.x - aCoastOffset;

      float etaM = sampleProfile(effectiveX);
      float etaPrevM = sampleProfile(effectiveX - 3.6);
      float etaNextM = sampleProfile(effectiveX + 3.6);
      float slopeX = (etaPrevM - etaNextM) / 7.2;

      // Olas oceánicas naturales (Gerstner simplificado multi-banda)
      float t = uTime;
      float swell =
        sin(pos.x * 0.14 - t * 2.1 + pos.z * 0.04) * 0.24 +
        sin(pos.x * 0.29 - t * 3.1 - pos.z * 0.09) * 0.11 +
        cos(pos.z * 0.21 + pos.x * 0.18 - t * 2.4) * 0.09;

      // Turbulencia extra en la cresta y frente del tsunami
      float boreTurbulence =
        abs(slopeX) * 0.45 * (sin(pos.z * 0.35 + t * 5.2) * 0.6 + cos(pos.x * 0.45 - t * 6.5) * 0.4);

      float waterMeters = etaM + swell * (0.65 + uWaveEnergy * 0.7) + boreTurbulence;
      float waterY = waterMeters * uHeightScale;

      // Desplazamiento horizontal sutil del frente de ola al encresparse
      float pushX = clamp(slopeX * 0.55, -1.2, 2.2) * uHeightScale;
      pos.x += pushX;
      pos.y = waterY;

      vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
      vWorldPos = worldPosition.xyz;
      vTerrainH = aTerrainH;
      vWaterDepth = (waterY - aTerrainH) / uHeightScale;
      vWaveSlope = slopeX;
      vCrestFactor = clamp((etaM - 1.2) / 14.0, 0.0, 1.5);
      vInlandFactor = smoothstep(-2.0, 28.0, effectiveX);

      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSkyZenith;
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
    varying float vTerrainH;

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
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.07 + vec2(13.1, 7.7);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      // Descartar zonas secas tierra adentro donde el terreno está por encima del nivel del agua
      if (vWaterDepth < -0.15) discard;

      vec2 uv = vWorldPos.xz;
      float t = uTime;

      // Micro-ondas de superficie (dos capas animadas para normales hiperrealistas)
      float n1 = fbm(uv * 0.16 + vec2(-t * 0.55, t * 0.18));
      float n2 = fbm(uv * 0.42 + vec2(-t * 1.15, -t * 0.34));
      float n3 = noise(uv * 1.15 + vec2(-t * 2.1, t * 0.7));

      // Normal perturbada con la pendiente real de la ola del tsunami
      float nx = (n1 - 0.5) * 0.42 + (n2 - 0.5) * 0.28 + clamp(vWaveSlope * 0.42, -0.75, 0.75);
      float nz = (n2 - 0.5) * 0.38 + (n3 - 0.5) * 0.18;
      vec3 N = normalize(vec3(nx, 1.0, nz));

      vec3 V = normalize(cameraPosition - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      // Reflejo Fresnel realista del cielo
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
      fresnel = clamp(0.06 + fresnel * 0.88, 0.0, 0.94);

      vec3 R = reflect(-V, N);
      vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(R.y * 1.4, 0.0, 1.0));

      // Gradiente batimétrico: océano abisal -> turquesa costero -> agua lodosa en inundación urbana
      float shallowMask = 1.0 - smoothstep(0.5, 16.0, max(vWaterDepth, 0.0));
      vec3 waterCol = mix(uDeepColor, uShallowColor, shallowMask);

      // Subsurface scattering verdoso-turquesa a través de la cresta fina de una ola gigante
      float sss = pow(max(dot(V, -L + N * 0.45), 0.0), 3.0) * (0.25 + vCrestFactor * 0.75);
      waterCol += vec3(0.06, 0.34, 0.36) * sss * (1.0 - uNightFactor * 0.75);

      // Sedimentos y turbidez cuando el tsunami arrasa playas, pistas y edificios tierra adentro
      float turbidity = clamp(vInlandFactor * (0.45 + vCrestFactor * 0.55) + shallowMask * uWaveEnergy * 0.35, 0.0, 0.86);
      waterCol = mix(waterCol, uMuddyColor, turbidity);

      // Combinación difusa + reflejo cielo
      float ndotl = max(dot(N, L), 0.0);
      vec3 diffuse = waterCol * (0.38 + 0.62 * ndotl * (1.0 - uNightFactor * 0.55));
      vec3 col = mix(diffuse, skyRefl, fresnel * (1.0 - turbidity * 0.45));

      // Destello especular solar sobre las ondas
      float specTight = pow(max(dot(N, H), 0.0), 180.0) * 1.45;
      float specBroad = pow(max(dot(N, H), 0.0), 24.0) * 0.22;
      col += uSunColor * (specTight + specBroad) * (1.0 - uNightFactor * 0.72);

      // Espuma orgánica (rompiente costera + cara empinada del tsunami + borde del bore tierra adentro)
      float foamNoise = fbm(uv * 0.52 + vec2(-t * 1.35, t * 0.3));
      float shoreLineFoam = (1.0 - smoothstep(0.0, 1.85, max(vWaterDepth, 0.0))) * smoothstep(0.28, 0.68, foamNoise + 0.22);
      float boreFaceFoam = smoothstep(0.18, 0.72, abs(vWaveSlope)) * smoothstep(0.24, 0.65, foamNoise + 0.25);
      float crestFoam = smoothstep(0.25, 0.95, vCrestFactor) * smoothstep(0.42, 0.78, foamNoise);
      float inlandEdgeFoam = vInlandFactor * (1.0 - smoothstep(0.0, 3.2, max(vWaterDepth, 0.0))) * 0.95;

      float totalFoam = clamp(shoreLineFoam * 1.05 + boreFaceFoam * 1.15 + crestFoam * 0.8 + inlandEdgeFoam, 0.0, 1.0);
      vec3 foamLit = uFoamColor * mix(0.28, 1.0, (0.45 + 0.55 * ndotl) * (1.0 - uNightFactor * 0.62));
      col = mix(col, foamLit, totalFoam);

      // Suavizado alfa en el borde húmedo exacto de contacto con la playa/terreno
      float edgeAlpha = smoothstep(-0.12, 0.35, vWaterDepth);
      float depthAlpha = mix(0.76, uCutawayAlpha, smoothstep(0.0, 6.0, max(vWaterDepth, 0.0)));
      float finalAlpha = max(edgeAlpha * depthAlpha, totalFoam * edgeAlpha);

      gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.98));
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
