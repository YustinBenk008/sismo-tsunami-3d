/**
 * Constructor metropolitano 3D de gran escala (720×720 u ≈ 6.5 km de costa):
 * - Genera hasta 1,600+ edificios arquitectónicos instanciados por ciudad en 4 estilos PBR
 *   (rascacielos de vidrio, residencial, terrazas/cerros y frente costero) con texturas 512×512
 *   de difusión, relieve (bump), rugosidad (roughness) y ventanas nocturnas emisivas.
 * - Malla terrestre de alta resolución (200×200) con relieve micro-procedural y trazado vial urbano.
 * - Objetos dinámicos flotantes y arrastrables por el tsunami: 55 vehículos, barcos y contenedores.
 * - Monumentos icónicos a gran escala para las 8 ciudades (Costa Verde, Golden Gate, Tokyo Tower, etc.).
 */

import * as THREE from 'three';
import {
  WORLD_SIZE,
  HEIGHT_SCALE,
  getCoastlineX,
  getElevationMeters,
  getTerrainY,
  isUrbanRoad,
  fbm,
} from './terrainMath.js';

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Genera set completo de texturas PBR 512×512 para fachadas (difusa, emisiva nocturna y bump/roughness)
 */
export function createFacadeTextureSet(style = 'glass') {
  const w = 256;
  const h = 512;

  const cDiff = document.createElement('canvas');
  cDiff.width = w;
  cDiff.height = h;
  const ctxD = cDiff.getContext('2d');

  const cEmit = document.createElement('canvas');
  cEmit.width = w;
  cEmit.height = h;
  const ctxE = cEmit.getContext('2d');

  const cRough = document.createElement('canvas');
  cRough.width = w;
  cRough.height = h;
  const ctxR = cRough.getContext('2d');

  const rand = seededRandom(style === 'glass' ? 101 : style === 'residential' ? 202 : 303);

  // Base de fachada
  ctxD.fillStyle = style === 'glass' ? '#8ea5bc' : style === 'residential' ? '#d8d5ce' : '#d2cabd';
  ctxD.fillRect(0, 0, w, h);

  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);

  ctxR.fillStyle = style === 'glass' ? '#808080' : '#d4d4d4';
  ctxR.fillRect(0, 0, w, h);

  const cols = style === 'glass' ? 10 : 8;
  const rows = style === 'glass' ? 28 : 22;
  const cw = w / cols;
  const ch = h / rows;

  for (let r = 0; r < rows; r++) {
    // Losas horizontales de piso
    ctxD.fillStyle = style === 'glass' ? '#495e75' : '#9c9890';
    ctxD.fillRect(0, r * ch, w, style === 'glass' ? 3 : 4);

    for (let c = 0; c < cols; c++) {
      const padX = style === 'glass' ? 2 : 4;
      const padY = style === 'glass' ? 4 : 5;
      const wx = c * cw + padX;
      const wy = r * ch + padY;
      const ww = cw - padX * 2;
      const wh = ch - padY * 1.5;

      const v = rand();
      // Ventana reflectiva de día
      if (style === 'glass') {
        const g = ctxD.createLinearGradient(wx, wy, wx, wy + wh);
        g.addColorStop(0, v > 0.45 ? '#203c58' : '#2a4a69');
        g.addColorStop(0.55, '#3b6485');
        g.addColorStop(1, '#1c3147');
        ctxD.fillStyle = g;
        ctxD.fillRect(wx, wy, ww, wh);
        // Vidrio liso (baja rugosidad -> reflejo especular crisp!)
        ctxR.fillStyle = '#242424';
        ctxR.fillRect(wx, wy, ww, wh);
      } else {
        ctxD.fillStyle = v > 0.5 ? '#2b3947' : '#3a4b5c';
        ctxD.fillRect(wx, wy, ww, wh);
        // Sombra de balcón / cornisa
        ctxD.fillStyle = 'rgba(0,0,0,0.22)';
        ctxD.fillRect(wx, wy, ww, 3);
        ctxR.fillStyle = '#404040';
        ctxR.fillRect(wx, wy, ww, wh);
      }

      // Luces nocturnas cálidas y frías realistas (por departamentos)
      if (v > 0.52) {
        ctxE.fillStyle =
          v > 0.88 ? '#fff0c4' : v > 0.72 ? '#ffcf82' : v > 0.62 ? '#b8e0ff' : '#e6b873';
        ctxE.fillRect(wx, wy, ww, wh);
      }
    }
  }

  const map = new THREE.CanvasTexture(cDiff);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(cEmit);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap, roughnessMap };
}

/**
 * Textura micro-detalle procedural para el terreno (roca, conglomerado, asfalto, arena)
 */
