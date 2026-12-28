import * as THREE from 'three';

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
  updateIdle: (dt: number, time: number, throttle: number) => void;
}

/**
 * Constructs a detailed procedural PBR 3D quadcopter drone model facing -Z in local coordinates.
 */
export function createDroneRig(): DroneRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // PBR Materials
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1e252e,
    metalness: 0.65,
    roughness: 0.34,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xb8c4d0,
    metalness: 0.82,
    roughness: 0.24,
  });
  const accentAmberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.35,
    roughness: 0.3,
    emissive: 0xd97706,
    emissiveIntensity: 0.25,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x11161c,
    metalness: 0.78,
    roughness: 0.42,
  });
  const statusMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const opticMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 2.0,
    metalness: 0.9,
    roughness: 0.1,
  });
  const rearLedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });

  // 1. Central Chassis Core (chamfered octagonal hub)
  const coreGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.12, 8);
  const core = new THREE.Mesh(coreGeo, carbonMat);
  core.castShadow = true;
  core.receiveShadow = true;
  body.add(core);

  // Upper Titanium Cowling Canopy
  const canopyGeo = new THREE.CylinderGeometry(0.16, 0.23, 0.08, 8);
  const canopy = new THREE.Mesh(canopyGeo, titaniumMat);
  canopy.position.y = 0.08;
  canopy.castShadow = true;
  body.add(canopy);

  // Top Status Telemetry Crest Bar
  const crestGeo = new THREE.BoxGeometry(0.11, 0.032, 0.22);
  const crest = new THREE.Mesh(crestGeo, statusMat);
  crest.position.set(0, 0.125, -0.01);
  body.add(crest);

  // Side Battery Trim Plates
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.24), accentAmberMat);
    plate.position.set(side * 0.23, 0.01, 0);
    body.add(plate);
  }

  // 2. Front Gimbal Camera Pod (clearly indicates forward direction -Z)
  const gimbalMount = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.12), darkMetalMat);
  gimbalMount.position.set(0, -0.02, -0.25);
  gimbalMount.castShadow = true;
  body.add(gimbalMount);

  const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.06, 16), titaniumMat);
  lensRing.rotation.x = Math.PI / 2;
  lensRing.position.set(0, -0.02, -0.31);
  body.add(lensRing);

  const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 16), opticMat);
  lensGlass.rotation.x = Math.PI / 2;
  lensGlass.position.set(0, -0.02, -0.335);
  body.add(lensGlass);

  // Forward Subtle Volumetric Guidance Light Cone
  const coneGeo = new THREE.ConeGeometry(0.24, 0.72, 20, 1, true);
  coneGeo.translate(0, -0.36, 0);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.position.set(0, -0.02, -0.34);
  body.add(coneMesh);

  // 3. Four Diagonal Arms, Motor Bells, Shrouds & Spinning Rotors
  const armConfigs = [
    { x: -1, z: -1, front: true, dir: 1 },
    { x: 1, z: -1, front: true, dir: -1 },
    { x: -1, z: 1, front: false, dir: -1 },
    { x: 1, z: 1, front: false, dir: 1 },
  ];

  const rotors: THREE.Group[] = [];
  const blurDiscs: THREE.Mesh[] = [];

  const bladeGeo = new THREE.BoxGeometry(0.32, 0.012, 0.036);
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.5,
    roughness: 0.35,
  });
  const blurGeo = new THREE.CircleGeometry(0.18, 24);
  blurGeo.rotateX(-Math.PI / 2);

  for (const cfg of armConfigs) {
    const px = cfg.x * 0.38;
    const pz = cfg.z * 0.38;
    const angle = Math.atan2(pz, px);

    // Angled carbon strut
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.038, 0.052), carbonMat);
    strut.position.set(px * 0.52, 0.02, pz * 0.52);
    strut.rotation.y = -angle;
    strut.castShadow = true;
    body.add(strut);

    // Motor housing cylinder
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, 0.09, 14), darkMetalMat);
    motor.position.set(px, 0.035, pz);
    motor.castShadow = true;
    body.add(motor);

    // Protective ducted rotor shroud ring
    const shroud = new THREE.Mesh(
      new THREE.TorusGeometry(0.205, 0.016, 10, 28),
      cfg.front ? accentAmberMat : titaniumMat
    );
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(px, 0.075, pz);
    shroud.castShadow = true;
    body.add(shroud);

    // Navigation LED tip on outer rim
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 10, 10),
      cfg.front ? opticMat : rearLedMat
    );
    led.position.set(px + cfg.x * 0.15, 0.075, pz + cfg.z * 0.15);
    body.add(led);

    // Spinning rotor assembly
    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(px, 0.088, pz);
    rotorGroup.userData.spinDir = cfg.dir;

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.024, 12), titaniumMat);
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

    // Motion blur disc
    const blurMat = new THREE.MeshBasicMaterial({
      color: cfg.front ? 0x94d8f8 : 0xcbd5e1,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const blur = new THREE.Mesh(blurGeo, blurMat);
    blur.position.set(px, 0.092, pz);
    body.add(blur);
    blurDiscs.push(blur);
  }

  // 4. Twin Industrial Landing Skids
  for (const side of [-1, 1]) {
    const runner = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.44, 10), darkMetalMat);
    runner.rotation.x = Math.PI / 2;
    runner.position.set(side * 0.2, -0.18, 0);
    runner.castShadow = true;
    body.add(runner);

    for (const zOff of [-0.12, 0.12]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), titaniumMat);
      leg.position.set(side * 0.17, -0.11, zOff);
      leg.rotation.z = side * 0.22;
      body.add(leg);
    }
  }

  // 5. Underbelly Magnetic Cargo Clamp & Tractor Beam
  const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 12), darkMetalMat);
  clamp.position.set(0, -0.08, 0);
  body.add(clamp);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beamMesh = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.56, 20, 1, true), beamMat);
  beamMesh.position.set(0, -0.34, 0);
  body.add(beamMesh);

  const cargoMount = new THREE.Group();
  cargoMount.position.set(0, -0.27, 0);
  body.add(cargoMount);

  // 6. Soft Ground Contact Shadow Ring (stays anchored on ground plane relative to root)
  const shadowGeo = new THREE.CircleGeometry(0.42, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  // Default hover altitude
  body.position.y = 0.68;

  const setStatusColor = (hex: number, intensity = 1.6) => {
    statusMat.color.setHex(hex);
    statusMat.emissive.setHex(hex);
    statusMat.emissiveIntensity = intensity;
  };

  const updateIdle = (dt: number, time: number, throttle: number) => {
    const spinSpeed = 16 + throttle * 20;
    for (let i = 0; i < rotors.length; i++) {
      const r = rotors[i];
      r.rotation.y += dt * spinSpeed * (r.userData.spinDir as number);
      const discMat = blurDiscs[i].material as THREE.MeshBasicMaterial;
      discMat.opacity = 0.14 + Math.min(0.24, throttle * 0.22);
    }

    // Subtle organic hover stabilization micro-bob
    const bob = Math.sin(time * 3.1) * 0.028;
    const microRoll = Math.sin(time * 2.1) * 0.018;
    const microPitch = Math.cos(time * 2.6) * 0.015;
    body.userData.hoverOffset = bob;
    body.userData.microRoll = microRoll;
    body.userData.microPitch = microPitch;

    // Ground shadow breathes inversely with altitude
    const alt = Math.max(0.2, body.position.y);
    const s = Math.max(0.6, 1.18 - alt * 0.38);
    shadowDisc.scale.set(s, s, s);
    (shadowDisc.material as THREE.MeshBasicMaterial).opacity = Math.max(0.15, 0.42 - alt * 0.14);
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
    updateIdle,
  };
}
