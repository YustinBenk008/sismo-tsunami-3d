/**
 * Constructor procedimental 3D de ciudades costeras:
 * genera terreno batimétrico, acantilados estratificados (Costa Verde), carreteras,
 * edificios con propiedades estructurales, monumentos icónicos de cada ciudad,
 * vehículos animados y la falla tectónica subterránea.
 */

import * as THREE from 'three';
import {
  WORLD_SIZE,
  HEIGHT_SCALE,
  getCoastlineX,
  getElevationMeters,
  getTerrainY,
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
 * Genera set completo de texturas PBR (difusa, emisiva nocturna y rugosidad)
 * para fachadas con ventanas reflectivas, losas de piso y luces urbanas realistas.
 */
export function createFacadeTextureSet() {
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

  const rand = seededRandom(333);

  ctxD.fillStyle = '#d3dae2';
  ctxD.fillRect(0, 0, w, h);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);
  ctxR.fillStyle = '#c8c8c8';
  ctxR.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 24;
  const cw = w / cols;
  const ch = h / rows;

  for (let r = 0; r < rows; r++) {
    ctxD.fillStyle = '#8b95a1';
    ctxD.fillRect(0, r * ch, w, 3);
    for (let c = 0; c < cols; c++) {
      const padX = 3;
      const padY = 4;
      const wx = c * cw + padX;
      const wy = r * ch + padY;
      const ww = cw - padX * 2;
      const wh = ch - padY * 1.5;

      const v = rand();
      const grad = ctxD.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, v > 0.5 ? '#203a54' : '#2d4b68');
      grad.addColorStop(0.55, '#3f6787');
      grad.addColorStop(1, '#1b3045');
      ctxD.fillStyle = grad;
      ctxD.fillRect(wx, wy, ww, wh);
      ctxD.fillStyle = 'rgba(0,0,0,0.22)';
      ctxD.fillRect(wx, wy, ww, 2);

      // Vidrio reflectivo (baja rugosidad)
      ctxR.fillStyle = '#282828';
      ctxR.fillRect(wx, wy, ww, wh);

      if (v > 0.52) {
        ctxE.fillStyle = v > 0.86 ? '#fff0c4' : v > 0.7 ? '#ffd082' : '#bfe3ff';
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
 * Textura procedural micro-relieve para acantilados, roca y playas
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
  tex.repeat.set(24, 24);
  return tex;
}

/**
 * Construye la malla del terreno + batimetría con colores realistas y capa opcional de zonas seguras / riesgo
 */
export function buildTerrain(city, terrainBumpTex = null) {
  const segs = 148;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const baseColors = new Float32Array(count * 3);
  const hazardColors = new Float32Array(count * 3);

  const cSand = new THREE.Color(city.palette.sand);
  const cWetSand = cSand.clone().multiplyScalar(0.68);
  const cSeabed = new THREE.Color(0x162634);
  const cCliffLow = new THREE.Color(city.palette.cliffLow);
  const cCliffMid = new THREE.Color(city.palette.cliffMid);
  const cCliffHigh = new THREE.Color(city.palette.cliffHigh);
  const cGrass = new THREE.Color(city.palette.grass);
  const cUrban = new THREE.Color(city.palette.urbanGround);
  const cAsphalt = new THREE.Color(0x282c32);
  const cConcrete = new THREE.Color(0x8e959c);
  const cGeomalla = new THREE.Color(0x3a4a3a);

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
    const n = fbm(x * 0.08, z * 0.08, 3);

    // Determinación de color natural realista
    if (elevM < -1.2) {
      const t = Math.min(1, (-elevM - 1.2) / 28);
      tmp.copy(cWetSand).lerp(cSeabed, Math.pow(t, 0.7));
    } else if (elevM < 0.7) {
      tmp.copy(cWetSand).lerp(cSand, (elevM + 1.2) / 1.9);
    } else if (city.archetype === 'costa-verde') {
      if (dx < 9.5) {
        tmp.copy(cSand).offsetHSL(0, 0, (n - 0.5) * 0.06);
      } else if (dx >= 9.5 && dx <= 21.5 && elevM < 5.5) {
        // Circuito de Playas (asfalto oscuro con berma)
        const isEdge = dx < 11.0 || dx > 20.0;
        tmp.copy(isEdge ? cConcrete : cAsphalt);
      } else if (elevM < 61) {
        // Acantilados de la Costa Verde: estratos de conglomerado + geomallas verdes oscuras
        const strata = Math.sin(elevM * 0.42 + n * 3.0) * 0.5 + 0.5;
        tmp.copy(cCliffLow).lerp(cCliffMid, strata);
        if (elevM > 42) tmp.lerp(cCliffHigh, 0.4);
        // Parches de geomalla y vegetación en talud
        const meshPatch = fbm(x * 0.06 + 5, z * 0.05 - 2, 2);
        if (meshPatch > 0.62 && elevM > 14 && elevM < 55) {
          tmp.lerp(cGeomalla, 0.52);
        }
      } else if (dx < 52) {
        // Parques del Malecón de Miraflores / Barranco
        tmp.copy(cGrass).offsetHSL(0, 0, (n - 0.5) * 0.08);
      } else {
        // Meseta urbana de Miraflores y Barranco
        tmp.copy(cUrban).lerp(cGrass, n > 0.68 ? 0.35 : 0.05);
      }
    } else if (city.archetype === 'sendai') {
      if (dx >= 7.2 && dx <= 11.8) {
        tmp.copy(cConcrete); // Bōchōtei rompeolas
      } else if (dx < 7.2) {
        tmp.copy(cSand);
      } else if (elevM > 16) {
        tmp.copy(cGrass).lerp(cCliffMid, 0.25);
      } else {
        tmp.copy(cUrban).lerp(cGrass, n > 0.6 ? 0.35 : 0.08);
      }
    } else {
      // Ciudades costeras generales
      if (dx < 8.0 && elevM < 3.6) {
        tmp.copy(cSand).offsetHSL(0, 0, (n - 0.5) * 0.06);
      } else if (dx >= 8.0 && dx <= 15.5 && elevM < 6.0) {
        tmp.copy(cAsphalt); // Malecón / vía costera
      } else if (elevM > 22) {
        tmp.copy(cGrass).lerp(cCliffMid, Math.min(0.65, n * 0.8));
      } else {
        tmp.copy(cUrban).lerp(cGrass, n > 0.62 ? 0.42 : 0.06);
      }
    }

    baseColors[i * 3] = tmp.r;
    baseColors[i * 3 + 1] = tmp.g;
    baseColors[i * 3 + 2] = tmp.b;

    // Capa de zonificación de riesgo de tsunami y zona segura (> safeElevationM)
    const hz = tmp.clone();
    if (elevM >= 0) {
      if (elevM < 12) {
        hz.lerp(cDangerRed, 0.58);
      } else if (elevM < city.safeElevationM) {
        hz.lerp(cWarnAmber, 0.48);
      } else {
        hz.lerp(cSafeGreen, 0.42);
      }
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
    bumpScale: 0.45,
    flatShading: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  // Faldón lateral geológico (corte de corteza bajo el terreno para vista de Corte Geológico)
  const skirtGroup = buildGeologicalCutaway(city);

  return { mesh, baseColors, hazardColors, skirtGroup };
}

/**
 * Construye el bloque geológico subterráneo y la falla de subducción luminosa
 */
function buildGeologicalCutaway(city) {
  const group = new THREE.Group();
  const half = WORLD_SIZE * 0.5;

  // Bloque inferior oscuro de corteza continental/oceánica
  const baseGeo = new THREE.BoxGeometry(WORLD_SIZE, 28, WORLD_SIZE);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c22,
    roughness: 0.95,
    metalness: 0.08,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = -34;
  group.add(baseMesh);

  // Plano inclinado de la zona de subducción (Placa oceánica hundiéndose bajo el continente)
  const faultGeo = new THREE.PlaneGeometry(180, WORLD_SIZE * 0.92, 16, 16);
  const faultMat = new THREE.MeshBasicMaterial({
    color: 0xff4518,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    wireframe: false,
    depthWrite: false,
  });
  const faultPlane = new THREE.Mesh(faultGeo, faultMat);
  faultPlane.position.set(-45, -24, 0);
  faultPlane.rotation.x = -Math.PI / 2;
  faultPlane.rotation.y = 0.24; // Ángulo de buzamiento (~14°) de la placa de Nazca / Pacífico
  faultPlane.name = 'faultPlane';
  group.add(faultPlane);

  // Rejilla sutil sobre la falla
  const faultWire = new THREE.Mesh(
    faultGeo,
    new THREE.MeshBasicMaterial({
      color: 0xff8844,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
    }),
  );
  faultWire.position.copy(faultPlane.position);
  faultWire.rotation.copy(faultPlane.rotation);
  group.add(faultWire);

  // Marcador de hipocentro / foco sísmico en la fosa
  const hypoGeo = new THREE.SphereGeometry(4.2, 24, 24);
  const hypoMat = new THREE.MeshBasicMaterial({
    color: 0xff3b1f,
    transparent: true,
    opacity: 0.92,
  });
  const hypoMesh = new THREE.Mesh(hypoGeo, hypoMat);
  hypoMesh.position.set(-115, -18, 0);
  hypoMesh.name = 'hypocenter';
  group.add(hypoMesh);

  // Halo del hipocentro
  const haloGeo = new THREE.RingGeometry(5.5, 9.2, 32);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xff9f40,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(-115, -10, 0);
  halo.name = 'epicenterHalo';
  group.add(halo);

  // Borde de referencia en el límite sur (Z = +half) para mostrar estratos
  const labelLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-half, -19, half - 0.5),
    new THREE.Vector3(half, -32, half - 0.5),
  ]);
  const labelLine = new THREE.Line(
    labelLineGeo,
    new THREE.LineBasicMaterial({ color: 0xff5a2c, transparent: true, opacity: 0.8 }),
  );
  group.add(labelLine);

  return group;
}