export function createTerrainDetailTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rand = seededRandom(991);

  for (let i = 0; i < img.data.length; i += 4) {
    const n = Math.floor(105 + rand() * 55);
    img.data[i] = n;
    img.data[i + 1] = n;
    img.data[i + 2] = n;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

/**
 * Construye la malla del terreno batimétrico (200×200) con calles urbanas,
 * acantilados estratificados y capa de zonificación de riesgo.
 */
export function buildTerrain(city, terrainBumpTex) {
  const segs = 200;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const baseColors = new Float32Array(count * 3);
  const hazardColors = new Float32Array(count * 3);

  const cSand = new THREE.Color(city.palette.sand);
  const cWetSand = cSand.clone().multiplyScalar(0.66);
  const cSeabed = new THREE.Color(0x112130);
  const cCliffLow = new THREE.Color(city.palette.cliffLow);
  const cCliffMid = new THREE.Color(city.palette.cliffMid);
  const cCliffHigh = new THREE.Color(city.palette.cliffHigh);
  const cGrass = new THREE.Color(city.palette.grass);
  const cUrban = new THREE.Color(city.palette.urbanGround);
  const cAsphalt = new THREE.Color(0x23272e);
  const cConcrete = new THREE.Color(0x8c949c);
  const cGeomalla = new THREE.Color(0x354938);

  const cDangerRed = new THREE.Color(0xd93838);
  const cWarnAmber = new THREE.Color(0xe69f22);
  const cSafeGreen = new THREE.Color(0x24a162);
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const elevM = getElevationMeters(city.archetype, x, z);
    pos.setY(i, elevM * HEIGHT_SCALE);

    const coastX = getCoastlineX(city.archetype, z);
    const dx = x - coastX;
    const n = fbm(x * 0.055, z * 0.055, 3);
    const onRoad = elevM > 1.2 && isUrbanRoad(city.archetype, x, z);

    if (elevM < -1.2) {
      const t = Math.min(1, (-elevM - 1.2) / 48);
      tmp.copy(cWetSand).lerp(cSeabed, Math.pow(t, 0.72));
    } else if (elevM < 0.75) {
      tmp.copy(cWetSand).lerp(cSand, (elevM + 1.2) / 1.95);
    } else if (city.archetype === 'costa-verde') {
      if (dx < 12.2) {
        tmp.copy(cSand).offsetHSL(0, 0, (n - 0.5) * 0.06);
      } else if (dx >= 12.2 && dx <= 27.8 && elevM < 6.5) {
        const isShoulder = dx < 13.8 || dx > 26.2;
        tmp.copy(isShoulder ? cConcrete : cAsphalt);
      } else if (elevM < 62 && z < 215) {
        // Acantilados estratificados de conglomerado + geomallas verdes
        const strata = Math.sin(elevM * 0.45 + n * 3.2) * 0.5 + 0.5;
        tmp.copy(cCliffLow).lerp(cCliffMid, strata);
        if (elevM > 44) tmp.lerp(cCliffHigh, 0.42);
        const meshPatch = fbm(x * 0.045 + 5, z * 0.045 - 2, 2);
        if (meshPatch > 0.6 && elevM > 14 && elevM < 56) {
          tmp.lerp(cGeomalla, 0.55);
        }
      } else if (z >= 210 && elevM > 68) {
        // Morro Solar (roca árida costera limeña)
        tmp.copy(cCliffMid).lerp(cCliffHigh, n);
      } else if (dx >= 46 && dx < 55) {
        // Parques del Malecón de Miraflores y Barranco
        tmp.copy(cGrass).offsetHSL(0, 0, (n - 0.5) * 0.08);
      } else if (onRoad) {
        tmp.copy(cAsphalt);
      } else {
        tmp.copy(cUrban).lerp(cGrass, n > 0.72 ? 0.38 : 0.05);
      }
    } else if (city.archetype === 'sendai') {
      if (dx >= 8.5 && dx <= 14.5) {
        tmp.copy(cConcrete); // Bōchōtei rompeolas
      } else if (dx < 8.5) {
        tmp.copy(cSand);
      } else if (elevM > 22) {
        tmp.copy(cGrass).lerp(cCliffMid, 0.32);
      } else if (onRoad) {
        tmp.copy(cAsphalt);
      } else {
        tmp.copy(cUrban).lerp(cGrass, n > 0.65 ? 0.32 : 0.06);
      }
    } else {
      if (dx < 10.5 && elevM < 3.8) {
        tmp.copy(cSand).offsetHSL(0, 0, (n - 0.5) * 0.06);
      } else if (onRoad && elevM < 62) {
        tmp.copy(cAsphalt);
      } else if (elevM > 46) {
        tmp.copy(cGrass).lerp(cCliffMid, Math.min(0.68, n * 0.85));
      } else {
        tmp.copy(cUrban).lerp(cGrass, n > 0.64 ? 0.38 : 0.06);
      }
    }

    baseColors[i * 3] = tmp.r;
    baseColors[i * 3 + 1] = tmp.g;
    baseColors[i * 3 + 2] = tmp.b;

    const hz = tmp.clone();
    if (elevM >= 0) {
      if (elevM < 12) hz.lerp(cDangerRed, 0.58);
      else if (elevM < city.safeElevationM) hz.lerp(cWarnAmber, 0.48);
      else hz.lerp(cSafeGreen, 0.42);
    }
    hazardColors[i * 3] = hz.r;
    hazardColors[i * 3 + 1] = hz.g;
    hazardColors[i * 3 + 2] = hz.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(baseColors), 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
    bumpMap: terrainBumpTex,
    bumpScale: 0.55,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  const skirtGroup = buildGeologicalCutaway();
  return { mesh, baseColors, hazardColors, skirtGroup };
}

function buildGeologicalCutaway() {
  const group = new THREE.Group();
  const baseGeo = new THREE.BoxGeometry(WORLD_SIZE, 48, WORLD_SIZE);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.95 });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = -62;
  group.add(baseMesh);

  // Placa oceánica subducente (animable durante la ruptura!)
  const slabGroup = new THREE.Group();
  slabGroup.name = 'subductionSlab';

  const faultGeo = new THREE.PlaneGeometry(360, WORLD_SIZE * 0.94, 20, 20);
  const faultMat = new THREE.MeshBasicMaterial({
    color: 0xff4518,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const faultPlane = new THREE.Mesh(faultGeo, faultMat);
  faultPlane.position.set(-90, -42, 0);
  faultPlane.rotation.x = -Math.PI / 2;
  faultPlane.rotation.y = 0.24;
  slabGroup.add(faultPlane);

  const faultWire = new THREE.Mesh(
    faultGeo,
    new THREE.MeshBasicMaterial({ color: 0xff8c42, wireframe: true, transparent: true, opacity: 0.34 }),
  );
  faultWire.position.copy(faultPlane.position);
  faultWire.rotation.copy(faultPlane.rotation);
  slabGroup.add(faultWire);
  group.add(slabGroup);

  const hypoMesh = new THREE.Mesh(
    new THREE.SphereGeometry(7.5, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xff3b1f, transparent: true, opacity: 0.92 }),
  );
  hypoMesh.position.set(-225, -34, 0);
  hypoMesh.name = 'hypocenter';
  group.add(hypoMesh);

  return group;
}

