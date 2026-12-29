import * as THREE from 'three';
import { WorldThemeMeta } from './themes';
import { getSharedPropTextures } from './textures';

export interface DroneRig {
  root: THREE.Group;
  body: THREE.Group;
  rotors: THREE.Group[];
  blurDiscs: THREE.Mesh[];
  statusMat: THREE.MeshStandardMaterial;
  beamMesh: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  coneMesh: THREE.Mesh;
  cargoMount: THREE.Group;
  shadowDisc: THREE.Mesh;
  setStatusColor: (hex: number, intensity?: number) => void;
  applyTheme: (theme: WorldThemeMeta) => void;
  updateIdle: (dt: number, time: number, throttle: number) => void;
}

/**
 * Procedural PBR 3D quadcopter drone facing -Z in local coordinates,
 * with woven carbon-fiber chassis, brushed titanium canopy, motion-blur rotors,
 * rescue strobe beacons, and twin telemetry antennas.
 */
export function createDroneRig(): DroneRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const sharedTex = getSharedPropTextures();

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x3b4450,
    map: sharedTex.droneCarbon.map,
    bumpMap: sharedTex.droneCarbon.bumpMap,
    bumpScale: 0.018,
    roughnessMap: sharedTex.droneCarbon.roughnessMap,
    metalness: 0.42,
    roughness: 0.65,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xe3e8ef,
    map: sharedTex.droneBrushed.map,
    bumpMap: sharedTex.droneBrushed.bumpMap,
    bumpScale: 0.012,
    roughnessMap: sharedTex.droneBrushed.roughnessMap,
    metalness: 0.58,
    roughness: 0.48,
  });
  const frontShroudMat = new THREE.MeshStandardMaterial({
    color: 0xd64515,
    map: sharedTex.droneBrushed.map,
    roughnessMap: sharedTex.droneBrushed.roughnessMap,
    metalness: 0.3,
    roughness: 0.45,
  });
  const rearShroudMat = new THREE.MeshStandardMaterial({
    color: 0x343c47,
    map: sharedTex.droneCarbon.map,
    bumpMap: sharedTex.droneCarbon.bumpMap,
    bumpScale: 0.012,
    metalness: 0.48,
    roughness: 0.5,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xd64515,
    map: sharedTex.droneBrushed.map,
    metalness: 0.28,
    roughness: 0.38,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x222831,
    map: sharedTex.droneBrushed.map,
    roughnessMap: sharedTex.droneBrushed.roughnessMap,
    metalness: 0.72,
    roughness: 0.42,
  });
  const statusMat = new THREE.MeshStandardMaterial({
    color: 0xd64515,
    emissive: 0xd64515,
    emissiveIntensity: 0.85,
    roughness: 0.22,
  });
  const opticMat = new THREE.MeshStandardMaterial({
    color: 0x1e5aa8,
    emissive: 0x2563eb,
    emissiveIntensity: 1.05,
    metalness: 0.9,
    roughness: 0.08,
  });
  const rearLedMat = new THREE.MeshStandardMaterial({
    color: 0xc42828,
    emissive: 0xc42828,
    emissiveIntensity: 0.95,
    roughness: 0.22,
  });

  // 1. Central Aerodynamic Chassis Core
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.12, 8), carbonMat);
  core.castShadow = true;
  core.receiveShadow = true;
  body.add(core);

  // Sculpted Upper Canopy
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 0.085, 8), canopyMat);
  canopy.position.y = 0.082;
  canopy.castShadow = true;
  body.add(canopy);

  // Top Status Telemetry Crest Bar
  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.034, 0.22), statusMat);
  crest.position.set(0, 0.13, -0.01);
  body.add(crest);

  // Twin Rear Telemetry Antenna Masts
  for (const side of [-1, 1]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.16, 6), darkMetalMat);
    mast.position.set(side * 0.11, 0.14, 0.17);
    mast.rotation.x = 0.26;
    body.add(mast);
  }

  // Side Trim Plates
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.072, 0.24), trimMat);
    plate.position.set(side * 0.23, 0.01, 0);
    body.add(plate);
  }

  // 2. Front Optical Gimbal Camera Pod (facing -Z)
  const gimbalMount = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.12), darkMetalMat);
  gimbalMount.position.set(0, -0.02, -0.25);
  gimbalMount.castShadow = true;
  body.add(gimbalMount);

  const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.054, 0.06, 14), canopyMat);
  lensRing.rotation.x = Math.PI / 2;
  lensRing.position.set(0, -0.02, -0.31);
  body.add(lensRing);

  const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 14), opticMat);
  lensGlass.rotation.x = Math.PI / 2;
  lensGlass.position.set(0, -0.02, -0.335);
  body.add(lensGlass);

  // Forward Guidance Cone
  const coneGeo = new THREE.ConeGeometry(0.22, 0.68, 18, 1, true);
  coneGeo.translate(0, -0.34, 0);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0x1e5aa8,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.position.set(0, -0.02, -0.34);
  body.add(coneMesh);

  // 3. Four Diagonal Arms, Ducted Shrouds & Counter-Rotating Propellers
  const armConfigs = [
    { x: -1, z: -1, front: true, dir: 1 },
    { x: 1, z: -1, front: true, dir: -1 },
    { x: -1, z: 1, front: false, dir: -1 },
    { x: 1, z: 1, front: false, dir: 1 },
  ];

  const rotors: THREE.Group[] = [];
  const blurDiscs: THREE.Mesh[] = [];
  const frontBlurMats: THREE.MeshBasicMaterial[] = [];

  const strutGeo = new THREE.BoxGeometry(0.42, 0.038, 0.052);
  const motorGeo = new THREE.CylinderGeometry(0.058, 0.05, 0.09, 12);
  const shroudGeo = new THREE.TorusGeometry(0.205, 0.017, 8, 22);
  const ledGeo = new THREE.SphereGeometry(0.024, 8, 8);
  const hubGeo = new THREE.CylinderGeometry(0.028, 0.032, 0.024, 10);
  const bladeGeo = new THREE.BoxGeometry(0.32, 0.012, 0.038);
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x1e242c,
    metalness: 0.4,
    roughness: 0.4,
  });
  const blurGeo = new THREE.CircleGeometry(0.18, 18);
  blurGeo.rotateX(-Math.PI / 2);

  for (const cfg of armConfigs) {
    const px = cfg.x * 0.38;
    const pz = cfg.z * 0.38;
    const angle = Math.atan2(pz, px);

    const strut = new THREE.Mesh(strutGeo, carbonMat);
    strut.position.set(px * 0.52, 0.02, pz * 0.52);
    strut.rotation.y = -angle;
    strut.castShadow = true;
    body.add(strut);

    const motor = new THREE.Mesh(motorGeo, darkMetalMat);
    motor.position.set(px, 0.035, pz);
    motor.castShadow = true;
    body.add(motor);

    const shroud = new THREE.Mesh(shroudGeo, cfg.front ? frontShroudMat : rearShroudMat);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(px, 0.075, pz);
    shroud.castShadow = true;
    body.add(shroud);

    const led = new THREE.Mesh(ledGeo, cfg.front ? opticMat : rearLedMat);
    led.position.set(px + cfg.x * 0.15, 0.075, pz + cfg.z * 0.15);
    body.add(led);

    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(px, 0.088, pz);
    rotorGroup.userData.spinDir = cfg.dir;

    const hub = new THREE.Mesh(hubGeo, canopyMat);
    rotorGroup.add(hub);

    const blade1 = new THREE.Mesh(bladeGeo, bladeMat);
    blade1.rotation.x = 0.14 * cfg.dir;
    rotorGroup.add(blade1);

    const blade2 = new THREE.Mesh(bladeGeo, bladeMat);
    blade2.rotation.y = Math.PI / 2;
    blade2.rotation.z = 0.14 * cfg.dir;
    rotorGroup.add(blade2);

    body.add(rotorGroup);
    rotors.push(rotorGroup);

    const blurMat = new THREE.MeshBasicMaterial({
      color: cfg.front ? 0xd64515 : 0x64748b,
      map: sharedTex.rotorBlur,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    if (cfg.front) frontBlurMats.push(blurMat);
    const blur = new THREE.Mesh(blurGeo, blurMat);
    blur.position.set(px, 0.092, pz);
    body.add(blur);
    blurDiscs.push(blur);
  }

  // 4. Twin Industrial Landing Skids
  const runnerGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.44, 8);
  const legGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6);
  for (const side of [-1, 1]) {
    const runner = new THREE.Mesh(runnerGeo, darkMetalMat);
    runner.rotation.x = Math.PI / 2;
    runner.position.set(side * 0.2, -0.18, 0);
    runner.castShadow = true;
    body.add(runner);

    for (const zOff of [-0.12, 0.12]) {
      const leg = new THREE.Mesh(legGeo, canopyMat);
      leg.position.set(side * 0.17, -0.11, zOff);
      leg.rotation.z = side * 0.22;
      body.add(leg);
    }
  }

  // 5. Underbelly Magnetic Cargo Clamp & Tractor Beam
  const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 10), darkMetalMat);
  clamp.position.set(0, -0.08, 0);
  body.add(clamp);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x1e5aa8,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beamMesh = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.56, 16, 1, true), beamMat);
  beamMesh.position.set(0, -0.34, 0);
  body.add(beamMesh);

  const cargoMount = new THREE.Group();
  cargoMount.position.set(0, -0.27, 0);
  body.add(cargoMount);

  // 6. Feathered Ground Contact Shadow Disc & Reactive Downwash Airflow Ring
  const shadowGeo = new THREE.PlaneGeometry(0.98, 0.98);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: sharedTex.softShadow,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  const downwashGeo = new THREE.RingGeometry(0.28, 0.44, 24);
  downwashGeo.rotateX(-Math.PI / 2);
  const downwashMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const downwashRing = new THREE.Mesh(downwashGeo, downwashMat);
  downwashRing.position.y = 0.022;
  root.add(downwashRing);

  body.position.y = 0.68;

  let strobeMode = false;

  const setStatusColor = (hex: number, intensity = 0.8) => {
    statusMat.color.setHex(hex);
    statusMat.emissive.setHex(hex);
    statusMat.emissiveIntensity = intensity;
  };

  const applyTheme = (theme: WorldThemeMeta) => {
    const l = theme.droneLivery;
    carbonMat.color.setHex(l.chassis);
    canopyMat.color.setHex(l.canopy);
    frontShroudMat.color.setHex(l.frontRing);
    rearShroudMat.color.setHex(l.rearRing);
    trimMat.color.setHex(l.trim);
    opticMat.color.setHex(l.optic);
    opticMat.emissive.setHex(l.optic);
    coneMat.color.setHex(l.optic);
    beamMat.color.setHex(l.optic);
    for (const bm of frontBlurMats) {
      bm.color.setHex(l.frontRing);
    }
    strobeMode = l.strobe;
    setStatusColor(l.trim, 0.75);
  };

  const updateIdle = (dt: number, time: number, throttle: number) => {
    const spinSpeed = 16 + throttle * 20;
    for (let i = 0; i < rotors.length; i++) {
      const r = rotors[i];
      const spinDir = r.userData.spinDir as number;
      r.rotation.y += dt * spinSpeed * spinDir;
      blurDiscs[i].rotation.y += dt * (spinSpeed * 0.45) * spinDir;
      const discMat = blurDiscs[i].material as THREE.MeshBasicMaterial;
      discMat.opacity = 0.24 + Math.min(0.32, throttle * 0.28);
    }

    // Emergency strobe beacon pulse in Rescue theme
    if (strobeMode) {
      const phase = Math.sin(time * 8.5);
      rearLedMat.emissiveIntensity = phase > 0 ? 2.1 : 0.35;
      opticMat.emissiveIntensity = phase <= 0 ? 2.1 : 0.45;
    } else {
      rearLedMat.emissiveIntensity = 0.95;
      opticMat.emissiveIntensity = 1.05;
    }

    const bob = Math.sin(time * 3.0) * 0.024;
    const microRoll = Math.sin(time * 2.1) * 0.015;
    const microPitch = Math.cos(time * 2.5) * 0.012;
    body.userData.hoverOffset = bob;
    body.userData.microRoll = microRoll;
    body.userData.microPitch = microPitch;

    const alt = Math.max(0.2, body.position.y);
    const s = Math.max(0.62, 1.15 - alt * 0.32);
    shadowDisc.scale.set(s, s, s);
    shadowMat.opacity = Math.max(0.22, 0.65 - alt * 0.22);

    // Ground-effect downwash shimmer ring intensifies near the floor & at high thrust
    const groundProximity = Math.max(0, 1.05 - alt * 0.88);
    const dwPulse = (time * (1.8 + throttle * 1.4)) % 1;
    const dwScale = 0.65 + dwPulse * 0.85;
    downwashRing.scale.set(dwScale, 1, dwScale);
    downwashMat.opacity = groundProximity * (1 - dwPulse) * (0.18 + throttle * 0.26);
  };

  return {
    root,
    body,
    rotors,
    blurDiscs,
    statusMat,
    beamMesh,
    beamMat,
    coneMesh,
    cargoMount,
    shadowDisc,
    setStatusColor,
    applyTheme,
    updateIdle,
  };
}