/**
 * Construye el cielo urbano, edificios dinámicos, infraestructura vial, árboles, vehículos
 * y monumentos icónicos según cada ciudad.
 */
export function buildCityEnvironment(city, facadeTextures) {
  const group = new THREE.Group();
  const buildings = [];
  const vehicles = [];
  const rand = seededRandom(city.id.split('').reduce((a, ch) => a + ch.charCodeAt(0) * 31, 101));

  // Materiales PBR compartidos por paleta con reflejos de vidrio y ventanas iluminadas
  const buildingMaterials = city.palette.buildingPalette.map((hex) => {
    const texDay = facadeTextures.map.clone();
    texDay.needsUpdate = true;
    texDay.repeat.set(1, 2);
    const texNight = facadeTextures.emissiveMap.clone();
    texNight.needsUpdate = true;
    texNight.repeat.set(1, 2);
    const texRough = facadeTextures.roughnessMap.clone();
    texRough.needsUpdate = true;
    texRough.repeat.set(1, 2);

    return new THREE.MeshStandardMaterial({
      color: hex,
      map: texDay,
      roughnessMap: texRough,
      emissive: new THREE.Color(0xffd79a),
      emissiveMap: texNight,
      emissiveIntensity: 0.0,
      roughness: 0.5,
      metalness: 0.28,
    });
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: city.archetype === 'lisboa' ? 0xb45339 : 0x525860,
    roughness: 0.85,
    metalness: 0.08,
  });

  // 1. Generación de edificios adaptados a la topografía real de la ciudad
  const gridXStart = 6;
  const gridXEnd = 152;
  const gridZStart = -142;
  const gridZEnd = 142;

  for (let x = gridXStart; x <= gridXEnd; x += 10.5) {
    for (let z = gridZStart; z <= gridZEnd; z += 10.5) {
      const jx = x + (rand() - 0.5) * 4.2;
      const jz = z + (rand() - 0.5) * 4.2;
      const coastX = getCoastlineX(city.archetype, jz);
      const dx = jx - coastX;

      if (dx < 4.5) continue;

      const elevM = getElevationMeters(city.archetype, jx, jz);
      const elevRight = getElevationMeters(city.archetype, jx + 3, jz);
      const elevBack = getElevationMeters(city.archetype, jx, jz + 3);
      const slope = Math.hypot(elevRight - elevM, elevBack - elevM) / 3.0;

      // En Costa Verde: nada sobre la pista del Circuito de Playas ni sobre el precipicio vertical
      if (city.archetype === 'costa-verde') {
        if (dx > 9.0 && dx < 22.8) continue; // Circuito de Playas libre
        if (slope > 0.72) continue; // Rostro vertical del acantilado libre
        if (dx >= 38 && dx <= 47 && elevM > 60) continue; // Parques verdes del Malecón libres
      } else if (city.archetype === 'sendai') {
        if (dx < 14.5) continue; // Rompeolas y playa libres
      } else {
        if (dx > 7.5 && dx < 16.0 && elevM < 6.5) continue; // Avenida costera
        if (slope > 0.95) continue;
      }

      // Densidad urbana (huecos para calles y parques)
      if (rand() < 0.24) continue;

      // Dimensiones según zona y ciudad
      let w = 4.2 + rand() * 4.6;
      let d = 4.2 + rand() * 4.8;
      let h = 5 + rand() * 14;

      if (city.archetype === 'costa-verde') {
        if (dx < 9.5) {
          // Clubs de playa / restaurantes en la orilla (Playa Waikiki / Rosa Náutica / Makaha)
          if (rand() > 0.34) continue;
          w = 3.8 + rand() * 2.5;
          d = 4.5 + rand() * 3.5;
          h = 2.4 + rand() * 2.2;
        } else if (dx >= 47 && dx <= 86) {
          // Torres modernas de primera línea en el Malecón de Miraflores / Barranco
          h = 12 + rand() * 24;
          w = 5.2 + rand() * 4.2;
          d = 5.2 + rand() * 4.5;
        } else {
          // Edificios residenciales tierra adentro
          h = 6 + rand() * 15;
        }
      } else if (city.archetype === 'sendai' || city.archetype === 'san-francisco' || city.archetype === 'wellington') {
        const isDowntown = Math.abs(jz) < 55 && dx > 20 && dx < 78;
        h = isDowntown ? 12 + rand() * 30 : 4.5 + rand() * 12;
      } else if (city.archetype === 'acapulco') {
        // Torres hoteleras altas frente a la playa
        h = dx < 36 ? 12 + rand() * 22 : 4 + rand() * 9;
      } else if (city.archetype === 'valparaiso') {
        // Casitas coloridas escalonadas en los cerros
        h = elevM > 14 ? 3.5 + rand() * 5.2 : 6 + rand() * 12;
        w = elevM > 14 ? 3.6 + rand() * 2.6 : 5 + rand() * 4;
        d = elevM > 14 ? 3.6 + rand() * 2.6 : 5 + rand() * 4;
      } else if (city.archetype === 'banda-aceh') {
        h = 3.0 + rand() * 6.5;
      } else if (city.archetype === 'lisboa') {
        h = 5.5 + rand() * 9.5;
      }

      const bGroup = new THREE.Group();
      const mat = buildingMaterials[Math.floor(rand() * buildingMaterials.length)];
      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      bodyGeo.translate(0, h * 0.5, 0);
      const body = new THREE.Mesh(bodyGeo, mat);
      body.castShadow = true;
      body.receiveShadow = true;
      bGroup.add(body);

      // Techo / remate arquitectónico
      const roofH = city.archetype === 'lisboa' ? 1.4 : 0.45;
      const roofGeo =
        city.archetype === 'lisboa'
          ? new THREE.ConeGeometry(Math.max(w, d) * 0.72, roofH + 0.8, 4)
          : new THREE.BoxGeometry(w * 0.92, roofH, d * 0.92);
      const roof = new THREE.Mesh(roofGeo, roofMat);
      if (city.archetype === 'lisboa') {
        roof.rotation.y = Math.PI / 4;
        roof.position.y = h + (roofH + 0.8) * 0.5;
      } else {
        roof.position.y = h + roofH * 0.5;
      }
      bGroup.add(roof);

      const baseY = elevM * HEIGHT_SCALE - 0.35;
      bGroup.position.set(jx, baseY, jz);
      group.add(bGroup);

      buildings.push({
        group: bGroup,
        x: jx,
        z: jz,
        elevM,
        baseY,
        height: h,
        naturalFreq: Math.max(1.2, 12 / Math.sqrt(h + 2)),
        vulnerability: (dx < 32 ? 1.25 : 0.9) * (0.65 + rand() * 0.7),
        tiltDirX: (rand() - 0.5) * 2,
        tiltDirZ: (rand() - 0.5) * 2,
        damage: 0,
        collapsed: false,
        dustSpawned: false,
        swayX: 0,
        swayZ: 0,
      });
    }
  }

  // 2. Infraestructura y Monumentos Icónicos Específicos por Ciudad
  if (city.archetype === 'costa-verde') {
    buildCostaVerdeLandmarks(group, vehicles, rand);
  } else if (city.archetype === 'san-francisco') {
    buildGoldenGateBridge(group);
  } else if (city.archetype === 'sendai') {
    buildPortCranesAndSeawall(group, city.archetype);
  } else if (city.archetype === 'valparaiso') {
    buildPortCranesAndSeawall(group, city.archetype);
  } else if (city.archetype === 'banda-aceh') {
    buildAcehMosque(group, city.archetype);
  } else if (city.archetype === 'lisboa') {
    buildLisboaPraca(group, city.archetype);
  }

  // 3. Vegetación costera (parques del Malecón, palmeras en Acapulco/Aceh, laderas)
  buildCoastalTrees(group, city, rand);

  return { group, buildings, vehicles, buildingMaterials };
}