/**
 * Construye toda la gran metrópoli costera con 1,400–1,800+ edificios instanciados
 * con propiedades de oscilador dinámico, además de monumentos icónicos, tráfico y barcos.
 */
export function buildCityEnvironment(city, textures) {
  const group = new THREE.Group();
  const buildings = [];
  const vehicles = [];
  const floatables = []; // Barcos y contenedores portuarios flotantes
  const rand = seededRandom(city.id.split('').reduce((a, ch) => a + ch.charCodeAt(0) * 31, 409));

  // 3 materiales PBR principales para los edificios instanciados
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.glass.map,
    roughnessMap: textures.glass.roughnessMap,
    emissive: new THREE.Color(0xffdfa6),
    emissiveMap: textures.glass.emissiveMap,
    emissiveIntensity: 0.02,
    roughness: 0.42,
    metalness: 0.35,
  });

  const resMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.residential.map,
    roughnessMap: textures.residential.roughnessMap,
    emissive: new THREE.Color(0xffd28a),
    emissiveMap: textures.residential.emissiveMap,
    emissiveIntensity: 0.02,
    roughness: 0.72,
    metalness: 0.1,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: city.archetype === 'lisboa' ? 0xb54e33 : 0x4b535c,
    roughness: 0.82,
    metalness: 0.12,
  });

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });

  const buildingMaterials = [glassMat, resMat];

  // Clasificación en dos grandes InstancedMeshes (Torres de vidrio + Edificios residenciales/urbanos)
  const glassSpecs = [];
  const resSpecs = [];
  const beaconPositions = [];

  // Rejilla metropolitana extensa: X de 8 a 338, Z de -325 a +325
  const stepX = 11.2;
  const stepZ = 11.2;

  for (let gx = 8; gx <= 338; gx += stepX) {
    for (let gz = -322; gz <= 322; gz += stepZ) {
      const jx = gx + (rand() - 0.5) * 3.8;
      const jz = gz + (rand() - 0.5) * 3.8;
      const coastX = getCoastlineX(city.archetype, jz);
      const dx = jx - coastX;

      if (dx < 5.0 || dx > 342) continue;

      // Respetar avenidas principales y vías costeras
      if (isUrbanRoad(city.archetype, jx, jz)) continue;

      const elevM = getElevationMeters(city.archetype, jx, jz);
      if (elevM < 1.3) continue;

      const elevR = getElevationMeters(city.archetype, jx + 3.5, jz);
      const elevB = getElevationMeters(city.archetype, jx, jz + 3.5);
      const slope = Math.hypot(elevR - elevM, elevB - elevM) / 3.5;

      // Reglas topográficas por ciudad
      if (city.archetype === 'costa-verde') {
        if (dx > 11.5 && dx < 28.5) continue; // Circuito de Playas despejado
        if (slope > 0.68) continue; // Acantilado vertical libre
        if (dx >= 45 && dx <= 56 && elevM > 58) continue; // Parques verdes del Malecón
        if (jz > 205 && elevM > 76) continue; // Ladera virgen del Morro Solar
      } else if (city.archetype === 'sendai') {
        if (dx < 16.5) continue;
        if (elevM > 32) continue;
      } else {
        if (slope > 0.92) continue;
        if (elevM > 72 && rand() < 0.7) continue;
      }

      // Densidad urbana realista (más denso cerca del centro, más abierto en suburbios lejanos)
      const distFromCore = Math.hypot((dx - 110) * 0.65, jz * 0.55);
      const skipChance = distFromCore > 180 ? 0.42 : 0.2;
      if (rand() < skipChance) continue;

      let w = 4.6 + rand() * 4.8;
      let d = 4.6 + rand() * 5.0;
      let h = 5.5 + rand() * 14;
      let isGlass = false;

      if (city.archetype === 'costa-verde') {
        if (dx < 11.8) {
          // Clubs de playa / restaurantes en la orilla
          if (rand() > 0.36) continue;
          w = 4.5 + rand() * 3.0;
          d = 5.0 + rand() * 3.8;
          h = 2.6 + rand() * 2.4;
          isGlass = false;
        } else if (dx >= 58 && dx <= 118 && Math.abs(jz) < 165) {
          // Primera línea Malecón Miraflores / Barranco (torres residenciales de lujo)
          h = 14 + rand() * 28;
          w = 5.4 + rand() * 4.6;
          d = 5.4 + rand() * 4.6;
          isGlass = rand() < 0.65;
        } else if (dx > 135 && dx < 245 && jz < -30 && jz > -220) {
          // Distrito financiero de San Isidro (rascacielos corporativos de vidrio!)
          h = 18 + rand() * 44;
          w = 6.2 + rand() * 4.8;
          d = 6.2 + rand() * 4.8;
          isGlass = rand() < 0.85;
        } else {
          // Inmensa trama urbana de Miraflores, Surquillo, Barranco, Chorrillos
          h = 5.5 + rand() * 16;
          isGlass = rand() < 0.22;
        }
      } else if (city.archetype === 'sendai') {
        const isCbd = dx > 42 && dx < 175 && Math.abs(jz) < 120;
        h = isCbd ? 14 + rand() * 42 : 5 + rand() * 14;
        isGlass = isCbd && rand() < 0.72;
      } else if (city.archetype === 'san-francisco') {
        const isFiDi = dx > 34 && dx < 155 && jz > -45 && jz < 125;
        h = isFiDi ? 16 + rand() * 46 : 5 + rand() * 12;
        isGlass = isFiDi && rand() < 0.78;
      } else if (city.archetype === 'valparaiso') {
        const isVina = jz < -95 && dx < 95;
        if (isVina) {
          h = 12 + rand() * 24;
          isGlass = rand() < 0.6;
        } else {
          // Coloridas casitas en cerros + edificios portuarios en el Plan
          h = elevM > 14 ? 3.8 + rand() * 5.8 : 6.5 + rand() * 14;
          w = elevM > 14 ? 4.0 + rand() * 3.0 : 5.2 + rand() * 4.2;
          d = elevM > 14 ? 4.0 + rand() * 3.0 : 5.2 + rand() * 4.2;
          isGlass = false;
        }
      } else if (city.archetype === 'acapulco') {
        const isHotelZone = dx < 54 && Math.abs(jz) < 180;
        h = isHotelZone ? 14 + rand() * 30 : 4.5 + rand() * 10;
        isGlass = isHotelZone && rand() < 0.7;
      } else if (city.archetype === 'wellington') {
        const isCbd = dx < 85 && Math.abs(jz) < 110;
        h = isCbd ? 14 + rand() * 34 : 4.5 + rand() * 9.5;
        isGlass = isCbd && rand() < 0.76;
      } else if (city.archetype === 'lisboa') {
        h = dx < 120 && Math.abs(jz) < 95 ? 6.5 + rand() * 11 : 4.8 + rand() * 8.5;
        isGlass = dx > 155 && rand() < 0.35;
      } else {
        // Banda Aceh: extensa ciudad costera baja + algunos edificios de refugio vertical
        h = rand() < 0.06 ? 11 + rand() * 9 : 3.2 + rand() * 6.8;
        isGlass = h > 11;
      }

      const colorHex = city.palette.buildingPalette[Math.floor(rand() * city.palette.buildingPalette.length)];
      const baseColor = new THREE.Color(colorHex).offsetHSL(
        (rand() - 0.5) * 0.02,
        (rand() - 0.5) * 0.06,
        (rand() - 0.5) * 0.07,
      );

      // Periodo natural realista: edificios altos oscilan más lento (T_n ~ 0.1 * pisos)
      const floors = Math.max(1, h / 1.8);
      const naturalPeriodS = Math.max(0.18, 0.095 * floors);
      const omegaN = (2 * Math.PI) / naturalPeriodS;

      const isSoftZone = elevM < 11 || dx < 45;

      const spec = {
        x: jx,
        z: jz,
        elevM,
        baseY: elevM * HEIGHT_SCALE - 0.4,
        w,
        h,
        d,
        color: baseColor,
        isGlass,
        meshType: isGlass ? 'glass' : 'res',
        instanceIdx: 0,
        omegaN,
        damping: isGlass ? 0.06 : 0.085,
        isSoftZone,
        vulnerability: (isSoftZone ? 1.28 : 0.88) * (0.65 + rand() * 0.72),
        uX: 0,
        uZ: 0,
        vX: 0,
        vZ: 0,
        liqSink: 0,
        tiltDirX: (rand() - 0.5) * 2,
        tiltDirZ: (rand() - 0.5) * 2,
        damage: 0,
        collapsed: false,
        collapseY: 0,
        collapseVel: 0,
        dustSpawned: false,
        fireSpawned: false,
      };

      if (isGlass) {
        spec.instanceIdx = glassSpecs.length;
        glassSpecs.push(spec);
      } else {
        spec.instanceIdx = resSpecs.length;
        resSpecs.push(spec);
      }
      buildings.push(spec);

      // Balizas rojas de aviación en rascacielos muy altos
      if (h > 34) {
        beaconPositions.push([jx, spec.baseY + h + 1.2, jz]);
      }
    }
  }

  // Crear InstancedMesh de edificios + techos con pivote en la base (y = 0)
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  unitBox.translate(0, 0.5, 0);

  const glassMesh = new THREE.InstancedMesh(unitBox, glassMat, Math.max(1, glassSpecs.length));
  glassMesh.castShadow = true;
  glassMesh.receiveShadow = true;
  glassMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const resMesh = new THREE.InstancedMesh(unitBox, resMat, Math.max(1, resSpecs.length));
  resMesh.castShadow = true;
  resMesh.receiveShadow = true;
  resMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  // Techos / penthouses mecánicos para dar silueta arquitectónica rica
  const roofGeo = new THREE.BoxGeometry(0.76, 1.0, 0.76);
  roofGeo.translate(0, 0.5, 0);
  const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, Math.max(1, buildings.length));
  roofMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const dummy = new THREE.Object3D();

  glassSpecs.forEach((b, i) => {
    dummy.position.set(b.x, b.baseY, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    glassMesh.setMatrixAt(i, dummy.matrix);
    glassMesh.setColorAt(i, b.color);
  });

  resSpecs.forEach((b, i) => {
    dummy.position.set(b.x, b.baseY, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    resMesh.setMatrixAt(i, dummy.matrix);
    resMesh.setColorAt(i, b.color);
  });

  buildings.forEach((b, i) => {
    b.roofIdx = i;
    const rh = b.h > 20 ? 1.8 : 0.75;
    dummy.position.set(b.x, b.baseY + b.h, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, rh, b.d);
    dummy.updateMatrix();
    roofMesh.setMatrixAt(i, dummy.matrix);
  });

  glassMesh.instanceMatrix.needsUpdate = true;
  if (glassMesh.instanceColor) glassMesh.instanceColor.needsUpdate = true;
  resMesh.instanceMatrix.needsUpdate = true;
  if (resMesh.instanceColor) resMesh.instanceColor.needsUpdate = true;
  roofMesh.instanceMatrix.needsUpdate = true;

  group.add(glassMesh, resMesh, roofMesh);

  // Balizas de aviación en rascacielos
  if (beaconPositions.length > 0) {
    const bGeo = new THREE.SphereGeometry(0.65, 8, 8);
    const beacons = new THREE.InstancedMesh(bGeo, beaconMat, beaconPositions.length);
    beaconPositions.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z);
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      beacons.setMatrixAt(i, dummy.matrix);
    });
    group.add(beacons);
  }

  // Monumentos icónicos, tráfico y objetos flotantes por ciudad
  if (city.archetype === 'costa-verde') {
    buildCostaVerdeLandmarks(group, vehicles, floatables, rand);
  } else if (city.archetype === 'san-francisco') {
    buildSanFranciscoLandmarks(group, floatables, rand);
  } else if (city.archetype === 'sendai') {
    buildSendaiLandmarks(group, floatables, rand);
  } else if (city.archetype === 'valparaiso') {
    buildPortAndBoats(group, city.archetype, floatables, rand, true);
  } else if (city.archetype === 'banda-aceh') {
    buildAcehLandmarks(group, city.archetype, floatables, rand);
  } else if (city.archetype === 'lisboa') {
    buildLisboaLandmarks(group, city.archetype, floatables, rand);
  } else if (city.archetype === 'acapulco') {
    buildPortAndBoats(group, city.archetype, floatables, rand, false);
  } else if (city.archetype === 'wellington') {
    buildWellingtonLandmarks(group, city.archetype, floatables, rand);
  }

  // Árboles urbanos y parques costeros (hasta 650 árboles instanciados)
  buildCoastalTrees(group, city, rand);

  return {
    group,
    buildings,
    glassMesh,
    resMesh,
    roofMesh,
    vehicles,
    floatables,
    buildingMaterials,
  };
}

