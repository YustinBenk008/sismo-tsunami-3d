/**
 * Generación determinística de topografía, batimetría y líneas de costa 3D
 * para cada ciudad costera. Todas las alturas reales están en metros y se convierten
 * a unidades de escena con HEIGHT_SCALE.
 */

export const WORLD_SIZE = 340; // -170 .. +170 en X (mar -> tierra) y Z (a lo largo de la costa)
export const HEIGHT_SCALE = 0.45; // 1 metro real = 0.45 unidades de escena 3D

function hash2D(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function smoothNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.48;
  }
  return val;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Desplazamiento X de la línea de costa natural según Z (forma de bahías, ensenadas o acantilados).
 */
export function getCoastlineX(archetype, z) {
  switch (archetype) {
    case 'costa-verde': {
      // Suave arco de la bahía de Miraflores–Barranco–Chorrillos + pequeñas ensenadas entre espigones
      const bayCurve = Math.sin(z * 0.014) * 5.5 + (z * z) * 0.00028;
      const scallops = Math.sin(z * 0.095) * 1.4;
      return -2 + bayCurve + scallops;
    }
    case 'acapulco': {
      // Bahía semicircular pronunciada con cabos en los extremos norte y sur
      return 12 - Math.pow(z / 95, 2) * 34 + Math.sin(z * 0.05) * 2;
    }
    case 'valparaiso': {
      // Ensenada portuaria abierta con promontorio al sur
      return 4 - Math.pow((z + 10) / 110, 2) * 22 + Math.sin(z * 0.03) * 3;
    }
    case 'san-francisco': {
      // Estrecho del Golden Gate al norte (z < -48) + frente de la Marina
      const strait = smoothstep(-35, -75, z) * 26;
      return -2 + Math.sin(z * 0.025) * 4 + strait;
    }
    case 'lisboa': {
      // Ribera del estuario del Tajo con muelle de Praça do Comércio
      return 2 + Math.sin(z * 0.022) * 4;
    }
    case 'banda-aceh': {
      // Delta costero suave con estuario central
      return -4 + Math.sin(z * 0.018) * 7;
    }
    case 'sendai': {
      // Costa recta aluvial con muelle portuario
      return -6 + Math.sin(z * 0.015) * 2.5;
    }
    case 'wellington': {
      // Puerto protegido en forma de arco
      return 3 - Math.pow(z / 120, 2) * 18 + Math.sin(z * 0.04) * 3;
    }
    default:
      return 0;
  }
}

/**
 * Devuelve la elevación real en METROS (negativa bajo el mar, positiva en tierra).
 */