/**
 * Elementos icónicos de la Costa Verde (Lima, Perú):
 * - Circuito de Playas con señalización y 26 vehículos animados
 * - Puentes peatonales y escaleras de evacuación sobre el acantilado
 * - Faro de la Marina (Miraflores) y terraza Larcomar en el borde del acantilado
 * - Muelle estilo La Rosa Náutica
 */
function buildCostaVerdeLandmarks(group, vehicles, rand) {
  // Muelle emblemático (estilo La Rosa Náutica en Miraflores)
  const pierZ = -18;
  const pierStartX = getCoastlineX('costa-verde', pierZ) + 4;
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x6b5642, roughness: 0.9 });
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(24, 0.5, 2.8), pierMat);
  pierDeck.position.set(pierStartX - 10, 2.6 * HEIGHT_SCALE, pierZ);
  pierDeck.castShadow = true;
  group.add(pierDeck);

  // Pabellón restaurante sobre el muelle
  const pavMat = new THREE.MeshStandardMaterial({ color: 0xeadfce, roughness: 0.7 });
  const pav = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.6, 5.2), pavMat);
  pav.position.set(pierStartX - 20, 2.6 * HEIGHT_SCALE + 1.5, pierZ);
  pav.castShadow = true;
  group.add(pav);
  const pavRoof = new THREE.Mesh(
    new THREE.ConeGeometry(4.2, 1.8, 4),
    new THREE.MeshStandardMaterial({ color: 0x265c78, roughness: 0.7 }),
  );
  pavRoof.rotation.y = Math.PI / 4;
  pavRoof.position.set(pierStartX - 20, 2.6 * HEIGHT_SCALE + 3.6, pierZ);
  group.add(pavRoof);

  // Puentes peatonales y escaleras de evacuación (cruzan el Circuito de Playas y suben el acantilado)
  const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xd9dee3, roughness: 0.65, metalness: 0.25 });
  const stairMat = new THREE.MeshStandardMaterial({ color: 0xc2b9a7, roughness: 0.85 });
  const bridgeZs = [-72, -12, 32, 82];

  for (const bz of bridgeZs) {
    const cx = getCoastlineX('costa-verde', bz);
    const roadY = getTerrainY('costa-verde', cx + 15, bz);
    // Pasarela peatonal sobre la autopista
    const span = new THREE.Mesh(new THREE.BoxGeometry(15, 0.65, 2.0), bridgeMat);
    span.position.set(cx + 15.5, roadY + 2.8, bz);
    span.castShadow = true;
    group.add(span);

    // Rampa / escalera de evacuación trepando el acantilado hacia el Malecón (+66m)
    const steps = 10;
    for (let s = 0; s < steps; s++) {
      const t = s / (steps - 1);
      const sx = cx + 22 + t * 17.5;
      const sy = getTerrainY('costa-verde', sx, bz) + 0.5;
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 2.2), stairMat);
      stepMesh.position.set(sx, sy, bz + Math.sin(s * 1.4) * 1.4);
      group.add(stepMesh);
    }
  }

  // Faro de la Marina (Malecón Cisneros, Miraflores — franjas azul marino y blanco)
  const faroZ = -48;
  const faroX = getCoastlineX('costa-verde', faroZ) + 43;
  const faroY = getTerrainY('costa-verde', faroX, faroZ);
  const faroGroup = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.45 });
  const navyMat = new THREE.MeshStandardMaterial({ color: 0x153969, roughness: 0.5 });

  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1 - i * 0.1, 1.2 - i * 0.1, 2.2, 16),
      i % 2 === 0 ? whiteMat : navyMat,
    );
    seg.position.y = i * 2.2 + 1.1;
    seg.castShadow = true;
    faroGroup.add(seg);
  }
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.8, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff3b0 }),
  );
  lantern.position.y = 11.4;
  faroGroup.add(lantern);
  faroGroup.position.set(faroX, faroY, faroZ);
  group.add(faroGroup);

  // Terraza Larcomar empotrada en el borde del acantilado (z ≈ 12)
  const larcoZ = 12;
  const larcoX = getCoastlineX('costa-verde', larcoZ) + 39.5;
  const larcoY = getTerrainY('costa-verde', larcoX, larcoZ);
  const larcoMesh = new THREE.Mesh(
    new THREE.BoxGeometry(8.5, 4.2, 22),
    new THREE.MeshStandardMaterial({ color: 0xd7cbb8, roughness: 0.6 }),
  );
  larcoMesh.position.set(larcoX - 1.5, larcoY - 1.2, larcoZ);
  larcoMesh.castShadow = true;
  group.add(larcoMesh);

  // Señalización vial (línea central amarilla del Circuito de Playas)
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf4c430 });
  for (let z = -148; z <= 148; z += 6) {
    const cx = getCoastlineX('costa-verde', z) + 15.5;
    const cy = getTerrainY('costa-verde', cx, z) + 0.08;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 3.0), dashMat);
    dash.position.set(cx, cy, z);
    group.add(dash);
  }

  // Vehículos animados circulando por el Circuito de Playas
  const carColors = [0xe63946, 0xf1faee, 0x457b9d, 0xf4a261, 0x2a9d8f, 0xadb5bd, 0x22262b];
  for (let i = 0; i < 26; i++) {
    const lane = i % 2 === 0 ? -1 : 1; // Norte o Sur
    const z = -145 + (i / 26) * 290;
    const carMat = new THREE.MeshStandardMaterial({
      color: carColors[Math.floor(rand() * carColors.length)],
      roughness: 0.35,
      metalness: 0.45,
    });
    const car = new THREE.Group();
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.65, 2.8), carMat);
    chassis.position.y = 0.45;
    car.add(chassis);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.45, 1.45),
      new THREE.MeshStandardMaterial({ color: 0x1d2b38, roughness: 0.2, metalness: 0.6 }),
    );
    cabin.position.set(0, 0.92, -0.1);
    car.add(cabin);

    const cx = getCoastlineX('costa-verde', z) + 15.5 + lane * 2.2;
    const cy = getTerrainY('costa-verde', cx, z);
    car.position.set(cx, cy, z);
    group.add(car);

    vehicles.push({
      mesh: car,
      lane,
      z,
      speed: (8 + rand() * 7) * lane,
      swept: false,
      vx: 0,
      vz: 0,
    });
  }
}

