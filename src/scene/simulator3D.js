/**
 * Motor 3D WebGL hiperrealista de nueva generación:
 * - Cielo Rayleigh/Mie con disco solar + nubes animadas y horizonte oceánico infinito (sin bordes cuadrados)
 * - Oscilador armónico amortiguado real por edificio (cada rascacielos resuena según su altura y periodo natural)
 * - Licuefacción costera (hundimiento e inclinación progresiva en suelos blandos)
 * - Colapso estructural acelerado por gravedad con polvo volumétrico e incendios/humo urbano
 * - Flotabilidad y arrastre hidrodinámico real en vehículos, contenedores portuarios y embarcaciones
 * - Ruptura animada de la placa tectónica en modo Corte Geológico
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  WORLD_SIZE,
  HEIGHT_SCALE,
  getCoastlineX,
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
    fogDensity: 0.00105,
    sunPos: [-210, 215, 130],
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
    fogDensity: 0.00125,
    sunPos: [-320, 56, 85],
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
    fogDensity: 0.0013,
    sunPos: [-200, 175, -110],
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

    this.textures = {
      glass: createFacadeTextureSet('glass'),
      residential: createFacadeTextureSet('residential'),
    };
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
    this.scene.fog = new THREE.FogExp2(0x99bfd9, 0.00105);

    this.camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight),
      0.8,
      3600,
    );
    this.camera.position.set(165, 118, 215);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.494;
    this.controls.minDistance = 24;
    this.controls.maxDistance = 680;
    this.controls.target.set(26, 18, -12);

    // Domo celeste Rayleigh/Mie + nubes animadas
    this.skyMat = createSkyMaterial();
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(1850, 36, 24), this.skyMat);
    this.scene.add(this.skyDome);

    // Iluminación física con sombras de gran cobertura metropolitana
    this.hemiLight = new THREE.HemisphereLight(0xa5d0f2, 0x5c5042, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.5);
    this.sunLight.position.set(-210, 215, 130);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 40;
    this.sunLight.shadow.camera.far = 920;
    const d = 360;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);
  }

  initSeismicWaveRings() {
    this.waveRingsGroup = new THREE.Group();

    const pGeo = new THREE.RingGeometry(0.93, 1.0, 80);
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

    const sGeo = new THREE.RingGeometry(0.85, 1.0, 80);
    sGeo.rotateX(-Math.PI / 2);
    this.sWaveRing = new THREE.Mesh(
      sGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff4d24,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    this.sWaveRing2 = new THREE.Mesh(
      sGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffa62b,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    this.waveRingsGroup.add(this.pWaveRing, this.sWaveRing, this.sWaveRing2);
    this.scene.add(this.waveRingsGroup);
  }

  initParticleSystems() {
    // 1. Rocas y bloques de derrumbes en acantilados (240 instancias)
    this.rockCount = 240;
    const rockGeo = new THREE.DodecahedronGeometry(0.85, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a6d50, roughness: 0.95 });
    this.rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, this.rockCount);
    this.rockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rocks = Array.from({ length: this.rockCount }, () => ({
      active: false,
      x: 0,
      y: -150,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      scale: 1,
      life: 0,
    }));
    this.scene.add(this.rockMesh);

    // 2. Columnas de polvo de derrumbes y colapso estructural
    this.dustCount = 360;
    const dustGeo = new THREE.BufferGeometry();
    this.dustPositions = new Float32Array(this.dustCount * 3);
    this.dustPositions.fill(-999);
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0xd6c6ae,
        size: 9.5,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      }),
    );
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

    // 3. Incendios urbanos secundarios y humo oscuro en zonas colapsadas
    this.fireCount = 160;
    const fireGeo = new THREE.BufferGeometry();
    this.firePositions = new Float32Array(this.fireCount * 3);
    this.firePositions.fill(-999);
    fireGeo.setAttribute('position', new THREE.BufferAttribute(this.firePositions, 3));
    this.firePoints = new THREE.Points(
      fireGeo,
      new THREE.PointsMaterial({
        color: 0xff6b24,
        size: 5.5,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    this.fireState = Array.from({ length: this.fireCount }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
    }));
    this.scene.add(this.firePoints);

    // 4. Rocío marino explosivo del tsunami al chocar contra acantilados, rompeolas y torres
    this.sprayCount = 520;
    const sprayGeo = new THREE.BufferGeometry();
    this.sprayPositions = new Float32Array(this.sprayCount * 3);
    this.sprayPositions.fill(-999);
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
    this.sprayPoints = new THREE.Points(
      sprayGeo,
      new THREE.PointsMaterial({
        color: 0xf0f8ff,
        size: 6.4,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      }),
    );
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
      this.dummyObj.position.set(0, -200, 0);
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

    for (let i = 0; i < this.fireCount; i++) {
      this.fireState[i].active = false;
      this.firePositions[i * 3 + 1] = -999;
    }
    this.firePoints.geometry.attributes.position.needsUpdate = true;

    for (let i = 0; i < this.sprayCount; i++) {
      this.sprayState[i].active = false;
      this.sprayPositions[i * 3 + 1] = -999;
    }
    this.sprayPoints.geometry.attributes.position.needsUpdate = true;
  }

  loadCity(city) {
    this.city = city;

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

    // 1. Terreno batimétrico de 720×720 u
    const terrainData = buildTerrain(city, this.terrainBumpTex);
    this.terrainMesh = terrainData.mesh;
    this.terrainBaseColors = terrainData.baseColors;
    this.terrainHazardColors = terrainData.hazardColors;
    this.geologicalSkirt = terrainData.skirtGroup;
    this.geologicalSkirt.visible = this.cutawayMode;
    this.cityContainer.add(this.terrainMesh, this.geologicalSkirt);

    // 2. Océano principal de alta resolución (208×208) + Horizonte oceánico infinito (3400×3400)
    const oceanSegs = 208;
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
    const infGeo = new THREE.PlaneGeometry(3400, 3400, 1, 1);
    infGeo.rotateX(-Math.PI / 2);
    this.infOceanMesh = new THREE.Mesh(infGeo, this.infOceanMat);
    this.infOceanMesh.position.y = city.defaultScenario.tideOffsetM * HEIGHT_SCALE - 0.1;
    this.cityContainer.add(this.oceanMesh, this.infOceanMesh);

    // 3. Metrópoli de 1,400–1,800+ edificios, monumentos, tráfico y objetos flotantes
    const env = buildCityEnvironment(city, this.textures);
    this.buildings = env.buildings;
    this.glassMesh = env.glassMesh;
    this.resMesh = env.resMesh;
    this.roofMesh = env.roofMesh;
    this.vehicles = env.vehicles;
    this.floatables = env.floatables;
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

    if (this.buildings && this.glassMesh && this.resMesh && this.roofMesh) {
      const dummy = this.dummyObj;
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        b.uX = 0;
        b.uZ = 0;
        b.vX = 0;
        b.vZ = 0;
        b.liqSink = 0;
        b.damage = 0;
        b.collapsed = false;
        b.collapseY = 0;
        b.collapseVel = 0;
        b.dustSpawned = false;
        b.fireSpawned = false;

        dummy.position.set(b.x, b.baseY, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        if (b.isGlass) this.glassMesh.setMatrixAt(b.instanceIdx, dummy.matrix);
        else this.resMesh.setMatrixAt(b.instanceIdx, dummy.matrix);

        const rh = b.h > 20 ? 1.8 : 0.75;
        dummy.position.set(b.x, b.baseY + b.h, b.z);
        dummy.scale.set(b.w, rh, b.d);
        dummy.updateMatrix();
        this.roofMesh.setMatrixAt(b.roofIdx, dummy.matrix);
      }
      this.glassMesh.instanceMatrix.needsUpdate = true;
      this.resMesh.instanceMatrix.needsUpdate = true;
      this.roofMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.vehicles) {
      for (const v of this.vehicles) {
        v.swept = false;
        v.z = v.initZ;
        v.vx = 0;
        v.vz = 0;
        v.mesh.rotation.set(0, 0, 0);
      }
    }

    if (this.floatables) {
      for (const f of this.floatables) {
        f.x = f.initX;
        f.y = f.initY;
        f.z = f.initZ;
        f.vx = 0;
        f.vz = 0;
        f.floating = f.type === 'boat';
        f.mesh.position.set(f.x, f.y, f.z);
        f.mesh.rotation.set(0, 0, 0);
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
      this.oceanMat.uniforms.uCutawayAlpha.value = flag ? 0.52 : 0.95;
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

    // 1. Perfil hidrodinámico de 128 muestras en el shader GLSL
    const profileArr = this.oceanMat.uniforms.uProfile.value;
    const half = WORLD_SIZE * 0.5;
    for (let i = 0; i < PROFILE_SAMPLES; i++) {
      const worldX = -half + (i / (PROFILE_SAMPLES - 1)) * WORLD_SIZE;
      profileArr[i] = engine.evaluateTsunamiProfileAtX(worldX, 0);
    }
    this.oceanMat.uniforms.uTime.value = this.elapsedTime;
    this.oceanMat.uniforms.uWaveEnergy.value = snapshot.active
      ? Math.min(1.6, 0.25 + Math.abs(snapshot.currentSeaLevelM) * 0.085)
      : 0.22;

    if (this.infOceanMat) {
      this.infOceanMat.uniforms.uTime.value = this.elapsedTime;
      this.infOceanMesh.position.y = engine.params.tideOffsetM * HEIGHT_SCALE - 0.1;
    }

    // 2. Vibración física realista del terreno y cámara (sólida y sin efecto rebote)
    if (snapshot.active && !snapshot.paused && snapshot.accel.mag > 0.008) {
      const shakeScale = 1.65;
      this.worldRoot.position.set(
        snapshot.accel.x * shakeScale,
        snapshot.accel.z * shakeScale * 0.55,
        snapshot.accel.y * shakeScale,
      );
      if (!this.cameraLerp) {
        this.camera.position.x += (Math.random() - 0.5) * snapshot.accel.mag * 0.26;
        this.camera.position.y += (Math.random() - 0.5) * snapshot.accel.mag * 0.18;
      }
    } else {
      this.worldRoot.position.lerp(new THREE.Vector3(0, 0, 0), 0.22);
    }

    // 3. Ondas sísmicas 3D
    this.updateSeismicRings(snapshot);

    // 4. Física estructural rígida y realista + licuefacción costera + colapso selectivo
    this.updateBuildings(simDt, engine, snapshot);

    // 5. Vehículos costeros y objetos flotantes (barcos + contenedores)
    this.updateVehicles(simDt, engine, snapshot);
    this.updateFloatables(simDt, engine, snapshot);

    // 6. Partículas (derrumbes, polvo, incendios, spray de tsunami)
    this.updateParticles(simDt, engine, snapshot);

    // 7. Ruptura animada de la placa de subducción (modo Corte Geológico)
    if (this.geologicalSkirt && this.geologicalSkirt.visible) {
      const hypo = this.geologicalSkirt.getObjectByName('hypocenter');
      if (hypo) {
        const pulse = snapshot.active ? 1 + Math.sin(this.elapsedTime * 11) * 0.42 : 1 + Math.sin(this.elapsedTime * 3) * 0.12;
        hypo.scale.setScalar(pulse);
      }
      const slab = this.geologicalSkirt.getObjectByName('subductionSlab');
      if (slab) {
        const uplift = snapshot.active && snapshot.simTime < 10
          ? Math.sin(Math.min(Math.PI, snapshot.simTime * 0.5)) * (snapshot.derived.seaFloorUpliftM * 0.8)
          : 0;
        slab.position.y = uplift;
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

    const epiX = -225;
    const epiZ = 0;
    const yLevel = Math.max(1.8, snapshot.currentSeaLevelM * HEIGHT_SCALE + 1.1);

    const pRadius = snapshot.pWaveRadiusNorm * 260;
    if (pRadius > 2 && pRadius < 760) {
      this.pWaveRing.position.set(epiX, yLevel, epiZ);
      this.pWaveRing.scale.setScalar(pRadius);
      this.pWaveRing.material.opacity = Math.max(0, 0.72 * (1 - pRadius / 760));
    } else {
      this.pWaveRing.material.opacity = 0;
    }

    const sRadius = snapshot.sWaveRadiusNorm * 260;
    if (sRadius > 2 && sRadius < 760) {
      this.sWaveRing.position.set(epiX, yLevel + 0.4, epiZ);
      this.sWaveRing.scale.setScalar(sRadius);
      this.sWaveRing.material.opacity = Math.max(0, 0.86 * (1 - sRadius / 760));

      const s2Radius = Math.max(2, sRadius - 32);
      this.sWaveRing2.position.set(epiX, yLevel + 0.3, epiZ);
      this.sWaveRing2.scale.setScalar(s2Radius);
      this.sWaveRing2.material.opacity = Math.max(0, 0.56 * (1 - s2Radius / 720));
    } else {
      this.sWaveRing.material.opacity = 0;
      this.sWaveRing2.material.opacity = 0;
    }
  }

  /**
   * Física estructural rígida y realista por edificio:
   * - Oscilación elástica contenida (0.3°–2.0° máx.) sin efecto "gelatina"
   * - Torres modernas antisísmicas resisten mucho mejor que edificaciones vulnerables
   * - Licuefacción localizada solo en rellenos costeros bajos (< 7.5 m)
   * - Colapso vertical controlado con polvo e incendios secundarios selectivos
   */
  updateBuildings(dt, engine, snapshot) {
    if (!this.buildings || !this.glassMesh || !this.resMesh || !this.roofMesh) return;

    const theme = TIME_THEMES[this.timeOfDay] || TIME_THEMES.day;
    const flicker = snapshot.active && snapshot.accel.mag > 0.22 ? 0.55 + Math.random() * 0.45 : 1.0;
    const gridPower = Math.max(0.08, 1 - snapshot.blackoutFactor) * flicker;
    for (const mat of this.buildingMaterials) {
      mat.emissiveIntensity = theme.windowEmissive * gridPower;
    }

    if (!snapshot.active || dt <= 0) return;

    const ax = snapshot.accel.x;
    const ay = snapshot.accel.y;
    const mag = snapshot.accel.mag;
    const liq = snapshot.liquefactionIndex;

    const dummy = this.dummyObj;
    let glassDirty = false;
    let resDirty = false;
    let damagedCount = 0;
    const smooth = Math.min(1, dt * 11);

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];

      // Resistencia estructural: torres modernas antisísmicas soportan mucho mejor que bloques antiguos
      const codeFactor = b.isGlass ? 0.48 : 0.92;
      const effVuln = b.vulnerability * codeFactor;

      // 1. Oscilación elástica rígida (máx ±0.032 rad ≈ ±1.8° incluso en rascacielos durante Mw 9.0)
      if (!b.collapsed) {
        const flex = Math.min(0.032, 0.004 + b.h * 0.0007);
        const freq = Math.max(2.2, 11.5 / Math.sqrt(b.h + 2.5));
        const targetX = Math.max(-0.034, Math.min(0.034, ax * flex * Math.sin(this.elapsedTime * freq + i * 0.7)));
        const targetZ = Math.max(-0.034, Math.min(0.034, ay * flex * Math.cos(this.elapsedTime * freq + i * 0.5)));
        b.uX += (targetX - b.uX) * smooth;
        b.uZ += (targetZ - b.uZ) * smooth;
      } else {
        // Los escombros colapsados no oscilan
        b.uX *= 0.85;
        b.uZ *= 0.85;
      }

      // 2. Daño sísmico realista calibrado por PGA (> 0.30 g)
      if (mag > 0.3) {
        b.damage = Math.min(1, b.damage + dt * (mag - 0.28) * 0.042 * effVuln);
      }

      // 3. Licuefacción localizada en rellenos costeros bajos y saturados (< 7.5 m)
      if (b.elevM < 7.5 && liq > 0.35) {
        const targetSink = Math.min(b.h * 0.14, (liq - 0.35) * 1.9 * effVuln);
        b.liqSink += (targetSink - b.liqSink) * Math.min(1, dt * 0.5);
        b.damage = Math.min(1, b.damage + dt * (liq - 0.35) * 0.025 * effVuln);
      }

      // 4. Fuerza hidrodinámica del tsunami si la ola golpea edificios en zona baja
      if (snapshot.tsunamiActive && b.elevM < 34) {
        const coastOff = getCoastlineX(this.city.archetype, b.z);
        const waterM = engine.evaluateTsunamiProfileAtX(b.x - coastOff, b.z);
        const floodDepth = waterM - b.elevM;
        if (floodDepth > 2.0) {
          b.damage = Math.min(1, b.damage + dt * (floodDepth * 0.042) * effVuln);
        }
      }

      if (b.damage > 0.35) damagedCount++;

      // 5. Colapso selectivo y controlado solo en estructuras severamente dañadas (> 0.78)
      if (b.damage > 0.78 && !b.collapsed) {
        b.collapsed = true;
        if (!b.dustSpawned) {
          b.dustSpawned = true;
          this.spawnDustBurst(b.x, b.baseY + 2.5, b.z, 3);
        }
        if (!b.fireSpawned && Math.random() < 0.18) {
          b.fireSpawned = true;
          this.spawnFireBurst(b.x, b.baseY + 1.5, b.z, 3);
        }
      }

      if (b.collapsed) {
        b.collapseVel += 11.5 * dt;
        const maxSink = b.h * 0.44;
        b.collapseY = Math.min(maxSink, b.collapseY + b.collapseVel * dt);
      }

      const activeMotion = Math.abs(b.uX) > 0.0005 || Math.abs(b.uZ) > 0.0005 || b.damage > 0.02 || b.liqSink > 0.01 || b.collapsed;
      if (activeMotion) {
        const curY = b.baseY - b.liqSink - b.collapseY;
        // Inclinación permanente contenida y creíble (máx ~7° al colapsar, ~2° si está dañado)
        const permTilt = b.collapsed ? 0.11 : b.damage * 0.028 + b.liqSink * 0.018;
        const rotZ = -b.uX + permTilt * b.tiltDirX;
        const rotX = b.uZ + permTilt * b.tiltDirZ;

        dummy.position.set(b.x, curY, b.z);
        dummy.rotation.set(rotX, 0, rotZ);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();

        if (b.isGlass) {
          this.glassMesh.setMatrixAt(b.instanceIdx, dummy.matrix);
          glassDirty = true;
        } else {
          this.resMesh.setMatrixAt(b.instanceIdx, dummy.matrix);
          resDirty = true;
        }

        // Techo / penthouse rígidamente acoplado a la estructura
        const rh = b.h > 20 ? 1.8 : 0.75;
        const topOffX = -Math.sin(rotZ) * b.h;
        const topOffZ = Math.sin(rotX) * b.h;
        const topOffY = Math.cos(Math.max(Math.abs(rotX), Math.abs(rotZ))) * b.h;
        dummy.position.set(b.x + topOffX, curY + topOffY, b.z + topOffZ);
        dummy.scale.set(b.w, rh, b.d);
        dummy.updateMatrix();
        this.roofMesh.setMatrixAt(b.roofIdx, dummy.matrix);
      }
    }

    if (glassDirty) this.glassMesh.instanceMatrix.needsUpdate = true;
    if (resDirty) this.resMesh.instanceMatrix.needsUpdate = true;
    if (glassDirty || resDirty) this.roofMesh.instanceMatrix.needsUpdate = true;

    engine.setDamageRatio(damagedCount / Math.max(1, this.buildings.length));
  }

  updateVehicles(dt, engine, snapshot) {
    if (!this.vehicles || this.vehicles.length === 0 || dt <= 0) return;

    for (const v of this.vehicles) {
      if (v.swept) {
        const coastOff = getCoastlineX('costa-verde', v.mesh.position.z);
        const relX = v.mesh.position.x - coastOff;
        const waterM = engine.evaluateTsunamiProfileAtX(relX, v.mesh.position.z);
        const flowVx = engine.evaluateFlowVelocityAtX(relX);
        const groundY = getTerrainY('costa-verde', v.mesh.position.x, v.mesh.position.z);

        // Arrastre real por corriente (avanza con la ola y retrocede en la resaca!)
        v.vx += (flowVx * 0.75 - v.vx) * Math.min(1, dt * 2.5);
        v.mesh.position.x = Math.min(coastOff + 32, Math.max(-180, v.mesh.position.x + v.vx * dt));
        v.mesh.position.z += v.vz * dt;
        v.mesh.position.y = Math.max(groundY + 0.35, waterM * HEIGHT_SCALE - 0.12);
        v.mesh.rotation.y += dt * (1.2 + Math.abs(v.vx) * 0.08);
        v.mesh.rotation.z = Math.sin(this.elapsedTime * 5 + v.z) * 0.38;
        continue;
      }

      const slowFactor = snapshot.active && snapshot.accel.mag > 0.12 ? 0.14 : 1.0;
      v.z += v.speed * slowFactor * dt;
      if (v.z > 318) v.z = -318;
      if (v.z < -318) v.z = 318;

      const cx = getCoastlineX('costa-verde', v.z) + v.laneOffset;
      const cy = getTerrainY('costa-verde', cx, v.z);
      v.mesh.position.set(cx, cy, v.z);

      if (snapshot.tsunamiActive) {
        const waterM = engine.evaluateTsunamiProfileAtX(v.laneOffset, v.z);
        if (waterM > 4.2) {
          v.swept = true;
          v.vx = 8 + Math.random() * 8;
          v.vz = (Math.random() - 0.5) * 9;
        }
      }
    }
  }

  /**
   * Física de flotabilidad y arrastre hidrodinámico para barcos y contenedores portuarios
   */
  updateFloatables(dt, engine, snapshot) {
    if (!this.floatables || this.floatables.length === 0 || dt <= 0) return;

    for (const f of this.floatables) {
      const coastOff = getCoastlineX(this.city.archetype, f.z);
      const relX = f.x - coastOff;
      const waterM = engine.evaluateTsunamiProfileAtX(relX, f.z);
      const groundY = getTerrainY(this.city.archetype, f.x, f.z);
      const groundM = groundY / HEIGHT_SCALE;
      const depthM = waterM - groundM;

      if (depthM > f.draftM) {
        f.floating = true;
        const flowVx = snapshot.tsunamiActive ? engine.evaluateFlowVelocityAtX(relX) : 0;
        f.vx += (flowVx * (f.type === 'boat' ? 0.85 : 0.65) - f.vx) * Math.min(1, dt * 1.8);
        f.vz += ((Math.sin(this.elapsedTime * 0.8 + f.initZ) * 2.5) - f.vz) * Math.min(1, dt * 0.8);

        f.x = Math.max(-320, Math.min(310, f.x + f.vx * dt));
        f.z = Math.max(-320, Math.min(320, f.z + f.vz * dt));
        f.y = Math.max(groundY + 0.6, waterM * HEIGHT_SCALE + (f.type === 'boat' ? 0.25 : 0.4));

        f.mesh.position.set(f.x, f.y, f.z);
        f.mesh.rotation.z = Math.sin(this.elapsedTime * 3.2 + f.initX) * (snapshot.tsunamiActive ? 0.26 : 0.06);
        f.mesh.rotation.x = Math.cos(this.elapsedTime * 2.7 + f.initZ) * (snapshot.tsunamiActive ? 0.22 : 0.05);
        if (snapshot.tsunamiActive && Math.abs(f.vx) > 2) {
          f.mesh.rotation.y += dt * 0.7;
        }
      } else if (f.floating) {
        // Encallado tras el retiro del agua
        f.vx *= 0.85;
        f.vz *= 0.85;
        f.y = Math.max(groundY + 0.55, f.y - 8 * dt);
        f.mesh.position.set(f.x, f.y, f.z);
      }
    }
  }

  spawnDustBurst(x, y, z, count) {
    let spawned = 0;
    for (let i = 0; i < this.dustCount && spawned < count; i++) {
      const p = this.dustState[i];
      if (!p.active) {
        p.active = true;
        p.x = x + (Math.random() - 0.5) * 6;
        p.y = y + Math.random() * 2.5;
        p.z = z + (Math.random() - 0.5) * 6;
        p.vx = (Math.random() - 0.5) * 4.5;
        p.vy = 3.2 + Math.random() * 5.8;
        p.vz = (Math.random() - 0.5) * 4.5;
        p.life = 2.8 + Math.random() * 2.8;
        spawned++;
      }
    }
  }

  spawnFireBurst(x, y, z, count) {
    let spawned = 0;
    for (let i = 0; i < this.fireCount && spawned < count; i++) {
      const p = this.fireState[i];
      if (!p.active) {
        p.active = true;
        p.x = x + (Math.random() - 0.5) * 4;
        p.y = y + Math.random() * 1.5;
        p.z = z + (Math.random() - 0.5) * 4;
        p.vx = (Math.random() - 0.5) * 1.8;
        p.vy = 2.8 + Math.random() * 4.2;
        p.vz = (Math.random() - 0.5) * 1.8;
        p.life = 4.0 + Math.random() * 4.0;
        spawned++;
      }
    }
  }

  updateParticles(dt, _engine, snapshot) {
    if (dt <= 0) return;

    // A. Derrumbes masivos en acantilados (Costa Verde, Valparaíso, Acapulco, etc.)
    if (snapshot.active && snapshot.landslideIntensity > 0.08 && this.city.hasLandslides) {
      const spawns = Math.ceil(snapshot.landslideIntensity * 6);
      let s = 0;
      for (let i = 0; i < this.rockCount && s < spawns; i++) {
        const r = this.rocks[i];
        if (!r.active) {
          const rz = (Math.random() - 0.5) * 560;
          const coastX = getCoastlineX(this.city.archetype, rz);
          const rx = coastX + (this.city.archetype === 'costa-verde' ? 36 + Math.random() * 11 : 48 + Math.random() * 30);
          r.active = true;
          r.x = rx;
          r.z = rz;
          r.y = getTerrainY(this.city.archetype, rx, rz) + 2.0;
          r.vx = -(6.0 + Math.random() * 8.5);
          r.vy = -1.2;
          r.vz = (Math.random() - 0.5) * 3.8;
          r.scale = 0.65 + Math.random() * 1.35;
          r.life = 3.5 + Math.random() * 2.5;
          s++;
          if (Math.random() < 0.4) this.spawnDustBurst(rx, r.y, rz, 1);
        }
      }
    }

    let rocksDirty = false;
    for (let i = 0; i < this.rockCount; i++) {
      const r = this.rocks[i];
      if (!r.active) continue;
      rocksDirty = true;
      r.life -= dt;
      r.vy -= 20 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;

      const groundY = getTerrainY(this.city.archetype, r.x, r.z);
      if (r.y < groundY + 0.45) {
        r.y = groundY + 0.45;
        r.vy = Math.abs(r.vy) * 0.28;
        r.vx *= 0.85;
      }

      if (r.life <= 0) {
        r.active = false;
        this.dummyObj.position.set(0, -200, 0);
        this.dummyObj.scale.set(0.001, 0.001, 0.001);
      } else {
        this.dummyObj.position.set(r.x, r.y, r.z);
        this.dummyObj.rotation.set(r.life * 4.5, r.life * 3.2, 0);
        this.dummyObj.scale.setScalar(r.scale);
      }
      this.dummyObj.updateMatrix();
      this.rockMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (rocksDirty) this.rockMesh.instanceMatrix.needsUpdate = true;

    // B. Polvo estructural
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

    // C. Incendios secundarios
    let fireDirty = false;
    for (let i = 0; i < this.fireCount; i++) {
      const p = this.fireState[i];
      if (!p.active) continue;
      fireDirty = true;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.life <= 0) {
        p.active = false;
        this.firePositions[i * 3 + 1] = -999;
      } else {
        this.firePositions[i * 3] = p.x;
        this.firePositions[i * 3 + 1] = p.y;
        this.firePositions[i * 3 + 2] = p.z;
      }
    }
    if (fireDirty) this.firePoints.geometry.attributes.position.needsUpdate = true;

    // D. Rocío masivo del tsunami rompiendo contra acantilados / rompeolas / torres
    if (
      snapshot.active &&
      snapshot.tsunamiActive &&
      (snapshot.tsunamiPhase === 'impacto' || snapshot.tsunamiPhase === 'oleada2') &&
      snapshot.currentSeaLevelM > 2.0
    ) {
      const burst = Math.min(18, Math.ceil(snapshot.currentSeaLevelM * 0.95));
      let spawned = 0;
      for (let i = 0; i < this.sprayCount && spawned < burst; i++) {
        const p = this.sprayState[i];
        if (!p.active) {
          const sz = (Math.random() - 0.5) * 600;
          const coastX = getCoastlineX(this.city.archetype, sz);
          const impactX = coastX + (this.city.hasCliffs ? 22 + Math.random() * 14 : 8 + Math.random() * 65);
          p.active = true;
          p.x = impactX;
          p.z = sz;
          p.y = Math.max(2.5, snapshot.currentSeaLevelM * HEIGHT_SCALE);
          p.vx = 5 + Math.random() * 12;
          p.vy = 8 + Math.random() * (snapshot.currentSeaLevelM * 1.05);
          p.vz = (Math.random() - 0.5) * 8;
          p.life = 1.4 + Math.random() * 1.6;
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
      p.vy -= 15 * dt;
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