/**
 * Monumentos e infraestructura emblemática de la Costa Verde (Lima, Perú) a escala metropolitana:
 * - Circuito de Playas (6 carriles) con 54 vehículos (autos + buses)
 * - 7 Puentes Peatonales y Escaleras de Evacuación trepando el acantilado
 * - Faro de la Marina, Larcomar, Muelle La Rosa Náutica, Cruz del Morro Solar
 * - Barcos pesqueros/veleros frente a Chorrillos y Miraflores
 */
function buildCostaVerdeLandmarks(group, vehicles, floatables, rand) {
  // Muelle La Rosa Náutica
  const pierZ = -24;
  const pierStartX = getCoastlineX('costa-verde', pierZ) + 5;
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x6b5642, roughness: 0.9 });
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(34, 0.7, 3.8), pierMat);
  pierDeck.position.set(pierStartX - 15, 2.8 * HEIGHT_SCALE, pierZ);
  pierDeck.castShadow = true;
  group.add(pierDeck);

  const pav = new THREE.Mesh(
    new THREE.BoxGeometry(8, 3.6, 7.4),
    new THREE.MeshStandardMaterial({ color: 0xeee2d1, roughness: 0.65 }),
  );
  pav.position.set(pierStartX - 30, 2.8 * HEIGHT_SCALE + 2.0, pierZ);
  pav.castShadow = true;
  group.add(pav);
  const pavRoof = new THREE.Mesh(
    new THREE.ConeGeometry(6.0, 2.5, 4),
    new THREE.MeshStandardMaterial({ color: 0x1e5c78, roughness: 0.6 }),
  );
  pavRoof.rotation.y = Math.PI / 4;
  pavRoof.position.set(pierStartX - 30, 2.8 * HEIGHT_SCALE + 5.0, pierZ);
  group.add(pavRoof);

  // Puentes peatonales y escaleras de evacuación a lo largo de los 6 km de la Costa Verde
  const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xdde3e8, roughness: 0.55, metalness: 0.25 });
  const stairMat = new THREE.MeshStandardMaterial({ color: 0xc4baa8, roughness: 0.85 });
  const bridgeZs = [-210, -135, -62, 6, 78, 152];

  for (const bz of bridgeZs) {
    const cx = getCoastlineX('costa-verde', bz);
    const roadY = getTerrainY('costa-verde', cx + 20, bz);
    const span = new THREE.Mesh(new THREE.BoxGeometry(20, 0.8, 2.6), bridgeMat);
    span.position.set(cx + 20, roadY + 3.4, bz);
    span.castShadow = true;
    group.add(span);

    const steps = 12;
    for (let s = 0; s < steps; s++) {
      const t = s / (steps - 1);
      const sx = cx + 29 + t * 20;
      const sy = getTerrainY('costa-verde', sx, bz) + 0.6;
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.8, 2.6), stairMat);
      stepMesh.position.set(sx, sy, bz + Math.sin(s * 1.4) * 1.8);
      group.add(stepMesh);
    }
  }

  // Faro de la Marina (Malecón Cisneros, Miraflores)
  const faroZ = -96;
  const faroX = getCoastlineX('costa-verde', faroZ) + 50;
  const faroY = getTerrainY('costa-verde', faroX, faroZ);
  const faroGroup = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.45 });
  const navyMat = new THREE.MeshStandardMaterial({ color: 0x153969, roughness: 0.5 });
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4 - i * 0.12, 1.55 - i * 0.12, 2.5, 16),
      i % 2 === 0 ? whiteMat : navyMat,
    );
    seg.position.y = i * 2.5 + 1.25;
    seg.castShadow = true;
    faroGroup.add(seg);
  }
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(1.0, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff3b0 }),
  );
  lantern.position.y = 15.6;
  faroGroup.add(lantern);
  faroGroup.position.set(faroX, faroY, faroZ);
  group.add(faroGroup);

  // Centro comercial Larcomar incrustado en el acantilado de Miraflores
  const larcoZ = 18;
  const larcoX = getCoastlineX('costa-verde', larcoZ) + 46.5;
  const larcoY = getTerrainY('costa-verde', larcoX, larcoZ);
  const larco = new THREE.Mesh(
    new THREE.BoxGeometry(11, 5.4, 34),
    new THREE.MeshStandardMaterial({ color: 0xd9cebc, roughness: 0.55, metalness: 0.15 }),
  );
  larco.position.set(larcoX - 1.5, larcoY - 1.4, larcoZ);
  larco.castShadow = true;
  group.add(larco);

  // Cruz iluminada en la cima del Morro Solar (Chorrillos)
  const morroZ = 275;
  const morroX = getCoastlineX('costa-verde', morroZ) + 95;
  const morroY = getTerrainY('costa-verde', morroX, morroZ);
  const crossMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(1.2, 16, 1.2), crossMat);
  crossV.position.set(morroX, morroY + 8, morroZ);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 8.5), crossMat);
  crossH.position.set(morroX, morroY + 12.5, morroZ);
  group.add(crossV, crossH);

  // Señalización amarilla del Circuito de Playas
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf4c430 });
  for (let z = -315; z <= 315; z += 9) {
    const cx = getCoastlineX('costa-verde', z) + 20;
    const cy = getTerrainY('costa-verde', cx, z) + 0.1;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 4.2), dashMat);
    dash.position.set(cx, cy, z);
    group.add(dash);
  }

  // 54 vehículos (autos y buses) circulando en doble sentido por el Circuito de Playas
  const carColors = [0xe63946, 0xf1faee, 0x457b9d, 0xf4a261, 0x2a9d8f, 0xadb5bd, 0x2b303a, 0xffd166];
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6cf });
  for (let i = 0; i < 54; i++) {
    const lane = i % 2 === 0 ? -1 : 1;
    const isBus = i % 7 === 0;
    const z = -315 + (i / 54) * 630;
    const carMat = new THREE.MeshStandardMaterial({
      color: isBus ? 0x2563eb : carColors[Math.floor(rand() * carColors.length)],
      roughness: 0.35,
      metalness: 0.45,
    });
    const car = new THREE.Group();
    const len = isBus ? 6.2 : 3.1;
    const ht = isBus ? 1.85 : 0.72;
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.65, ht, len), carMat);
    chassis.position.y = ht * 0.55;
    car.add(chassis);
    if (!isBus) {
      const cabin = new THREE.Mesh(
        new THREE.BoxGeometry(1.38, 0.52, 1.55),
        new THREE.MeshStandardMaterial({ color: 0x1a2836, roughness: 0.2, metalness: 0.65 }),
      );
      cabin.position.set(0, 1.05, -0.1);
      car.add(cabin);
    }
    const headlight = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 0.15), headMat);
    headlight.position.set(0, 0.55, lane > 0 ? len * 0.5 : -len * 0.5);
    car.add(headlight);

    const cx = getCoastlineX('costa-verde', z) + 20 + lane * (2.6 + (i % 3) * 1.1);
    const cy = getTerrainY('costa-verde', cx, z);
    car.position.set(cx, cy, z);
    group.add(car);

    vehicles.push({
      mesh: car,
      lane,
      laneOffset: 20 + lane * (2.6 + (i % 3) * 1.1),
      z,
      initZ: z,
      speed: (11 + rand() * 10) * lane,
      swept: false,
      vx: 0,
      vz: 0,
    });
  }

  // Embarcaciones pesqueras y veleros frente a Chorrillos y Miraflores
  spawnHarborBoats(group, 'costa-verde', floatables, rand, 18);
}