/**
 * Puente colgante icónico rojo estilo Golden Gate para San Francisco
 */
function buildGoldenGateBridge(group) {
  const bridgeGroup = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.55, metalness: 0.35 });
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.85 });

  const z = -66;
  const deckY = 14;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(128, 1.2, 5.2), roadMat);
  deck.position.set(-28, deckY, z);
  deck.castShadow = true;
  bridgeGroup.add(deck);

  const towerXs = [-62, 6];
  for (const tx of towerXs) {
    for (const tz of [-2.2, 2.2]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.8, 38, 1.6), redMat);
      leg.position.set(tx, 16, z + tz);
      leg.castShadow = true;
      bridgeGroup.add(leg);
    }
    for (const cy of [12, 22, 31]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.3, 5.6), redMat);
      cross.position.set(tx, cy, z);
      bridgeGroup.add(cross);
    }
  }

  // Cables parabólicos principales
  for (const tz of [-2.2, 2.2]) {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const x = -62 + u * 68;
      const sag = Math.pow((u - 0.5) * 2, 2);
      const y = deckY + 1.5 + sag * 19.5;
      pts.push(new THREE.Vector3(x, y, z + tz));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.32, 6, false), redMat);
    bridgeGroup.add(tube);
  }

  group.add(bridgeGroup);
}

