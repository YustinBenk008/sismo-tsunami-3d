/**
 * Topografía y batimetría procedimental de gran escala (720×720 u ≈ 6.5 km de costa)
 * con mallas viales urbanas, cabos/bahías realistas, quebradas en la Costa Verde
 * (Bajada Balta, Armendáriz, Morro Solar) y defensas costeras.
 */

export const WORLD_SIZE = 720; // -360 .. +360 (océano profundo -> gran metrópoli interior)
export const HEIGHT_SCALE = 0.48; // 1 metro real = 0.48 unidades 3D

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
 * Traza la línea de costa X(z) para cada ciudad a escala metropolitana
 */
export function getCoastlineX(archetype, z) {
  switch (archetype) {
    case 'costa-verde': {
      // Gran arco de la Bahía de Lima (Miraflores–Barranco–Chorrillos) con ensenadas entre espigones
      const bayCurve = Math.sin(z * 0.0072) * 11 + (z * z) * 0.00016;
      const chorrillosPromontory = -smoothstep(185, 290, z) * 26; // Saliente del Morro Solar / La Herradura
      const scallops = Math.sin(z * 0.068) * 1.8;
      return -8 + bayCurve + chorrillosPromontory + scallops;
    }
    case 'acapulco': {
      // Gran bahía en herradura con cabos rocosos al norte y sur
      return 28 - Math.pow(z / 210, 2) * 74 + Math.sin(z * 0.025) * 4;
    }
    case 'valparaiso': {
      // Amplia bahía portuaria con promontorios en ambos extremos
      return 12 - Math.pow((z + 15) / 230, 2) * 52 + Math.sin(z * 0.018) * 5;
    }
    case 'san-francisco': {
      // Estrecho del Golden Gate al norte (z < -95) + frente marítimo de Marina/Embarcadero
      const strait = smoothstep(-75, -165, z) * 58;
      return -6 + Math.sin(z * 0.014) * 7 + strait;
    }
    case 'lisboa': {
      // Amplia ribera del estuario del Tajo
      return 4 + Math.sin(z * 0.012) * 8;
    }
    case 'banda-aceh': {
      // Extenso delta costero con desembocadura fluvial suave
      return -10 + Math.sin(z * 0.011) * 14;
    }
    case 'sendai': {
      // Litoral aluvial extenso con dársena portuaria
      return -14 + Math.sin(z * 0.009) * 5;
    }
    case 'wellington': {
      // Bahía portuaria profunda rodeada de colinas
      return 8 - Math.pow(z / 245, 2) * 42 + Math.sin(z * 0.022) * 5;
    }
    default:
      return 0;
  }
}

/**
 * Indica si una coordenada terrestre corresponde a una avenida o calle principal de la cuadrícula urbana
 */
export function isUrbanRoad(archetype, x, z) {
  const coastX = getCoastlineX(archetype, z);
  const dx = x - coastX;
  if (dx < 8) return false;

  if (archetype === 'costa-verde') {
    // Circuito de Playas (6 carriles junto a la playa)
    if (dx >= 12.5 && dx <= 27.5) return true;
    // Malecón de Miraflores (avenida panorámica al borde del acantilado)
    if (dx >= 54 && dx <= 61) return true;
    // Avenidas transversales y longitudinales de Miraflores / Barranco / San Isidro
    if (dx > 62) {
      const modX = Math.abs(((dx - 62) % 36 + 36) % 36);
      const modZ = Math.abs(((z + 18) % 42 + 42) % 42);
      if (modX < 5.5 || modZ < 5.5) return true;
    }
    return false;
  }

  // Avenida costera + cuadrícula metropolitana para las demás ciudades
  if (dx >= 11 && dx <= 20) return true;
  if (dx > 22) {
    const modX = Math.abs(((dx - 22) % 38 + 38) % 38);
    const modZ = Math.abs(((z + 19) % 40 + 40) % 40);
    if (modX < 5.2 || modZ < 5.2) return true;
  }
  return false;
}

/**
 * Elevación real en METROS (<0 bajo el mar, >0 en tierra)
 */