/**
 * San Francisco: Golden Gate a escala monumental + Transamerica Pyramid + Salesforce Tower + Barcos
 */
function buildSanFranciscoLandmarks(group, floatables, rand) {
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5, metalness: 0.35 });
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.85 });

  const z = -125;
  const deckY = 22;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(250, 1.6, 8.2), roadMat);
  deck.position.set(-55, deckY, z);
  deck.castShadow = true;
  group.add(deck);

  for (const tx of [-120, 12]) {
    for (const tz of [-3.6, 3.6]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(2.8, 66, 2.4), redMat);
      leg.position.set(tx, 29, z + tz);
      leg.castShadow = true;
      group.add(leg);
    }
    for (const cy of [18, 34, 48, 59]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.8, 9.2), redMat);
      cross.position.set(tx, cy, z);
      group.add(cross);
    }
  }

  // Cables parabólicos + tirantes verticales
  for (const tz of [-3.6, 3.6]) {
    const pts = [];
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      const x = -120 + u * 132;
      const sag = Math.pow((u - 0.5) * 2, 2);
      const y = deckY + 2.2 + sag * 36.0;
      pts.push(new THREE.Vector3(x, y, z + tz));
      if (i % 3 === 0 && i > 0 && i < 32) {
        const cableH = y - deckY;
        const susp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, cableH, 4), redMat);
        susp.position.set(x, deckY + cableH * 0.5, z + tz);
        group.add(susp);
      }
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.48, 8, false), redMat));
  }

  // Transamerica Pyramid en el Distrito Financiero
  const pyX = 88;
  const pyZ = 28;
  const pyY = getTerrainY('san-francisco', pyX, pyZ);
  const pyramid = new THREE.Mesh(
    new THREE.ConeGeometry(10.5, 68, 4),
    new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.45, metalness: 0.2 }),
  );
  pyramid.rotation.y = Math.PI / 4;
  pyramid.position.set(pyX, pyY + 34, pyZ);
  pyramid.castShadow = true;
  group.add(pyramid);

  // Salesforce Tower (obelisk de vidrio curvo)
  const sfX = 112;
  const sfZ = 66;
  const sfY = getTerrainY('san-francisco', sfX, sfZ);
  const sfTower = new THREE.Mesh(
    new THREE.CylinderGeometry(5.2, 7.6, 76, 18),
    new THREE.MeshStandardMaterial({ color: 0x9ec0db, roughness: 0.25, metalness: 0.6 }),
  );
  sfTower.position.set(sfX, sfY + 38, sfZ);
  sfTower.castShadow = true;
  group.add(sfTower);

  spawnHarborBoats(group, 'san-francisco', floatables, rand, 18);
}