/**
 * Grúas portuarias pórtico (Sendai y Valparaíso)
 */
function buildPortCranesAndSeawall(group, archetype) {
  const craneRed = new THREE.MeshStandardMaterial({ color: 0xd14434, roughness: 0.55, metalness: 0.3 });
  const craneWhite = new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.55 });
  const zs = [-52, -26, 2, 30];

  for (const z of zs) {
    const cx = getCoastlineX(archetype, z) + 12;
    const cy = getTerrainY(archetype, cx, z);
    const crane = new THREE.Group();
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 13, 0.9), craneRed);
    leg1.position.set(0, 6.5, -2);
    const leg2 = leg1.clone();
    leg2.position.z = 2;
    const boom = new THREE.Mesh(new THREE.BoxGeometry(16, 1.0, 1.4), craneWhite);
    boom.position.set(-4, 12.2, 0);
    crane.add(leg1, leg2, boom);
    crane.position.set(cx, cy, z);
    group.add(crane);
  }
}

/**
 * Mezquita histórica costera de Banda Aceh (punto de referencia icónico)
 */
function buildAcehMosque(group, archetype) {
  const x = 44;
  const z = -6;
  const y = getTerrainY(archetype, x, z);
  const mosque = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.5 });
  const domeMat = new THREE.MeshStandardMaterial({ color: 0x20272e, roughness: 0.4, metalness: 0.25 });

  const hall = new THREE.Mesh(new THREE.BoxGeometry(18, 6, 22), whiteMat);
  hall.position.y = 3;
  hall.castShadow = true;
  mosque.add(hall);

  const mainDome = new THREE.Mesh(new THREE.SphereGeometry(5.5, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
  mainDome.position.y = 6;
  mosque.add(mainDome);

  for (const dz of [-7, 7]) {
    const sideDome = new THREE.Mesh(new THREE.SphereGeometry(3.1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
    sideDome.position.set(0, 6, dz);
    mosque.add(sideDome);
  }
  const minaret = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.3, 18, 12), whiteMat);
  minaret.position.set(-12, 9, 0);
  mosque.add(minaret);

  mosque.position.set(x, y, z);
  group.add(mosque);
}

/**
 * Praça do Comércio en la ribera del Tajo (Lisboa)
 */
function buildLisboaPraca(group, archetype) {
  const x = 22;
  const z = 0;
  const y = getTerrainY(archetype, x, z);
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xe6c35c, roughness: 0.65 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb24e35, roughness: 0.8 });

  const plaza = new THREE.Group();
  const northWing = new THREE.Mesh(new THREE.BoxGeometry(20, 5.5, 4.5), yellowMat);
  northWing.position.set(0, 2.75, -14);
  const southWing = northWing.clone();
  southWing.position.z = 14;
  const backWing = new THREE.Mesh(new THREE.BoxGeometry(5, 6.2, 32), yellowMat);
  backWing.position.set(9.5, 3.1, 0);
  const arch = new THREE.Mesh(new THREE.BoxGeometry(5.8, 10.5, 6.5), new THREE.MeshStandardMaterial({ color: 0xebe6d8, roughness: 0.6 }));
  arch.position.set(9.5, 5.25, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.0, 32.5), roofMat);
  roof.position.set(9.5, 6.7, 0);

  plaza.add(northWing, southWing, backWing, arch, roof);
  plaza.position.set(x, y, z);
  group.add(plaza);
}

