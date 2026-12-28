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
 * Procedural PBR 3D quadcopter drone in matte carbon, machined aluminum,
 * and aviation safety orange, facing -Z in local coordinates.
 */
export function createDroneRig(): DroneRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x262d36,
    metalness: 0.45,
    roughness: 0.42,
  });
  const aluminumMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    metalness: 0.72,
    roughness: 0.28,
  });
  const safetyOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xd64515,
    metalness: 0.2,
    roughness: 0.36,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f26,
    metalness: 0.65,
    roughness: 0.45,
  });
  const statusMat = new THREE.MeshStandardMaterial({
    color: 0xd64515,
    emissive: 0xd64515,
    emissiveIntensity: 0.65,
    roughness: 0.25,
  });
  const opticMat = new THREE.MeshStandardMaterial({
    color: 0x1e5aa8,
    emissive: 0x2563eb,
    emissiveIntensity: 0.9,
    metalness: 0.85,
    roughness: 0.12,
  });
  const rearLedMat = new THREE.MeshStandardMaterial({
    color: 0xc42828,
    emissive: 0xc42828,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });

  // 1. Central Chassis Core
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.12, 8), carbonMat);
  core.castShadow = true;
  core.receiveShadow = true;
  body.add(core);

  // Upper Machined Aluminum Cowling Canopy
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 0.08, 8), aluminumMat);
  canopy.position.y = 0.08;
  canopy.castShadow = true;
  body.add(canopy);

  // Top Status Telemetry Crest Bar
  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.22), statusMat);
  crest.position.set(0, 0.125, -0.01);
  body.add(crest);

  // Side Trim Plates in Safety Orange
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.072, 0.24), safetyOrangeMat);
    plate.position.set(side * 0.23, 0.01, 0);
    body.add(plate);
  }

  // 2. Front Gimbal Camera Pod (clear forward orientation indicator along -Z)
  const gimbalMount = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.12), darkMetalMat);
  gimbalMount.position.set(0, -0.02, -0.25);
  gimbalMount.castShadow = true;
  body.add(gimbalMount);

  const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.054, 0.06, 16), aluminumMat);
  lensRing.rotation.x = Math.PI / 2;
  lensRing.position.set(0, -0.02, -0.31);
  body.add(lensRing);

  const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 16), opticMat);
  lensGlass.rotation.x = Math.PI / 2;
  lensGlass.position.set(0, -0.02, -0.335);
  body.add(lensGlass);

  // Crisp Forward Guidance Chevron / Light Cone
  const coneGeo = new THREE.ConeGeometry(0.22, 0.68, 20, 1, true);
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

  // 3. Four Diagonal Arms, Motor Bells, Shrouds & Counter-Rotating Rotors
  const armConfigs = [
    { x: -1, z: -1, front: true, dir: 1 },
    { x: 1, z: -1, front: true, dir: -1 },
    { x: -1, z: 1, front: false, dir: -1 },
    { x: 1, z: 1, front: false, dir: 1 },
  ];

  const rotors: THREE.Group[] = [];
  const blurDiscs: THREE.Mesh[] = [];

  const bladeGeo = new THREE.BoxGeometry(0.32, 0.012, 0.038);
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x1e242c,
    metalness: 0.4,
    roughness: 0.4,
  });
  const blurGeo = new THREE.CircleGeometry(0.18, 24);
  blurGeo.rotateX(-Math.PI / 2);

  for (const cfg of armConfigs) {
    const px = cfg.x * 0.38;
    const pz = cfg.z * 0.38;
    const angle = Math.atan2(pz, px);

    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.038, 0.052), carbonMat);
    strut.position.set(px * 0.52, 0.02, pz * 0.52);
    strut.rotation.y = -angle;
    strut.castShadow = true;
    body.add(strut);

    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, 0.09, 14), darkMetalMat);
    motor.position.set(px, 0.035, pz);
    motor.castShadow = true;
    body.add(motor);

    // Front shrouds in aviation orange, rear shrouds in anodized dark metal
    const shroud = new THREE.Mesh(
      new THREE.TorusGeometry(0.205, 0.017, 10, 28),
      cfg.front ? safetyOrangeMat : carbonMat
    );
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(px, 0.075, pz);
    shroud.castShadow = true;
    body.add(shroud);

    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 10, 10),
      cfg.front ? opticMat : rearLedMat
    );
    led.position.set(px + cfg.x * 0.15, 0.075, pz + cfg.z * 0.15);
    body.add(led);

    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(px, 0.088, pz);
    rotorGroup.userData.spinDir = cfg.dir;

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.024, 12), aluminumMat);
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
      color: cfg.front ? 0xd64515 : 0x475569,
      transparent: true,
      opacity: 0.12,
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
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), aluminumMat);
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
    color: 0x1e5aa8,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beamMesh = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.56, 20, 1, true), beamMat);
  beamMesh.position.set(0, -0.34, 0);
  body.add(beamMesh);

  const cargoMount = new THREE.Group();
  cargoMount.position.set(0, -0.27, 0);
  body.add(cargoMount);

  // 6. Soft Ground Contact Shadow
  const shadowGeo = new THREE.CircleGeometry(0.42, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x18202a,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  body.position.y = 0.68;

  const setStatusColor = (hex: number, intensity = 0.8) => {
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
      discMat.opacity = 0.08 + Math.min(0.16, throttle * 0.14);
    }

    const bob = Math.sin(time * 3.0) * 0.024;
    const microRoll = Math.sin(time * 2.1) * 0.015;
    const microPitch = Math.cos(time * 2.5) * 0.012;
    body.userData.hoverOffset = bob;
    body.userData.microRoll = microRoll;
    body.userData.microPitch = microPitch;

    const alt = Math.max(0.2, body.position.y);
    const s = Math.max(0.62, 1.15 - alt * 0.34);
    shadowDisc.scale.set(s, s, s);
    (shadowDisc.material as THREE.MeshBasicMaterial).opacity = Math.max(0.1, 0.28 - alt * 0.1);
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