/**
 * Sendai / Bahía de Tokio: Torre de Comunicaciones estilo Tokyo Tower, Grúas Portuarias,
 * Contenedores flotantes arrastrables y Viaducto Costero
 */
function buildSendaiLandmarks(group, floatables, rand) {
  buildPortAndBoats(group, 'sendai', floatables, rand, true);

  // Torre roja/blanca estilo Tokyo Tower en el skyline interior
  const tx = 148;
  const tz = -18;
  const ty = getTerrainY('sendai', tx, tz);
  const redMat = new THREE.MeshStandardMaterial({ color: 0xe03c28, roughness: 0.45 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.45 });
  for (let i = 0; i < 6; i++) {
    const rBot = 9.5 - i * 1.45;
    const rTop = Math.max(0.8, rBot - 1.4);
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 14, 4), i % 2 === 0 ? redMat : whiteMat);
    seg.rotation.y = Math.PI / 4;
    seg.position.set(tx, ty + i * 14 + 7, tz);
    seg.castShadow = true;
    group.add(seg);
  }
}

/**
 * Grúas portuarias + contenedores flotantes + barcos en puerto
 */
function buildPortAndBoats(group, archetype, floatables, rand, withPort) {
  if (withPort) {
    const craneRed = new THREE.MeshStandardMaterial({ color: 0xd14434, roughness: 0.55, metalness: 0.3 });
    const craneWhite = new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.55 });
    const zs = [-140, -85, -30, 25, 80, 135];

    for (const z of zs) {
      const cx = getCoastlineX(archetype, z) + 18;
      const cy = getTerrainY(archetype, cx, z);
      const crane = new THREE.Group();
      const leg1 = new THREE.Mesh(new THREE.BoxGeometry(1.3, 18, 1.3), craneRed);
      leg1.position.set(0, 9, -3);
      const leg2 = leg1.clone();
      leg2.position.z = 3;
      const boom = new THREE.Mesh(new THREE.BoxGeometry(24, 1.4, 2.0), craneWhite);
      boom.position.set(-6, 17.2, 0);
      crane.add(leg1, leg2, boom);
      crane.position.set(cx, cy, z);
      group.add(crane);
    }

    // 48 contenedores marítimos apilados en la terminal portuaria (flotan y se arrastran con el tsunami!)
    const contColors = [0xd6453a, 0x2a6fb3, 0x2e8b57, 0xe09f3e, 0x6c757d];
    const contGeo = new THREE.BoxGeometry(2.4, 2.2, 5.8);
    for (let i = 0; i < 48; i++) {
      const z = -150 + (i % 16) * 19 + (rand() - 0.5) * 4;
      const row = Math.floor(i / 16);
      const x = getCoastlineX(archetype, z) + 23 + row * 4.2;
      const groundY = getTerrainY(archetype, x, z);
      const mesh = new THREE.Mesh(
        contGeo,
        new THREE.MeshStandardMaterial({
          color: contColors[i % contColors.length],
          roughness: 0.6,
          metalness: 0.3,
        }),
      );
      mesh.castShadow = true;
      mesh.position.set(x, groundY + 1.1, z);
      group.add(mesh);

      floatables.push({
        mesh,
        type: 'container',
        initX: x,
        initY: groundY + 1.1,
        initZ: z,
        x,
        y: groundY + 1.1,
        z,
        vx: 0,
        vz: 0,
        draftM: 1.6,
        floating: false,
      });
    }
  }

  spawnHarborBoats(group, archetype, floatables, rand, 18);
}