/**
 * Vegetación instanciada en parques y laderas (alta eficiencia)
 */
function buildCoastalTrees(group, city, rand) {
  const positions = [];
  for (let i = 0; i < 260; i++) {
    const z = (rand() - 0.5) * 290;
    const coastX = getCoastlineX(city.archetype, z);
    let dx;
    if (city.archetype === 'costa-verde') {
      // Parques verdes a lo largo del borde del Malecón de Miraflores / Barranco
      dx = rand() < 0.72 ? 39 + rand() * 9.5 : 5 + rand() * 4;
    } else {
      dx = 6 + rand() * 115;
    }
    const x = coastX + dx;
    const elevM = getElevationMeters(city.archetype, x, z);
    if (elevM < 1.8) continue;
    const elevR = getElevationMeters(city.archetype, x + 2, z);
    if (Math.abs(elevR - elevM) > 3.2) continue;
    positions.push([x, elevM * HEIGHT_SCALE, z, 0.7 + rand() * 0.7]);
  }

  if (positions.length === 0) return;

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.2, 6);
  trunkGeo.translate(0, 1.1, 0);
  const crownGeo = new THREE.ConeGeometry(1.35, 3.1, 7);
  crownGeo.translate(0, 3.2, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.9 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2f6336, roughness: 0.85 });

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