export function getElevationMeters(archetype, x, z) {
  const coastX = getCoastlineX(archetype, z);
  const dx = x - coastX; // < 0 es océano, > 0 es tierra
  const nFine = fbm(x * 0.038 + 11.3, z * 0.038 - 4.7, 4) - 0.5;
  const nCoarse = fbm(x * 0.014 - 3.1, z * 0.014 + 7.4, 3) - 0.5;

  // Batimetría oceánica (dx < 0)
  if (dx < 0) {
    const distSea = -dx;
    // Plataforma somera -> talud -> fosa de subducción en el borde lejano
    const shallowSlope = -distSea * 0.24;
    const shelfDrop = -smoothstep(45, 135, distSea) * 32;
    const sandbar = Math.exp(-Math.pow((distSea - 14) / 8, 2)) * 1.1;
    let h = shallowSlope + shelfDrop + sandbar + nFine * 1.8;

    // Espigones de piedra en Costa Verde (rompeolas perpendiculares a la playa)
    if (archetype === 'costa-verde' && distSea < 18) {
      const groinCenters = [-92, -46, 0, 46, 92];
      for (const gz of groinCenters) {
        const dz = Math.abs(z - gz);
        if (dz < 2.8) {
          const tipFade = 1 - smoothstep(13, 18, distSea);
          const ridge = (1 - dz / 2.8) * 3.4 * tipFade;
          h = Math.max(h, -0.5 + ridge);
        }
      }
    }
    return h;
  }

  // Topografía terrestre según arquetipo de ciudad
  switch (archetype) {
    case 'costa-verde': {
      // 0..10m: Playa de arena/canto rodado (0m -> 2.8m)
      // 10..21m: Circuito de Playas (plataforma plana a 3.1m)
      // 21..39m: ACANTILADO DE LA COSTA VERDE (subida dramática de 3.1m a 67m!)
      // >39m: Malecón de Miraflores / Barranco y meseta urbana (67m..74m)
      const beach = smoothstep(0, 9.5, dx) * 3.0;
      const roadFlat = smoothstep(9.5, 20.5, dx) * 0.35;

      // Quebradas naturales (Bajada Balta z≈-34 y Bajada Armendáriz z≈44) que suavizan el acantilado
      const gully1 = Math.exp(-Math.pow((z + 34) / 14, 2));
      const gully2 = Math.exp(-Math.pow((z - 44) / 15, 2));
      const gullyFactor = Math.max(gully1, gully2);

      const cliffStart = 21.5 + gullyFactor * 6.0;
      const cliffEnd = 37.5 + gullyFactor * 24.0;
      const cliffProgress = smoothstep(cliffStart, cliffEnd, dx);

      // Estratos y rugosidad característica del conglomerado limeño
      const cliffTexture =
        cliffProgress > 0.04 && cliffProgress < 0.96
          ? (Math.sin(cliffProgress * 18) * 1.1 + nFine * 4.2) * (1 - gullyFactor * 0.5)
          : 0;

      const cliffRise = cliffProgress * 64.0 + cliffTexture;
      const plateauSlope = smoothstep(42, 145, dx) * 8.5 + nCoarse * 3.2;

      return beach + roadFlat + cliffRise + plateauSlope;
    }

    case 'sendai': {
      // Llanura aluvial muy baja + rompeolas (Bōchōtei) de 8.5m en dx ≈ 8..11
      const beach = smoothstep(0, 7, dx) * 2.2;
      const seawall = Math.exp(-Math.pow((dx - 9.5) / 2.2, 2)) * 6.4;
      const plain = smoothstep(12, 150, dx) * 7.5 + nCoarse * 1.8;
      // Colinas lejanas al fondo
      const farHills = smoothstep(115, 165, dx) * (24 + nCoarse * 16);
      return beach + seawall + plain + farHills;
    }

    case 'valparaiso': {
      // Plan portuario estrecho (0..24) + Cerros empinados en anfiteatro
      const plan = smoothstep(0, 8, dx) * 3.0 + smoothstep(8, 24, dx) * 1.4;
      const cerroWave = 1 + 0.25 * Math.sin(z * 0.055) + 0.18 * Math.cos(z * 0.09);
      const cerros = smoothstep(23, 88, dx) * 58 * cerroWave + smoothstep(85, 155, dx) * 26;
      return plan + cerros + nFine * 4.0 + nCoarse * 6.0;
    }

    case 'san-francisco': {
      // Marina / Embarcadero plano y bajo (0..38) + Colinas (Nob Hill / Twin Peaks) + Marin Headlands al norte
      const bayFront = smoothstep(0, 8, dx) * 2.8 + smoothstep(8, 36, dx) * 2.2;
      const hills = smoothstep(34, 115, dx) * (38 + 14 * Math.sin(z * 0.045) + nCoarse * 16);
      const headlands = smoothstep(-45, -88, z) * smoothstep(2, 35, dx) * 32;
      return bayFront + hills + headlands + nFine * 2.6;
    }

    case 'banda-aceh': {
      // Delta tropical extremadamente plano y vulnerable a inundación profunda
      const flatDelta = smoothstep(0, 10, dx) * 1.9 + smoothstep(10, 130, dx) * 4.5 + nCoarse * 1.5;
      const distantRidge = smoothstep(125, 170, dx) * (22 + nCoarse * 12);
      return flatDelta + distantRidge;
    }

    case 'lisboa': {
      // Valle central de la Baixa (z ∈ -32..32) bajo + colinas históricas Alfama & Chiado a los lados
      const valleyFactor = Math.exp(-Math.pow(z / 38, 2));
      const waterfront = smoothstep(0, 6, dx) * 2.8;
      const baixaSlope = smoothstep(6, 110, dx) * 14 * valleyFactor;
      const sideHills = smoothstep(16, 85, dx) * 44 * (1 - valleyFactor * 0.78);
      return waterfront + baixaSlope + sideHills + nFine * 2.5 + nCoarse * 5.0;
    }

    case 'acapulco': {
      // Franja hotelera costera + laderas escarpadas de la Sierra Madre del Sur
      const beachStrip = smoothstep(0, 10, dx) * 2.6 + smoothstep(10, 28, dx) * 2.4;
      const sierra = smoothstep(26, 98, dx) * (54 + 12 * Math.cos(z * 0.04) + nCoarse * 18);
      return beachStrip + sierra + nFine * 3.8;
    }

    case 'wellington': {
      // Puerto compacto (0..25) + Mt Victoria & Kelburn empinados
      const wharf = smoothstep(0, 6, dx) * 2.6 + smoothstep(6, 25, dx) * 1.8;
      const hills = smoothstep(24, 92, dx) * (56 + 10 * Math.sin(z * 0.05) + nCoarse * 15);
      return wharf + hills + nFine * 3.5;
    }

    default:
      return smoothstep(0, 100, dx) * 30;
  }
}

export function getTerrainY(archetype, x, z) {
  return getElevationMeters(archetype, x, z) * HEIGHT_SCALE;
}