/**
 * Embarcaciones flotantes en el puerto/bahía que suben con el tsunami y son arrojadas a tierra
 */
function spawnHarborBoats(group, archetype, floatables, rand, count) {
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.45 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x1d4e78, roughness: 0.4 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0xc24934, roughness: 0.6 });

  for (let i = 0; i < count; i++) {
    const z = -230 + (i / count) * 460 + (rand() - 0.5) * 18;
    const x = getCoastlineX(archetype, z) - (22 + rand() * 52);
    const boat = new THREE.Group();
    const isLarge = i % 4 === 0;
    const s = isLarge ? 1.7 : 1.0;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2 * s, 1.4 * s, 8.2 * s), i % 3 === 0 ? deckMat : hullMat);
    hull.position.y = 0.6 * s;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2 * s, 1.4 * s, 3.0 * s), cabinMat);
    cab.position.set(0, 1.8 * s, -0.8 * s);
    boat.add(hull, cab);
    boat.rotation.y = (rand() - 0.5) * 1.4;
    boat.position.set(x, 0.2, z);
    group.add(boat);

    floatables.push({
      mesh: boat,
      type: 'boat',
      initX: x,
      initY: 0.2,
      initZ: z,
      x,
      y: 0.2,
      z,
      vx: 0,
      vz: 0,
      draftM: 0.1,
      floating: true,
    });
  }
}

