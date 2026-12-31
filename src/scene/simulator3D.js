/**
 * Motor 3D WebGL hiperrealista (Three.js):
 * integra terreno batimétrico, shader oceánico GLSL con tren de tsunamis,
 * ondas sísmicas P/S 3D, dinámica estructural de edificios, derrumbes en acantilados,
 * tráfico costero, rocío/escombros de tsunami y modos de cámara cinemática.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  WORLD_SIZE,
  HEIGHT_SCALE,
  getCoastlineX,
  getElevationMeters,
  getTerrainY,
} from './terrainMath.js';
import {
  createOceanMaterial,
  createInfiniteOceanMaterial,
  createSkyMaterial,
  PROFILE_SAMPLES,
} from './oceanShader.js';
import {
  buildTerrain,
  buildCityEnvironment,
  createFacadeTextureSet,
  createTerrainDetailTexture,
} from './cityBuilder.js';

const TIME_THEMES = {
  day: {
    skyTop: 0x15528d,
    skyHorizon: 0xa6cce6,
    fogColor: 0x99bfd9,
    fogDensity: 0.00145,
    sunPos: [-110, 125, 78],
    sunColor: 0xfff5e0,
    sunIntensity: 2.5,
    hemiSky: 0xa5d0f2,
    hemiGround: 0x5c5042,
    hemiIntensity: 0.95,
    cloudColor: 0xf7fbff,
    cloudOpacity: 0.56,
    nightFactor: 0.0,
    windowEmissive: 0.02,
  },
  sunset: {
    skyTop: 0x192547,
    skyHorizon: 0xeb844c,
    fogColor: 0xc97b55,
    fogDensity: 0.00175,
    sunPos: [-175, 34, 52],
    sunColor: 0xff9a4a,
    sunIntensity: 2.55,
    hemiSky: 0xf09d70,
    hemiGround: 0x3b2c26,
    hemiIntensity: 0.78,
    cloudColor: 0xffc699,
    cloudOpacity: 0.65,
    nightFactor: 0.24,
    windowEmissive: 0.58,
  },
  night: {
    skyTop: 0x030812,
    skyHorizon: 0x0d1f36,
    fogColor: 0x081424,
    fogDensity: 0.0018,
    sunPos: [-110, 95, -65],
    sunColor: 0x82a9d8,
    sunIntensity: 0.68,
    hemiSky: 0x223b60,
    hemiGround: 0x101318,
    hemiIntensity: 0.48,
    cloudColor: 0x1d314a,
    cloudOpacity: 0.35,
    nightFactor: 0.92,
    windowEmissive: 1.45,
  },
};

export class Simulator3D {
  constructor(container) {
    this.container = container;
    this.city = null;
    this.timeOfDay = 'day';
    this.showWaves = true;
    this.showHazardMap = false;
    this.cutawayMode = false;

    this.cameraLerp = null;
    this.elapsedTime = 0;

    this.initRenderer();
    this.initScene();
    this.initSeismicWaveRings();
    this.initParticleSystems();

    this.facadeTextures = createFacadeTextureSet();
    this.terrainBumpTex = createTerrainDetailTexture();

    this.handleResize = this.handleResize.bind(this);
    window.addEventListener('resize', this.handleResize);
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.container.appendChild(this.renderer.domElement);
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x99bfd9, 0.00145);

    this.camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight),
      0.5,
      2400,
    );
    this.camera.position.set(92, 68, 108);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 18;
    this.controls.maxDistance = 360;
    this.controls.target.set(8, 12, -10);

    // Domo celeste atmosférico Rayleigh/Mie con disco solar, nubes animadas y estrellas
    this.skyMat = createSkyMaterial();
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(1250, 36, 24), this.skyMat);
    this.scene.add(this.skyDome);

    // Iluminación física
    this.hemiLight = new THREE.HemisphereLight(0xa5d0f2, 0x5c5042, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.5);
    this.sunLight.position.set(-110, 125, 78);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 480;
    const d = 175;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Grupo contenedor del mundo que vibra físicamente durante el terremoto
    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);
  }

  initSeismicWaveRings() {
    this.waveRingsGroup = new THREE.Group();

    const pGeo = new THREE.RingGeometry(0.92, 1.0, 72);
    pGeo.rotateX(-Math.PI / 2);
    this.pWaveRing = new THREE.Mesh(
      pGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38e4ff,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    const sGeo = new THREE.RingGeometry(0.84, 1.0, 72);
    sGeo.rotateX(-Math.PI / 2);
    this.sWaveRing = new THREE.Mesh(
      sGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff5226,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    const sWaveRing2 = new THREE.Mesh(
      sGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffa62b,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.sWaveRing2 = sWaveRing2;

    this.waveRingsGroup.add(this.pWaveRing, this.sWaveRing, this.sWaveRing2);
    this.scene.add(this.waveRingsGroup);
  }

  initParticleSystems() {
    // 1. Rocas y polvo de derrumbes en acantilados (Costa Verde)
    this.rockCount = 160;
    const rockGeo = new THREE.DodecahedronGeometry(0.58, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8d7255, roughness: 0.95 });
    this.rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, this.rockCount);
    this.rockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rocks = Array.from({ length: this.rockCount }, () => ({
      active: false,
      x: 0,
      y: -50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      scale: 1,
      life: 0,
    }));
    this.scene.add(this.rockMesh);

    // 2. Columnas de polvo estructural y derrumbes
    this.dustCount = 240;
    const dustGeo = new THREE.BufferGeometry();
    this.dustPositions = new Float32Array(this.dustCount * 3);
    this.dustPositions.fill(-999);
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xd4c3aa,
      size: 6.5,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.dustState = Array.from({ length: this.dustCount }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
    }));
    this.scene.add(this.dustPoints);

    // 3. Rocío marino masivo (spray del tsunami rompiendo en acantilados y edificios)
    this.sprayCount = 340;
    const sprayGeo = new THREE.BufferGeometry();
    this.sprayPositions = new Float32Array(this.sprayCount * 3);
    this.sprayPositions.fill(-999);
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
    const sprayMat = new THREE.PointsMaterial({
      color: 0xeef7ff,
      size: 4.8,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.sprayPoints = new THREE.Points(sprayGeo, sprayMat);
    this.sprayState = Array.from({ length: this.sprayCount }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
    }));
    this.scene.add(this.sprayPoints);

    this.dummyObj = new THREE.Object3D();
    this.resetParticles();
  }

  resetParticles() {
    for (let i = 0; i < this.rockCount; i++) {
      this.rocks[i].active = false;
      this.dummyObj.position.set(0, -100, 0);
      this.dummyObj.scale.set(0.001, 0.001, 0.001);
      this.dummyObj.updateMatrix();
      this.rockMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    this.rockMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.dustCount; i++) {
      this.dustState[i].active = false;
      this.dustPositions[i * 3 + 1] = -999;
    }
    this.dustPoints.geometry.attributes.position.needsUpdate = true;

    for (let i = 0; i < this.sprayCount; i++) {
      this.sprayState[i].active = false;
      this.sprayPositions[i * 3 + 1] = -999;
    }
    this.sprayPoints.geometry.attributes.position.needsUpdate = true;
  }

  loadCity(city) {
    this.city = city;

    // Limpiar ciudad anterior de memoria GPU
    if (this.cityContainer) {
      this.worldRoot.remove(this.cityContainer);
      this.cityContainer.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }

    this.cityContainer = new THREE.Group();

    // 1. Terreno batimétrico + corte geológico con micro-relieve PBR
    const terrainData = buildTerrain(city, this.terrainBumpTex);
    this.terrainMesh = terrainData.mesh;
    this.terrainBaseColors = terrainData.baseColors;
    this.terrainHazardColors = terrainData.hazardColors;
    this.geologicalSkirt = terrainData.skirtGroup;
    this.geologicalSkirt.visible = this.cutawayMode;
    this.cityContainer.add(this.terrainMesh, this.geologicalSkirt);

    // 2. Malla oceánica de alta resolución + horizonte oceánico infinito (sin bordes cuadrados)
    const oceanSegs = 168;
    const oceanGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, oceanSegs, oceanSegs);
    oceanGeo.rotateX(-Math.PI / 2);

    const oPos = oceanGeo.attributes.position;
    const aTerrainH = new Float32Array(oPos.count);
    const aCoastOffset = new Float32Array(oPos.count);
    for (let i = 0; i < oPos.count; i++) {
      const x = oPos.getX(i);
      const z = oPos.getZ(i);
      aTerrainH[i] = getTerrainY(city.archetype, x, z);
      aCoastOffset[i] = getCoastlineX(city.archetype, z);
    }
    oceanGeo.setAttribute('aTerrainH', new THREE.BufferAttribute(aTerrainH, 1));
    oceanGeo.setAttribute('aCoastOffset', new THREE.BufferAttribute(aCoastOffset, 1));

    this.oceanMat = createOceanMaterial(city);
    this.oceanMesh = new THREE.Mesh(oceanGeo, this.oceanMat);
    this.oceanMesh.renderOrder = 2;

    this.infOceanMat = createInfiniteOceanMaterial(city);
    const infGeo = new THREE.PlaneGeometry(2400, 2400, 1, 1);
    infGeo.rotateX(-Math.PI / 2);
    this.infOceanMesh = new THREE.Mesh(infGeo, this.infOceanMat);
    this.infOceanMesh.position.y = city.defaultScenario.tideOffsetM * HEIGHT_SCALE - 0.1;
    this.cityContainer.add(this.oceanMesh, this.infOceanMesh);

    // 3. Edificios, carreteras, vehículos y monumentos de la ciudad (v1 con texturas PBR)
    const env = buildCityEnvironment(city, this.facadeTextures);
    this.buildings = env.buildings;
    this.vehicles = env.vehicles;
    this.buildingMaterials = env.buildingMaterials;
    this.cityContainer.add(env.group);

    this.worldRoot.add(this.cityContainer);

    this.applyHazardMap(this.showHazardMap);
    this.setTimeOfDay(this.timeOfDay);
    this.resetCityState();
    this.setCameraPreset('aerial', true);
  }

  resetCityState() {
    this.worldRoot.position.set(0, 0, 0);
    this.pWaveRing.material.opacity = 0;
    this.sWaveRing.material.opacity = 0;
    this.sWaveRing2.material.opacity = 0;

    if (this.buildings) {
      for (const b of this.buildings) {
        b.damage = 0;
        b.collapsed = false;
        b.dustSpawned = false;
        b.swayX = 0;
        b.swayZ = 0;
        b.group.position.y = b.baseY;
        b.group.rotation.set(0, 0, 0);
      }
    }

    if (this.vehicles) {
      for (const v of this.vehicles) {
        v.swept = false;
        v.vx = 0;
        v.vz = 0;
        v.mesh.rotation.set(0, 0, 0);
      }
    }

    this.resetParticles();
  }

  setTimeOfDay(mode) {
    this.timeOfDay = mode;
    const theme = TIME_THEMES[mode] || TIME_THEMES.day;
    const sunDir = new THREE.Vector3(...theme.sunPos).normalize();

    this.skyMat.uniforms.uTopColor.value.setHex(theme.skyTop);
    this.skyMat.uniforms.uHorizonColor.value.setHex(theme.skyHorizon);
    this.skyMat.uniforms.uSunDir.value.copy(sunDir);
    this.skyMat.uniforms.uSunColor.value.setHex(theme.sunColor);
    this.skyMat.uniforms.uCloudColor.value.setHex(theme.cloudColor);
    this.skyMat.uniforms.uCloudOpacity.value = theme.cloudOpacity;
    this.skyMat.uniforms.uNightFactor.value = theme.nightFactor;

    this.scene.fog.color.setHex(theme.fogColor);
    this.scene.fog.density = theme.fogDensity;

    this.sunLight.position.set(...theme.sunPos);
    this.sunLight.color.setHex(theme.sunColor);
    this.sunLight.intensity = theme.sunIntensity;

    this.hemiLight.color.setHex(theme.hemiSky);
    this.hemiLight.groundColor.setHex(theme.hemiGround);
    this.hemiLight.intensity = theme.hemiIntensity;

    const oceanMats = [this.oceanMat, this.infOceanMat].filter(Boolean);
    for (const m of oceanMats) {
      m.uniforms.uSunDir.value.copy(sunDir);
      m.uniforms.uSunColor.value.setHex(theme.sunColor);
      m.uniforms.uSkyHorizon.value.setHex(theme.skyHorizon);
      m.uniforms.uSkyZenith.value.setHex(theme.skyTop);
      m.uniforms.uFogColor.value.setHex(theme.fogColor);
      m.uniforms.uFogDensity.value = theme.fogDensity;
      m.uniforms.uNightFactor.value = theme.nightFactor;
    }

    if (this.buildingMaterials) {
      for (const m of this.buildingMaterials) {
        m.emissiveIntensity = theme.windowEmissive;
      }
    }
  }

  setShowWaves(flag) {
    this.showWaves = flag;
    this.waveRingsGroup.visible = flag;
  }

  applyHazardMap(flag) {
    this.showHazardMap = flag;
    if (!this.terrainMesh) return;
    const colAttr = this.terrainMesh.geometry.attributes.color;
    colAttr.array.set(flag ? this.terrainHazardColors : this.terrainBaseColors);
    colAttr.needsUpdate = true;
  }

  setCutawayMode(flag) {
    this.cutawayMode = flag;
    if (this.geologicalSkirt) this.geologicalSkirt.visible = flag;
    if (this.infOceanMesh) this.infOceanMesh.visible = !flag;
    if (this.oceanMat) {
      this.oceanMat.uniforms.uCutawayAlpha.value = flag ? 0.56 : 0.94;
    }
  }

  setCameraPreset(presetName, instant = false) {
    if (!this.city) return;
    const preset = this.city.cameraPresets[presetName] || this.city.cameraPresets.aerial;
    this.setCutawayMode(presetName === 'cutaway');

    if (instant) {
      this.camera.position.set(...preset.pos);
      this.controls.target.set(...preset.target);
      this.controls.update();
      this.cameraLerp = null;
      return;
    }

    this.cameraLerp = {
      startPos: this.camera.position.clone(),
      endPos: new THREE.Vector3(...preset.pos),
      startTarget: this.controls.target.clone(),
      endTarget: new THREE.Vector3(...preset.target),
      progress: 0,
    };
  }

  update(rawDt, engine, snapshot) {
    const dt = Math.min(0.05, rawDt);
    const simDt = snapshot.paused ? 0 : dt * engine.speed;
    this.elapsedTime += snapshot.paused ? 0 : dt;

    // 1. Transición suave de cámara cuando se elige un preset
    if (this.cameraLerp) {
      this.cameraLerp.progress = Math.min(1, this.cameraLerp.progress + dt * 1.9);
      const ease = 1 - Math.pow(1 - this.cameraLerp.progress, 3);
      this.camera.position.lerpVectors(this.cameraLerp.startPos, this.cameraLerp.endPos, ease);
      this.controls.target.lerpVectors(this.cameraLerp.startTarget, this.cameraLerp.endTarget, ease);
      if (this.cameraLerp.progress >= 1) this.cameraLerp = null;
    }
    this.controls.update();

    this.skyMat.uniforms.uTime.value = this.elapsedTime;

    if (!this.oceanMat || !this.city) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // 2. Actualizar perfil hidrodinámico del tsunami en el shader GLSL
    const profileArr = this.oceanMat.uniforms.uProfile.value;
    const half = WORLD_SIZE * 0.5;
    for (let i = 0; i < PROFILE_SAMPLES; i++) {
      const worldX = -half + (i / (PROFILE_SAMPLES - 1)) * WORLD_SIZE;
      profileArr[i] = engine.evaluateTsunamiProfileAtX(worldX);
    }
    this.oceanMat.uniforms.uTime.value = this.elapsedTime;
    this.oceanMat.uniforms.uWaveEnergy.value = snapshot.active
      ? Math.min(1.5, 0.25 + Math.abs(snapshot.currentSeaLevelM) * 0.08)
      : 0.2;

    if (this.infOceanMat) {
      this.infOceanMat.uniforms.uTime.value = this.elapsedTime;
      this.infOceanMesh.position.y = engine.params.tideOffsetM * HEIGHT_SCALE - 0.1;
    }

    // 3. Vibración sísmica del terreno y cámara
    if (snapshot.active && !snapshot.paused && snapshot.accel.mag > 0.008) {
      const shakeScale = 2.6;
      const sx = snapshot.accel.x * shakeScale;
      const sy = snapshot.accel.z * shakeScale * 0.65;
      const sz = snapshot.accel.y * shakeScale;
      this.worldRoot.position.set(sx, sy, sz);

      // Micro-vibración de cámara para inmersión hiperrealista
      if (!this.cameraLerp) {
        this.camera.position.x += (Math.random() - 0.5) * snapshot.accel.mag * 0.45;
        this.camera.position.y += (Math.random() - 0.5) * snapshot.accel.mag * 0.32;
      }
    } else {
      this.worldRoot.position.lerp(new THREE.Vector3(0, 0, 0), 0.2);
    }

    // 4. Anillos de ondas sísmicas 3D (Onda P cian, Onda S / Superficial naranja-rojo)
    this.updateSeismicRings(snapshot);

    // 5. Respuesta estructural de edificios y apagón urbano
    this.updateBuildings(simDt, engine, snapshot);

    // 6. Vehículos costeros (Circuito de Playas)
    this.updateVehicles(simDt, engine, snapshot);

    // 7. Sistemas de partículas (derrumbes Costa Verde, polvo, spray de tsunami)
    this.updateParticles(simDt, engine, snapshot);

    // 8. Pulso en plano de subducción (modo Corte Geológico)
    if (this.geologicalSkirt && this.geologicalSkirt.visible) {
      const hypo = this.geologicalSkirt.getObjectByName('hypocenter');
      if (hypo) {
        const pulse = snapshot.active ? 1 + Math.sin(this.elapsedTime * 10) * 0.35 : 1 + Math.sin(this.elapsedTime * 3) * 0.1;
        hypo.scale.setScalar(pulse);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  updateSeismicRings(snapshot) {
    if (!this.showWaves || !snapshot.active) {
      this.pWaveRing.material.opacity = 0;
      this.sWaveRing.material.opacity = 0;
      this.sWaveRing2.material.opacity = 0;
      return;
    }

    const epiX = -115;
    const epiZ = 0;
    const yLevel = Math.max(1.2, snapshot.currentSeaLevelM * HEIGHT_SCALE + 0.8);

    // Onda P
    const pRadius = snapshot.pWaveRadiusNorm * 135;
    if (pRadius > 1 && pRadius < 380) {
      this.pWaveRing.position.set(epiX, yLevel, epiZ);
      this.pWaveRing.scale.setScalar(pRadius);
      this.pWaveRing.material.opacity = Math.max(0, 0.72 * (1 - pRadius / 380));
    } else {
      this.pWaveRing.material.opacity = 0;
    }

    // Onda S (frente destructivo principal)
    const sRadius = snapshot.sWaveRadiusNorm * 135;
    if (sRadius > 1 && sRadius < 380) {
      this.sWaveRing.position.set(epiX, yLevel + 0.3, epiZ);
      this.sWaveRing.scale.setScalar(sRadius);
      this.sWaveRing.material.opacity = Math.max(0, 0.85 * (1 - sRadius / 380));

      const s2Radius = Math.max(1, sRadius - 18);
      this.sWaveRing2.position.set(epiX, yLevel + 0.2, epiZ);
      this.sWaveRing2.scale.setScalar(s2Radius);
      this.sWaveRing2.material.opacity = Math.max(0, 0.55 * (1 - s2Radius / 360));
    } else {
      this.sWaveRing.material.opacity = 0;
      this.sWaveRing2.material.opacity = 0;
    }
  }

  updateBuildings(dt, engine, snapshot) {
    if (!this.buildings) return;

    // Apagón eléctrico urbano por daño en red (espectacular en modo Noche / Atardecer)
    const theme = TIME_THEMES[this.timeOfDay] || TIME_THEMES.day;
    const flicker =
      snapshot.active && snapshot.accel.mag > 0.22
        ? 0.55 + Math.random() * 0.45
        : 1.0;
    const gridPower = Math.max(0.08, 1 - snapshot.blackoutFactor) * flicker;
    for (const mat of this.buildingMaterials) {
      mat.emissiveIntensity = theme.windowEmissive * gridPower;
    }

    if (!snapshot.active || dt <= 0) return;

    const ax = snapshot.accel.x;
    const ay = snapshot.accel.y;
    const mag = snapshot.accel.mag;

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];

      // 1. Oscilación sísmica proporcional a la altura y frecuencia natural
      const flex = Math.min(0.18, b.height * 0.0055);
      const targetSwayX = ax * flex * Math.sin(this.elapsedTime * b.naturalFreq + i);
      const targetSwayZ = ay * flex * Math.cos(this.elapsedTime * b.naturalFreq + i * 0.7);
      b.swayX += (targetSwayX - b.swayX) * Math.min(1, dt * 10);
      b.swayZ += (targetSwayZ - b.swayZ) * Math.min(1, dt * 10);

      // 2. Acumulación de daño sísmico
      if (mag > 0.2) {
        b.damage = Math.min(1, b.damage + dt * (mag - 0.18) * 0.12 * b.vulnerability);
      }

      // 3. Fuerza hidrodinámica del tsunami si el agua golpea la base del edificio
      if (snapshot.tsunamiActive) {
        const coastOff = getCoastlineX(this.city.archetype, b.z);
        const waterM = engine.evaluateTsunamiProfileAtX(b.x - coastOff);
        const floodDepth = waterM - b.elevM;
        if (floodDepth > 1.8) {
          b.damage = Math.min(1, b.damage + dt * (floodDepth * 0.045) * b.vulnerability);
          b.swayX += Math.min(0.16, floodDepth * 0.012);
        }
      }

      // 4. Colapso parcial o total en edificios gravemente dañados
      if (b.damage > 0.68 && !b.collapsed) {
        b.collapsed = true;
        if (!b.dustSpawned) {
          b.dustSpawned = true;
          this.spawnDustBurst(b.x, b.baseY + 2, b.z, 5);
        }
      }

      if (b.collapsed) {
        const sinkTarget = b.baseY - b.height * 0.42;
        b.group.position.y += (sinkTarget - b.group.position.y) * Math.min(1, dt * 3.2);
        b.group.rotation.z = THREE.MathUtils.lerp(b.group.rotation.z, b.tiltDirX * 0.24, Math.min(1, dt * 3));
        b.group.rotation.x = THREE.MathUtils.lerp(b.group.rotation.x, b.tiltDirZ * 0.22, Math.min(1, dt * 3));
      } else {
        b.group.rotation.z = b.swayX + b.damage * b.tiltDirX * 0.09;
        b.group.rotation.x = b.swayZ + b.damage * b.tiltDirZ * 0.09;
      }
    }
  }

  updateVehicles(dt, engine, snapshot) {
    if (!this.vehicles || this.vehicles.length === 0 || dt <= 0) return;

    for (const v of this.vehicles) {
      if (v.swept) {
        v.mesh.position.x += v.vx * dt;
        v.mesh.position.z += v.vz * dt;
        const coastOff = getCoastlineX('costa-verde', v.mesh.position.z);
        const waterM = engine.evaluateTsunamiProfileAtX(v.mesh.position.x - coastOff);
        const groundY = getTerrainY('costa-verde', v.mesh.position.x, v.mesh.position.z);
        v.mesh.position.y = Math.max(groundY + 0.3, waterM * HEIGHT_SCALE - 0.15);
        v.mesh.rotation.y += dt * 1.4;
        v.mesh.rotation.z = Math.sin(this.elapsedTime * 5 + v.z) * 0.35;
        continue;
      }

      // Frenado de emergencia si hay sacudida fuerte
      const slowFactor = snapshot.active && snapshot.accel.mag > 0.12 ? 0.18 : 1.0;
      v.z += v.speed * slowFactor * dt;
      if (v.z > 148) v.z = -148;
      if (v.z < -148) v.z = 148;

      const cx = getCoastlineX('costa-verde', v.z) + 15.5 + v.lane * 2.2;
      const cy = getTerrainY('costa-verde', cx, v.z);
      v.mesh.position.set(cx, cy, v.z);

      // ¿El tsunami arrastra el vehículo?
      if (snapshot.tsunamiActive) {
        const waterM = engine.evaluateTsunamiProfileAtX(15.5);
        if (waterM > 4.2) {
          v.swept = true;
          v.vx = 5 + Math.random() * 6;
          v.vz = (Math.random() - 0.5) * 8;
        }
      }
    }
  }

  spawnDustBurst(x, y, z, count) {
    let spawned = 0;
    for (let i = 0; i < this.dustCount && spawned < count; i++) {
      const p = this.dustState[i];
      if (!p.active) {
        p.active = true;
        p.x = x + (Math.random() - 0.5) * 4;
        p.y = y + Math.random() * 2;
        p.z = z + (Math.random() - 0.5) * 4;
        p.vx = (Math.random() - 0.5) * 3.5;
        p.vy = 2.5 + Math.random() * 4.5;
        p.vz = (Math.random() - 0.5) * 3.5;
        p.life = 2.5 + Math.random() * 2.5;
        spawned++;
      }
    }
  }

  updateParticles(dt, engine, snapshot) {
    if (dt <= 0) return;

    // A. Derrumbes en acantilados (rocas rodando hacia el Circuito de Playas)
    if (snapshot.active && snapshot.landslideIntensity > 0.08 && this.city.hasLandslides) {
      const spawns = Math.ceil(snapshot.landslideIntensity * 4);
      let s = 0;
      for (let i = 0; i < this.rockCount && s < spawns; i++) {
        const r = this.rocks[i];
        if (!r.active) {
          const rz = (Math.random() - 0.5) * 260;
          const coastX = getCoastlineX(this.city.archetype, rz);
          const rx = coastX + (this.city.archetype === 'costa-verde' ? 30 + Math.random() * 8 : 35 + Math.random() * 20);
          r.active = true;
          r.x = rx;
          r.z = rz;
          r.y = getTerrainY(this.city.archetype, rx, rz) + 1.5;
          r.vx = -(4.5 + Math.random() * 6.5); // Caen hacia la autopista/playa
          r.vy = -1.0;
          r.vz = (Math.random() - 0.5) * 3.0;
          r.scale = 0.55 + Math.random() * 1.1;
          r.life = 3.2 + Math.random() * 2.2;
          s++;

          if (Math.random() < 0.45) {
            this.spawnDustBurst(rx, r.y, rz, 1);
          }
        }
      }
    }

    let rocksDirty = false;
    for (let i = 0; i < this.rockCount; i++) {
      const r = this.rocks[i];
      if (!r.active) continue;
      rocksDirty = true;
      r.life -= dt;
      r.vy -= 18 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;

      const groundY = getTerrainY(this.city.archetype, r.x, r.z);
      if (r.y < groundY + 0.35) {
        r.y = groundY + 0.35;
        r.vy = Math.abs(r.vy) * 0.25;
        r.vx *= 0.86;
      }

      if (r.life <= 0) {
        r.active = false;
        this.dummyObj.position.set(0, -100, 0);
        this.dummyObj.scale.set(0.001, 0.001, 0.001);
      } else {
        this.dummyObj.position.set(r.x, r.y, r.z);
        this.dummyObj.rotation.set(r.life * 4, r.life * 3, 0);
        this.dummyObj.scale.setScalar(r.scale);
      }
      this.dummyObj.updateMatrix();
      this.rockMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (rocksDirty) this.rockMesh.instanceMatrix.needsUpdate = true;

    // B. Polvo y humo estructural
    let dustDirty = false;
    for (let i = 0; i < this.dustCount; i++) {
      const p = this.dustState[i];
      if (!p.active) continue;
      dustDirty = true;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy *= 0.96;

      if (p.life <= 0) {
        p.active = false;
        this.dustPositions[i * 3 + 1] = -999;
      } else {
        this.dustPositions[i * 3] = p.x;
        this.dustPositions[i * 3 + 1] = p.y;
        this.dustPositions[i * 3 + 2] = p.z;
      }
    }
    if (dustDirty) this.dustPoints.geometry.attributes.position.needsUpdate = true;

    // C. Rocío de impacto del tsunami rompiendo contra la costa / acantilados
    if (
      snapshot.active &&
      snapshot.tsunamiActive &&
      (snapshot.tsunamiPhase === 'impacto' || snapshot.tsunamiPhase === 'oleada2') &&
      snapshot.currentSeaLevelM > 2.2
    ) {
      const burst = Math.min(10, Math.ceil(snapshot.currentSeaLevelM * 0.65));
      let spawned = 0;
      for (let i = 0; i < this.sprayCount && spawned < burst; i++) {
        const p = this.sprayState[i];
        if (!p.active) {
          const sz = (Math.random() - 0.5) * 280;
          const coastX = getCoastlineX(this.city.archetype, sz);
          const impactX = coastX + (this.city.hasCliffs ? 16 + Math.random() * 12 : 4 + Math.random() * 38);
          p.active = true;
          p.x = impactX;
          p.z = sz;
          p.y = Math.max(2, snapshot.currentSeaLevelM * HEIGHT_SCALE);
          p.vx = 4 + Math.random() * 9;
          p.vy = 6 + Math.random() * (snapshot.currentSeaLevelM * 0.85);
          p.vz = (Math.random() - 0.5) * 6;
          p.life = 1.2 + Math.random() * 1.4;
          spawned++;
        }
      }
    }

    let sprayDirty = false;
    for (let i = 0; i < this.sprayCount; i++) {
      const p = this.sprayState[i];
      if (!p.active) continue;
      sprayDirty = true;
      p.life -= dt;
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      if (p.life <= 0 || p.y < 0) {
        p.active = false;
        this.sprayPositions[i * 3 + 1] = -999;
      } else {
        this.sprayPositions[i * 3] = p.x;
        this.sprayPositions[i * 3 + 1] = p.y;
        this.sprayPositions[i * 3 + 2] = p.z;
      }
    }
    if (sprayDirty) this.sprayPoints.geometry.attributes.position.needsUpdate = true;
  }

  handleResize() {
    if (!this.container) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