export function getElevationMeters(archetype, x, z) {
  const coastX = getCoastlineX(archetype, z);
  const dx = x - coastX;
  const nFine = fbm(x * 0.028 + 11.3, z * 0.028 - 4.7, 4) - 0.5;
  const nCoarse = fbm(x * 0.0085 - 3.1, z * 0.0085 + 7.4, 3) - 0.5;

  // Batimetría oceánica (dx < 0)
  if (dx < 0) {
    const distSea = -dx;
    const shallowSlope = -distSea * 0.19;
    const shelfDrop = -smoothstep(85, 290, distSea) * 58;
    const sandbar = Math.exp(-Math.pow((distSea - 22) / 11, 2)) * 1.4;
    let h = shallowSlope + shelfDrop + sandbar + nFine * 2.1;

    // 7 espigones de piedra de la Costa Verde
    if (archetype === 'costa-verde' && distSea < 26) {
      const groinCenters = [-240, -160, -85, -10, 65, 140, 215];
      for (const gz of groinCenters) {
        const dz = Math.abs(z - gz);
        if (dz < 3.4) {
          const tipFade = 1 - smoothstep(18, 26, distSea);
          const ridge = (1 - dz / 3.4) * 3.8 * tipFade;
          h = Math.max(h, -0.4 + ridge);
        }
      }
    }
    return h;
  }

  switch (archetype) {
    case 'costa-verde': {
      // 0..12.5: Playa amplia (Waikiki, Makaha, Pampilla, Agua Dulce)
      // 12.5..27.5: Circuito de Playas (autopista costera a ~3.4 m)
      // 27.5..47.5: ACANTILADO DE LA COSTA VERDE (subida dramática a 68 m!)
      // >47.5: Parques del Malecón + Gran Meseta de Miraflores, Barranco y San Isidro
      const beach = smoothstep(0, 12.5, dx) * 3.2;
      const roadFlat = smoothstep(12.5, 27.5, dx) * 0.4;

      // Quebradas reales (Bajada Balta z≈-68, Bajada Armendáriz z≈46, Bajada de Baños z≈128)
      const g1 = Math.exp(-Math.pow((z + 68) / 20, 2));
      const g2 = Math.exp(-Math.pow((z - 46) / 24, 2));
      const g3 = Math.exp(-Math.pow((z - 128) / 18, 2));
      const gullyFactor = Math.max(g1, g2, g3);

      const cliffStart = 28.0 + gullyFactor * 9.0;
      const cliffEnd = 47.0 + gullyFactor * 36.0;
      const cliffProgress = smoothstep(cliffStart, cliffEnd, dx);

      const cliffTexture =
        cliffProgress > 0.03 && cliffProgress < 0.97
          ? (Math.sin(cliffProgress * 22) * 1.3 + nFine * 5.2) * (1 - gullyFactor * 0.55)
          : 0;

      const cliffRise = cliffProgress * 65.5 + cliffTexture;

      // Morro Solar imponente en el extremo sur (Chorrillos, z > 205)
      const morroSolar =
        smoothstep(195, 295, z) * smoothstep(20, 95, dx) * (72 + nCoarse * 24);

      const plateauSlope = smoothstep(52, 340, dx) * 14.0 + nCoarse * 4.5;
      return beach + roadFlat + cliffRise + morroSolar + plateauSlope;
    }

    case 'sendai': {
      // Playa + Bōchōtei (rompeolas de 8.5 m) + inmensa llanura metropolitana + montañas al fondo
      const beach = smoothstep(0, 8.5, dx) * 2.2;
      const seawall = Math.exp(-Math.pow((dx - 11.5) / 2.6, 2)) * 6.8;
      const plain = smoothstep(14, 280, dx) * 10.5 + nCoarse * 2.4;
      const farMountains = smoothstep(245, 355, dx) * (62 + nCoarse * 36);
      return beach + seawall + plain + farMountains;
    }

    case 'valparaiso': {
      // Plan portuario amplio + 5 cerros escarpados formando anfiteatro gigante
      const plan = smoothstep(0, 10, dx) * 3.1 + smoothstep(10, 38, dx) * 1.8;
      const cerroWave = 1 + 0.28 * Math.sin(z * 0.032) + 0.22 * Math.cos(z * 0.055);
      const cerros = smoothstep(36, 155, dx) * 68 * cerroWave + smoothstep(150, 330, dx) * 52;
      return plan + cerros + nFine * 5.2 + nCoarse * 10.0;
    }

    case 'san-francisco': {
      // Embarcadero & Marina planos (alta licuefacción) + Nob Hill / Twin Peaks + Marin Headlands
      const bayFront = smoothstep(0, 10, dx) * 2.9 + smoothstep(10, 56, dx) * 2.6;
      const hills =
        smoothstep(54, 210, dx) * (48 + 18 * Math.sin(z * 0.025) + nCoarse * 22) +
        smoothstep(200, 340, dx) * 34;
      const headlands = smoothstep(-95, -185, z) * smoothstep(4, 65, dx) * 58;
      return bayFront + hills + headlands + nFine * 3.4;
    }

    case 'banda-aceh': {
      // Inmenso delta plano muy vulnerable + cadena montañosa de Sumatra al fondo
      const flatDelta = smoothstep(0, 12, dx) * 2.0 + smoothstep(12, 260, dx) * 6.5 + nCoarse * 2.0;
      const sumatraRidge = smoothstep(255, 360, dx) * (58 + nCoarse * 30);
      return flatDelta + sumatraRidge;
    }

    case 'lisboa': {
      // Valle central de la Baixa (embudo de tsunami) + colinas Alfama/Chiado + sierra interior
      const valleyFactor = Math.exp(-Math.pow(z / 68, 2));
      const waterfront = smoothstep(0, 8, dx) * 2.8;
      const baixaSlope = smoothstep(8, 210, dx) * 20 * valleyFactor;
      const sideHills = smoothstep(24, 165, dx) * 56 * (1 - valleyFactor * 0.78);
      const backHills = smoothstep(190, 345, dx) * 36;
      return waterfront + baixaSlope + sideHills + backHills + nFine * 3.2 + nCoarse * 7.5;
    }

    case 'acapulco': {
      // Franja hotelera amplia + laderas imponentes de la Sierra Madre del Sur
      const beachStrip = smoothstep(0, 12, dx) * 2.8 + smoothstep(12, 46, dx) * 3.2;
      const sierra =
        smoothstep(44, 185, dx) * (76 + 18 * Math.cos(z * 0.022) + nCoarse * 26) +
        smoothstep(180, 345, dx) * 54;
      return beachStrip + sierra + nFine * 5.0;
    }

    case 'wellington': {
      // Puerto y CBD compactos + Mt Victoria y Kelburn en anfiteatro
      const wharf = smoothstep(0, 8, dx) * 2.8 + smoothstep(8, 42, dx) * 2.2;
      const hills =
        smoothstep(40, 175, dx) * (70 + 16 * Math.sin(z * 0.028) + nCoarse * 22) +
        smoothstep(170, 345, dx) * 44;
      return wharf + hills + nFine * 4.5;
    }

    default:
      return smoothstep(0, 200, dx) * 40;
  }
}

export function getTerrainY(archetype, x, z) {
  return getElevationMeters(archetype, x, z) * HEIGHT_SCALE;
}