function buildAcehLandmarks(group, archetype, floatables, rand) {
  const x = 86;
  const z = -12;
  const y = getTerrainY(archetype, x, z);
  const mosque = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf6f6f0, roughness: 0.45 });
  const domeMat = new THREE.MeshStandardMaterial({ color: 0x1e252c, roughness: 0.35, metalness: 0.25 });

  const hall = new THREE.Mesh(new THREE.BoxGeometry(28, 9, 36), whiteMat);
  hall.position.y = 4.5;
  hall.castShadow = true;
  mosque.add(hall);

  const mainDome = new THREE.Mesh(new THREE.SphereGeometry(8.5, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
  mainDome.position.y = 9;
  mosque.add(mainDome);

  for (const [dx, dz] of [[-8, -11], [-8, 11], [8, -11], [8, 11]]) {
    const sideDome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
    sideDome.position.set(dx, 9, dz);
    mosque.add(sideDome);
  }
  const minaret = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.8, 28, 12), whiteMat);
  minaret.position.set(-18, 14, 0);
  mosque.add(minaret);

  mosque.position.set(x, y, z);
  group.add(mosque);
  spawnHarborBoats(group, archetype, floatables, rand, 22);
}

function buildLisboaLandmarks(group, archetype, floatables, rand) {
  // Praça do Comércio monumental
  const x = 34;
  const z = 0;
  const y = getTerrainY(archetype, x, z);
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xe6c35c, roughness: 0.62 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb24e35, roughness: 0.8 });

  const plaza = new THREE.Group();
  const northWing = new THREE.Mesh(new THREE.BoxGeometry(30, 8, 6.5), yellowMat);
  northWing.position.set(0, 4, -22);
  const southWing = northWing.clone();
  southWing.position.z = 22;
  const backWing = new THREE.Mesh(new THREE.BoxGeometry(7.5, 9, 50), yellowMat);
  backWing.position.set(14, 4.5, 0);
  const arch = new THREE.Mesh(new THREE.BoxGeometry(8.5, 16, 10), new THREE.MeshStandardMaterial({ color: 0xede8dc, roughness: 0.55 }));
  arch.position.set(14, 8, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8, 1.4, 51), roofMat);
  roof.position.set(14, 9.7, 0);
  plaza.add(northWing, southWing, backWing, arch, roof);
  plaza.position.set(x, y, z);
  group.add(plaza);

  // Puente 25 de Abril (rojo icónico sobre el estuario del Tajo al sur)
  const redMat = new THREE.MeshStandardMaterial({ color: 0xb8362a, roughness: 0.55, metalness: 0.3 });
  const bz = 165;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(220, 1.5, 7), new THREE.MeshStandardMaterial({ color: 0x3a4046 }));
  deck.position.set(-60, 21, bz);
  group.add(deck);
  for (const tx of [-115, 5]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(3.2, 54, 7.5), redMat);
    t.position.set(tx, 25, bz);
    group.add(t);
  }

  spawnHarborBoats(group, archetype, floatables, rand, 18);
}

function buildWellingtonLandmarks(group, archetype, floatables, rand) {
  // Edificio circular escalonado estilo The Beehive
  const bx = 56;
  const bz = -24;
  const by = getTerrainY(archetype, bx, bz);
  const beeGroup = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xd9d7cf, roughness: 0.55 });
  for (let i = 0; i < 6; i++) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(8.2 - i * 0.75, 8.6 - i * 0.75, 2.2, 20), stoneMat);
    ring.position.y = i * 2.2 + 1.1;
    beeGroup.add(ring);
  }
  beeGroup.position.set(bx, by, bz);
  group.add(beeGroup);

  buildPortAndBoats(group, archetype, floatables, rand, true);
}

/**
 * 650 árboles instanciados en parques del Malecón, colinas y avenidas
 */
function buildCoastalTrees(group, city, rand) {
  const positions = [];
  for (let i = 0; i < 650; i++) {
    const z = (rand() - 0.5) * 650;
    const coastX = getCoastlineX(city.archetype, z);
    let dx;
    if (city.archetype === 'costa-verde') {
      dx = rand() < 0.55 ? 46 + rand() * 11 : 60 + rand() * 250;
    } else {
      dx = 12 + rand() * 290;
    }
    const x = coastX + dx;
    if (isUrbanRoad(city.archetype, x, z)) continue;
    const elevM = getElevationMeters(city.archetype, x, z);
    if (elevM < 2.2) continue;
    const elevR = getElevationMeters(city.archetype, x + 2.5, z);
    if (Math.abs(elevR - elevM) > 3.6) continue;
    positions.push([x, elevM * HEIGHT_SCALE, z, 0.8 + rand() * 0.9]);
  }

  if (positions.length === 0) return;

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.6, 6);
  trunkGeo.translate(0, 1.3, 0);
  const crownGeo = new THREE.ConeGeometry(1.75, 3.9, 7);
  crownGeo.translate(0, 3.8, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.9 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2d6836, roughness: 0.85 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, positions.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, positions.length);
  const dummy = new THREE.Object3D();

  positions.forEach(([x, y, z, s], idx) => {
    dummy.position.set(x, y, z);
    dummy.scale.set(s, s, s);
    dummy.rotation.y = idx * 1.1;
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);
    crowns.setMatrixAt(idx, dummy.matrix);
  });

  group.add(trunks, crowns);
}
