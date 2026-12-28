import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Direction, LevelDef, SimEvent, WorldSnapshot } from '../types';
import { charToTile, posKey } from '../engine/simulator';
import { createDroneRig, DroneRig } from './DroneModel';

const TILE_SIZE = 1.25;

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
  scaleSpeed: number;
}

interface ExpandingRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
  riseSpeed: number;
}

interface LaserVisual {
  id: string;
  beamCore: THREE.Mesh;
  beamGlow: THREE.Mesh;
  emitters: THREE.Mesh[];
  emitterMats: THREE.MeshStandardMaterial[];
}

interface GateVisual {
  key: string;
  barrierGroup: THREE.Group;
  targetY: number;
}

interface SwitchVisual {
  key: string;
  buttonMesh: THREE.Mesh;
  buttonMat: THREE.MeshStandardMaterial;
}

interface PackageVisual {
  id: string;
  group: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  baseColor: number;
}

export interface SceneCallbacks {
  onEventStart?: (event: SimEvent, index: number, total: number) => void;
  onSnapshot?: (snapshot: WorldSnapshot) => void;
  onPlaybackEnd?: (completedAll: boolean) => void;
}

function dirToYaw(dir: Direction): number {
  // Local drone faces -Z (North = 0). East (+X) = -PI/2, South (+Z) = PI, West (-X) = +PI/2
  switch (dir) {
    case 0:
      return 0;
    case 1:
      return -Math.PI / 2;
    case 2:
      return Math.PI;
    case 3:
      return Math.PI / 2;
  }
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export class DroneScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private resizeObserver: ResizeObserver;
  private rafId = 0;
  private clock = new THREE.Clock();
  private elapsed = 0;

  private arenaGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private trailGroup = new THREE.Group();

  private drone: DroneRig;
  private level: LevelDef | null = null;
  private offsetX = 0;
  private offsetZ = 0;

  // Dynamic visual references
  private packageMap = new Map<string, PackageVisual>();
  private laserMap = new Map<string, LaserVisual>();
  private gateMap = new Map<string, GateVisual>();
  private switchMap = new Map<string, SwitchVisual>();
  private fogMap = new Map<string, THREE.Mesh>();
  private goalRings: THREE.Mesh[] = [];
  private chargerRings: THREE.Mesh[] = [];
  private dropzoneMarkers: THREE.Mesh[] = [];

  // Particle systems
  private particles: Particle[] = [];
  private rings: ExpandingRing[] = [];
  private sparkGeo = new THREE.OctahedronGeometry(0.045, 0);

  // Camera home & shake state
  private homeCamPos = new THREE.Vector3(0, 8, 8);
  private homeTarget = new THREE.Vector3(0, 0.2, 0);
  private cameraResetAnim: {
    t: number;
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
  } | null = null;
  private shakeIntensity = 0;

  // Playback timeline state
  private callbacks: SceneCallbacks;
  private events: SimEvent[] = [];
  private eventIdx = -1;
  private activeEvent: SimEvent | null = null;
  private eventElapsed = 0;
  private eventDuration = 0.42;
  private isPlaying = false;
  private stepOnceMode = false;
  private speed = 1;

  // Smooth drone animation interpolation state
  private animStartPos = new THREE.Vector3();
  private animEndPos = new THREE.Vector3();
  private animStartYaw = 0;
  private animEndYaw = 0;
  private currentYaw = 0;
  private currentThrottle = 0.2;
  private victoryMode = false;
  private carriedPackageId: string | null = null;

  constructor(container: HTMLElement, callbacks: SceneCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1016);
    this.scene.fog = new THREE.FogExp2(0x0b1016, 0.024);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    container.appendChild(this.renderer.domElement);

    // Procedural Studio Environment Map for metallic PBR reflections
    this.setupEnvironment();
    this.setupLights();

    this.scene.add(this.arenaGroup);
    this.scene.add(this.trailGroup);
    this.scene.add(this.fxGroup);

    // Build Hero 3D Drone
    this.drone = createDroneRig();
    this.scene.add(this.drone.root);

    // Constrained OrbitControls — rotates smoothly around vertical axis, NOT full 360°
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    // Constrained arc around the Y axis (~150 deg sweep: -75° to +75°)
    this.controls.minAzimuthAngle = -Math.PI * 0.42;
    this.controls.maxAzimuthAngle = Math.PI * 0.42;
    // Constrained vertical pitch so camera never goes flat or underneath the platform
    this.controls.minPolarAngle = Math.PI * 0.15;
    this.controls.maxPolarAngle = Math.PI * 0.43;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 18;

    // Cancel camera reset animation if user grabs viewport
    this.controls.addEventListener('start', () => {
      this.cameraResetAnim = null;
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private setupEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x131b24);

    const light1 = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide })
    );
    light1.position.set(0, 10, 4);
    light1.rotation.x = Math.PI / 2;
    envScene.add(light1);

    const light2 = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 6),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
    );
    light2.position.set(-10, 4, 6);
    light2.lookAt(0, 0, 0);
    envScene.add(light2);

    const light3 = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 6),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    light3.position.set(10, 5, -6);
    light3.lookAt(0, 0, 0);
    envScene.add(light3);

    const envRT = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = envRT.texture;
    pmrem.dispose();
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x162030, 1.05);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff7ed, 2.25);
    key.position.set(8, 16, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 38;
    const d = 12;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rim.position.set(-9, 8, -8);
    this.scene.add(rim);

    const warmFill = new THREE.PointLight(0xf59e0b, 1.1, 24);
    warmFill.position.set(-5, 5, 6);
    this.scene.add(warmFill);
  }

  private gridToWorld(gx: number, gy: number): THREE.Vector3 {
    return new THREE.Vector3(gx * TILE_SIZE - this.offsetX, 0, gy * TILE_SIZE - this.offsetZ);
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
    }
  }

  loadLevel(level: LevelDef, initialSnapshot: WorldSnapshot): void {
    this.level = level;
    this.stopPlayback();
    this.clearGroup(this.arenaGroup);
    this.clearGroup(this.trailGroup);
    this.clearGroup(this.fxGroup);
    this.clearGroup(this.drone.cargoMount);

    this.packageMap.clear();
    this.laserMap.clear();
    this.gateMap.clear();
    this.switchMap.clear();
    this.fogMap.clear();
    this.goalRings = [];
    this.chargerRings = [];
    this.dropzoneMarkers = [];
    this.particles = [];
    this.rings = [];
    this.carriedPackageId = null;
    this.victoryMode = false;

    this.offsetX = ((level.width - 1) * TILE_SIZE) / 2;
    this.offsetZ = ((level.height - 1) * TILE_SIZE) / 2;

    // 1. Heavy Architectural Foundation Plinth
    const boardW = level.width * TILE_SIZE + 0.55;
    const boardD = level.height * TILE_SIZE + 0.55;
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(boardW, 0.42, boardD),
      new THREE.MeshStandardMaterial({
        color: 0x131a24,
        metalness: 0.72,
        roughness: 0.4,
      })
    );
    plinth.position.y = -0.22;
    plinth.receiveShadow = true;
    this.arenaGroup.add(plinth);

    // Subtle metallic edge bevel frame around plinth
    const trimFrame = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + 0.08, 0.06, boardD + 0.08),
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.85,
        roughness: 0.25,
      })
    );
    trimFrame.position.y = -0.02;
    this.arenaGroup.add(trimFrame);

    // Shared Tile Geometries & Materials
    const tileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.06, 0.08, TILE_SIZE - 0.06);
    const floorMatA = new THREE.MeshStandardMaterial({
      color: 0x1f2a37,
      metalness: 0.38,
      roughness: 0.54,
    });
    const floorMatB = new THREE.MeshStandardMaterial({
      color: 0x263344,
      metalness: 0.38,
      roughness: 0.52,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.62,
      roughness: 0.34,
    });
    const wallCapMat = new THREE.MeshStandardMaterial({
      color: 0x4b5c72,
      metalness: 0.78,
      roughness: 0.26,
    });

    // 2. Build Grid Tiles
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const ch = level.grid[y][x];
        const tileType = charToTile(ch);
        const pos = this.gridToWorld(x, y);

        const tileMesh = new THREE.Mesh(tileGeo, (x + y) % 2 === 0 ? floorMatA : floorMatB);
        tileMesh.position.set(pos.x, -0.04, pos.z);
        tileMesh.receiveShadow = true;
        this.arenaGroup.add(tileMesh);

        if (tileType === 'wall') {
          this.buildWallProp(pos.x, pos.z, wallMat, wallCapMat);
        } else if (tileType === 'goal') {
          this.buildGoalProp(pos.x, pos.z);
        } else if (tileType === 'dropzone') {
          this.buildDropzoneProp(pos.x, pos.z);
        } else if (tileType === 'charger') {
          this.buildChargerProp(pos.x, pos.z);
        } else if (tileType === 'switch') {
          this.buildSwitchProp(x, y, pos.x, pos.z);
        } else if (tileType === 'gate') {
          this.buildGateProp(x, y, pos.x, pos.z);
        }

        // Fog-of-war shroud cube
        if (level.fogOfWar) {
          const fogMesh = new THREE.Mesh(
            new THREE.BoxGeometry(TILE_SIZE + 0.02, 1.35, TILE_SIZE + 0.02),
            new THREE.MeshStandardMaterial({
              color: 0x0e1520,
              roughness: 0.9,
              metalness: 0.1,
              transparent: true,
              opacity: 0.94,
            })
          );
          fogMesh.position.set(pos.x, 0.68, pos.z);
          this.arenaGroup.add(fogMesh);
          this.fogMap.set(posKey(x, y), fogMesh);
        }
      }
    }

    // 3. Build Switch-to-Gate Glowing Floor Conduits
    for (const link of level.links ?? []) {
      const p1 = this.gridToWorld(link.switchPos.x, link.switchPos.y);
      const p2 = this.gridToWorld(link.gatePos.x, link.gatePos.y);
      const pts = [
        new THREE.Vector3(p1.x, 0.018, p1.z),
        new THREE.Vector3(p1.x, 0.018, p2.z),
        new THREE.Vector3(p2.x, 0.018, p2.z),
      ];
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, 0.025, 6, false),
        new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xd97706,
          emissiveIntensity: 0.8,
        })
      );
      this.arenaGroup.add(tube);
    }

    // 4. Build Lasers
    for (const laser of level.lasers ?? []) {
      this.buildLaserProp(laser.id, laser.x, laser.y, laser.axis);
    }

    // 5. Build Packages
    for (const pkg of level.packages ?? []) {
      this.buildPackageProp(pkg.id, pkg.x, pkg.y, pkg.color);
    }

    // 6. Position Camera & Controls cleanly for this board's size
    const maxDim = Math.max(level.width, level.height);
    const dist = Math.max(6.8, maxDim * 1.32);
    this.homeTarget.set(0, 0.2, 0);
    this.homeCamPos.set(dist * 0.16, dist * 1.0, dist * 0.78);
    this.controls.minDistance = Math.max(3.8, dist * 0.42);
    this.controls.maxDistance = dist * 1.85;
    this.camera.position.copy(this.homeCamPos);
    this.controls.target.copy(this.homeTarget);
    this.controls.update();

    // 7. Apply Initial Snapshot immediately
    this.applySnapshotImmediate(initialSnapshot);
  }

  private buildWallProp(
    wx: number,
    wz: number,
    wallMat: THREE.Material,
    capMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.56, 1.1), wallMat);
    mainBlock.position.y = 0.28;
    mainBlock.castShadow = true;
    mainBlock.receiveShadow = true;
    group.add(mainBlock);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.07, 0.98), capMat);
    cap.position.y = 0.59;
    cap.castShadow = true;
    group.add(cap);

    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(1.13, 0.04, 1.13),
      new THREE.MeshStandardMaterial({
        color: 0x161d26,
        metalness: 0.8,
        roughness: 0.3,
      })
    );
    rim.position.y = 0.04;
    group.add(rim);

    this.arenaGroup.add(group);
  }

  private buildGoalProp(wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.52, 0.07, 24),
      new THREE.MeshStandardMaterial({
        color: 0x0f2922,
        metalness: 0.65,
        roughness: 0.3,
      })
    );
    pad.position.y = 0.035;
    pad.receiveShadow = true;
    group.add(pad);

    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.026, 12, 32),
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 1.9,
      })
    );
    ringOuter.rotation.x = Math.PI / 2;
    ringOuter.position.y = 0.08;
    group.add(ringOuter);

    // Floating rotating holographic beacon ring
    const holoRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.016, 10, 6),
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x10b981,
        emissiveIntensity: 2.2,
      })
    );
    holoRing.rotation.x = Math.PI / 2;
    holoRing.position.y = 0.28;
    group.add(holoRing);
    this.goalRings.push(holoRing);

    // Soft translucent light cylinder
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.42, 1.1, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.09,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    beam.position.y = 0.55;
    group.add(beam);

    this.arenaGroup.add(group);
  }

  private buildDropzoneProp(wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.04, 0.96),
      new THREE.MeshStandardMaterial({
        color: 0x1a2634,
        metalness: 0.5,
        roughness: 0.45,
      })
    );
    base.position.y = 0.02;
    group.add(base);

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.4,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.37, 4), frameMat);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = Math.PI / 4;
    ring.position.y = 0.05;
    group.add(ring);
    this.dropzoneMarkers.push(ring);

    this.arenaGroup.add(group);
  }

  private buildChargerProp(wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.48, 0.06, 20),
      new THREE.MeshStandardMaterial({
        color: 0x142620,
        metalness: 0.7,
        roughness: 0.3,
      })
    );
    pad.position.y = 0.03;
    group.add(pad);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.025, 10, 24),
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x22c55e,
        emissiveIntensity: 2.0,
      })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.075;
    group.add(ring);
    this.chargerRings.push(ring);

    // Inner bolt icon prism
    const bolt = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({
        color: 0x86efac,
        emissive: 0x22c55e,
        emissiveIntensity: 1.8,
      })
    );
    bolt.position.y = 0.16;
    group.add(bolt);
    this.chargerRings.push(bolt);

    this.arenaGroup.add(group);
  }

  private buildSwitchProp(gx: number, gy: number, wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.38, 0.14, 8),
      new THREE.MeshStandardMaterial({
        color: 0x283240,
        metalness: 0.75,
        roughness: 0.35,
      })
    );
    base.position.y = 0.07;
    base.castShadow = true;
    group.add(base);

    const buttonMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.8,
    });
    const buttonMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.12, 16), buttonMat);
    buttonMesh.position.y = 0.18;
    group.add(buttonMesh);

    this.arenaGroup.add(group);
    this.switchMap.set(posKey(gx, gy), { key: posKey(gx, gy), buttonMesh, buttonMat });
  }

  private buildGateProp(gx: number, gy: number, wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const postMat = new THREE.MeshStandardMaterial({
      color: 0x232d3b,
      metalness: 0.82,
      roughness: 0.3,
    });
    for (const zOff of [-0.52, 0.52]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.92, 0.18), postMat);
      post.position.set(0, 0.46, zOff);
      post.castShadow = true;
      group.add(post);
    }

    const barrierGroup = new THREE.Group();
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.5,
      transparent: true,
      opacity: 0.62,
    });
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.82, 0.92), shieldMat);
    shield.position.y = 0.44;
    barrierGroup.add(shield);

    for (const barY of [0.22, 0.5, 0.76]) {
      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.94, 8),
        new THREE.MeshStandardMaterial({
          color: 0xfca5a5,
          emissive: 0xef4444,
          emissiveIntensity: 2.2,
        })
      );
      bar.rotation.x = Math.PI / 2;
      bar.position.y = barY;
      barrierGroup.add(bar);
    }

    group.add(barrierGroup);
    this.arenaGroup.add(group);
    this.gateMap.set(posKey(gx, gy), { key: posKey(gx, gy), barrierGroup, targetY: 0 });
  }

  private buildLaserProp(id: string, gx: number, gy: number, axis: 'h' | 'v'): void {
    const pos = this.gridToWorld(gx, gy);
    const group = new THREE.Group();
    group.position.set(pos.x, 0, pos.z);
    if (axis === 'h') {
      group.rotation.y = Math.PI / 2;
    }

    const emitterPostMat = new THREE.MeshStandardMaterial({
      color: 0x1e2631,
      metalness: 0.82,
      roughness: 0.3,
    });

    const emitters: THREE.Mesh[] = [];
    const emitterMats: THREE.MeshStandardMaterial[] = [];

    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.78, 10), emitterPostMat);
      tower.position.set(0, 0.39, side * 0.54);
      tower.castShadow = true;
      group.add(tower);

      const ledMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 2.0,
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), ledMat);
      led.position.set(0, 0.62, side * 0.48);
      group.add(led);
      emitters.push(led);
      emitterMats.push(ledMat);
    }

    const beamCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 1.02, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef2f2 })
    );
    beamCore.rotation.x = Math.PI / 2;
    beamCore.position.y = 0.62;
    group.add(beamCore);

    const beamGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 1.02, 12),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beamGlow.rotation.x = Math.PI / 2;
    beamGlow.position.y = 0.62;
    group.add(beamGlow);

    this.arenaGroup.add(group);
    this.laserMap.set(id, { id, beamCore, beamGlow, emitters, emitterMats });
  }

  private buildPackageProp(id: string, gx: number, gy: number, color: 'amber' | 'cyan'): void {
    const pos = this.gridToWorld(gx, gy);
    const group = new THREE.Group();
    group.position.set(pos.x, 0.34, pos.z);

    const hex = color === 'amber' ? 0xf59e0b : 0x38bdf8;
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2c3a4c,
      metalness: 0.78,
      roughness: 0.28,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 1.55,
      metalness: 0.25,
      roughness: 0.22,
    });

    const outer = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.38, 0.48), frameMat);
    outer.castShadow = true;
    group.add(outer);

    const core = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.16, 0.28), coreMat);
    group.add(core);
    const core2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.51), coreMat);
    group.add(core2);
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.26), coreMat);
    topCap.position.y = 0.2;
    group.add(topCap);

    this.arenaGroup.add(group);
    this.packageMap.set(id, { id, group, coreMat, baseColor: hex });
  }

  // --- World Snapshot Synchronization ---

  applySnapshotImmediate(snap: WorldSnapshot): void {
    const wPos = this.gridToWorld(snap.droneX, snap.droneY);
    this.drone.root.position.set(wPos.x, 0, wPos.z);
    this.drone.body.position.set(0, 0.68, 0);
    this.drone.body.rotation.set(0, dirToYaw(snap.droneDir), 0);
    this.currentYaw = dirToYaw(snap.droneDir);
    this.drone.setStatusColor(0xf59e0b, 1.5);
    this.drone.beamMat.opacity = 0;

    this.syncEnvironmentFromSnapshot(snap, true);
    this.callbacks.onSnapshot?.(snap);
  }

  private syncEnvironmentFromSnapshot(snap: WorldSnapshot, instant: boolean): void {
    // Sync lasers
    for (const l of snap.lasers) {
      const vis = this.laserMap.get(l.id);
      if (!vis) continue;
      vis.beamCore.visible = l.active;
      vis.beamGlow.visible = l.active;
      for (const m of vis.emitterMats) {
        if (l.active) {
          m.color.setHex(0xef4444);
          m.emissive.setHex(0xef4444);
          m.emissiveIntensity = 2.4;
        } else if (l.warningNext) {
          m.color.setHex(0xf59e0b);
          m.emissive.setHex(0xf59e0b);
          m.emissiveIntensity = 1.8;
        } else {
          m.color.setHex(0x334155);
          m.emissive.setHex(0x10b981);
          m.emissiveIntensity = 0.45;
        }
      }
    }

    // Sync switches
    const activeSet = new Set(snap.activatedSwitches);
    for (const [key, sw] of this.switchMap) {
      const on = activeSet.has(key);
      sw.buttonMesh.position.y = on ? 0.13 : 0.18;
      sw.buttonMat.color.setHex(on ? 0x10b981 : 0xf59e0b);
      sw.buttonMat.emissive.setHex(on ? 0x10b981 : 0xf59e0b);
    }

    // Sync gates
    const openSet = new Set(snap.openGates);
    for (const [key, gate] of this.gateMap) {
      gate.targetY = openSet.has(key) ? -0.92 : 0;
      if (instant) {
        gate.barrierGroup.position.y = gate.targetY;
        gate.barrierGroup.visible = !openSet.has(key);
      }
    }

    // Sync packages
    for (const pkg of snap.packages) {
      const vis = this.packageMap.get(pkg.id);
      if (!vis) continue;

      if (pkg.carried) {
        if (this.carriedPackageId !== pkg.id) {
          this.carriedPackageId = pkg.id;
          this.drone.cargoMount.add(vis.group);
          vis.group.position.set(0, 0, 0);
          vis.group.scale.setScalar(0.84);
        }
      } else {
        if (this.carriedPackageId === pkg.id) {
          this.carriedPackageId = null;
        }
        if (vis.group.parent !== this.arenaGroup) {
          this.arenaGroup.add(vis.group);
        }
        const wp = this.gridToWorld(pkg.x, pkg.y);
        vis.group.position.set(wp.x, pkg.delivered ? 0.22 : 0.34, wp.z);
        vis.group.scale.setScalar(1);
      }

      if (pkg.delivered) {
        vis.coreMat.color.setHex(0x10b981);
        vis.coreMat.emissive.setHex(0x10b981);
        vis.coreMat.emissiveIntensity = 1.75;
      } else {
        vis.coreMat.color.setHex(vis.baseColor);
        vis.coreMat.emissive.setHex(vis.baseColor);
        vis.coreMat.emissiveIntensity = 1.55;
      }
    }

    // Sync fog of war
    if (this.level?.fogOfWar) {
      const revSet = new Set(snap.revealed);
      for (const [key, mesh] of this.fogMap) {
        const revealed = revSet.has(key);
        mesh.userData.targetOpacity = revealed ? 0 : 0.94;
        if (instant) {
          const mat = mesh.material as THREE.MeshStandardMaterial;
          mat.opacity = revealed ? 0 : 0.94;
          mesh.visible = !revealed;
        }
      }
    }
  }

  // --- Playback Controls ---

  setSpeed(mult: number): void {
    this.speed = mult;
  }

  resetCamera(): void {
    this.cameraResetAnim = {
      t: 0,
      startPos: this.camera.position.clone(),
      startTarget: this.controls.target.clone(),
    };
  }

  playEvents(events: SimEvent[], initialSnapshot: WorldSnapshot, stepOnce = false): void {
    this.stopPlayback();
    this.clearGroup(this.trailGroup);
    this.victoryMode = false;
    this.applySnapshotImmediate(initialSnapshot);

    this.events = events;
    this.eventIdx = -1;
    this.activeEvent = null;
    this.isPlaying = true;
    this.stepOnceMode = stepOnce;
    this.advanceEvent();
  }

  pause(): void {
    this.isPlaying = false;
  }

  resume(): void {
    if (this.events.length === 0) return;
    this.stepOnceMode = false;
    this.isPlaying = true;
    if (!this.activeEvent && this.eventIdx < this.events.length - 1) {
      this.advanceEvent();
    }
  }

  stepForward(): void {
    if (this.events.length === 0) return;
    if (this.activeEvent) {
      // Snap current animation to completion, then start next single step
      this.finishActiveEvent();
    }
    if (this.eventIdx < this.events.length - 1) {
      this.isPlaying = true;
      this.stepOnceMode = true;
      this.advanceEvent();
    }
  }

  stopPlayback(): void {
    this.isPlaying = false;
    this.stepOnceMode = false;
    this.activeEvent = null;
    this.events = [];
    this.eventIdx = -1;
  }

  private addTrailNode(gx: number, gy: number): void {
    const wp = this.gridToWorld(gx, gy);
    const dot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.02, 12),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.45,
      })
    );
    dot.position.set(wp.x, 0.025, wp.z);
    this.trailGroup.add(dot);
  }

  private advanceEvent(): void {
    this.eventIdx++;
    if (this.eventIdx >= this.events.length) {
      this.isPlaying = false;
      this.activeEvent = null;
      this.callbacks.onPlaybackEnd?.(true);
      return;
    }

    const ev = this.events[this.eventIdx];
    this.activeEvent = ev;
    this.eventElapsed = 0;
    this.callbacks.onEventStart?.(ev, this.eventIdx, this.events.length);

    this.animStartPos.copy(this.drone.root.position);
    this.animEndPos.copy(this.drone.root.position);
    this.animStartYaw = this.currentYaw;
    this.animEndYaw = this.currentYaw;

    switch (ev.type) {
      case 'move': {
        this.eventDuration = 0.42;
        if (ev.fromX !== undefined && ev.fromY !== undefined) {
          this.addTrailNode(ev.fromX, ev.fromY);
        }
        const target = this.gridToWorld(ev.toX ?? ev.snapshot.droneX, ev.toY ?? ev.snapshot.droneY);
        this.animEndPos.set(target.x, 0, target.z);
        this.drone.setStatusColor(0x38bdf8, 1.8);
        break;
      }
      case 'turn': {
        this.eventDuration = 0.3;
        this.animEndYaw = dirToYaw(ev.toDir ?? ev.snapshot.droneDir);
        this.drone.setStatusColor(0xf59e0b, 1.7);
        break;
      }
      case 'pickup':
      case 'drop': {
        this.eventDuration = 0.46;
        this.drone.setStatusColor(0x38bdf8, 2.2);
        break;
      }
      case 'activate': {
        this.eventDuration = 0.45;
        this.drone.setStatusColor(0x10b981, 2.2);
        this.spawnRing(this.drone.root.position.x, 0.2, this.drone.root.position.z, 0x10b981, 2.2, 0.6);
        break;
      }
      case 'charge': {
        this.eventDuration = 0.58;
        this.drone.setStatusColor(0x22c55e, 2.5);
        for (let i = 0; i < 3; i++) {
          this.spawnRing(
            this.drone.root.position.x,
            0.12 + i * 0.14,
            this.drone.root.position.z,
            0x22c55e,
            0.9,
            0.65,
            1.1
          );
        }
        break;
      }
      case 'wait': {
        this.eventDuration = 0.36;
        this.drone.setStatusColor(0xf59e0b, 1.5);
        this.spawnRing(this.drone.root.position.x, 0.65, this.drone.root.position.z, 0xf59e0b, 1.1, 0.42);
        break;
      }
      case 'scan': {
        this.eventDuration = 0.48;
        this.drone.setStatusColor(0x22d3ee, 2.6);
        this.spawnRing(this.drone.root.position.x, 0.55, this.drone.root.position.z, 0x22d3ee, 3.4, 0.65);
        break;
      }
      case 'crash':
      case 'laser_hit': {
        this.eventDuration = 0.56;
        const target = this.gridToWorld(ev.toX ?? ev.snapshot.droneX, ev.toY ?? ev.snapshot.droneY);
        this.animEndPos.lerpVectors(this.animStartPos, new THREE.Vector3(target.x, 0, target.z), 0.38);
        this.drone.setStatusColor(0xef4444, 3.0);
        this.shakeIntensity = 0.24;
        this.spawnSparks(
          (this.animStartPos.x + target.x) * 0.5,
          0.65,
          (this.animStartPos.z + target.z) * 0.5,
          ev.type === 'laser_hit' ? 0xef4444 : 0xf59e0b,
          22
        );
        break;
      }
      case 'battery_empty': {
        this.eventDuration = 0.52;
        this.drone.setStatusColor(0xef4444, 1.2);
        break;
      }
      case 'victory': {
        this.eventDuration = 0.85;
        this.victoryMode = true;
        this.drone.setStatusColor(0x10b981, 2.8);
        this.spawnSparks(this.drone.root.position.x, 0.8, this.drone.root.position.z, 0x10b981, 26);
        this.spawnSparks(this.drone.root.position.x, 0.9, this.drone.root.position.z, 0xf59e0b, 18);
        this.spawnRing(this.drone.root.position.x, 0.2, this.drone.root.position.z, 0x10b981, 2.8, 0.9, 0.9);
        break;
      }
      case 'log':
      case 'incomplete': {
        this.eventDuration = 0.14;
        break;
      }
    }
  }

  private finishActiveEvent(): void {
    const ev = this.activeEvent;
    if (!ev) return;

    if (ev.type === 'move') {
      this.drone.root.position.copy(this.animEndPos);
    } else if (ev.type === 'crash' || ev.type === 'laser_hit') {
      this.drone.root.position.copy(this.animStartPos);
    } else if (ev.type === 'turn') {
      this.currentYaw = this.animEndYaw;
    }

    this.drone.beamMat.opacity = 0;
    this.syncEnvironmentFromSnapshot(ev.snapshot, false);
    this.callbacks.onSnapshot?.(ev.snapshot);

    this.activeEvent = null;
  }

  private updatePlayback(dt: number): void {
    if (!this.activeEvent) return;

    const effectiveDt = dt * this.speed;
    this.eventElapsed += effectiveDt;
    const rawT = Math.min(1, this.eventElapsed / this.eventDuration);
    const ev = this.activeEvent;

    const hoverBob = (this.drone.body.userData.hoverOffset as number) ?? 0;
    const microRoll = (this.drone.body.userData.microRoll as number) ?? 0;
    const microPitch = (this.drone.body.userData.microPitch as number) ?? 0;

    let pitch = microPitch;
    let roll = microRoll;
    let alt = 0.68 + hoverBob;
    this.currentThrottle = 0.35;

    switch (ev.type) {
      case 'move': {
        const eased = easeInOutCubic(rawT);
        this.drone.root.position.lerpVectors(this.animStartPos, this.animEndPos, eased);
        // Realistic forward tilt pitch into acceleration, leveling out cleanly
        pitch = -Math.sin(rawT * Math.PI) * 0.22;
        alt = 0.68 + Math.sin(rawT * Math.PI) * 0.06 + hoverBob * 0.4;
        this.currentThrottle = 0.85;
        break;
      }
      case 'turn': {
        const eased = easeOutBack(rawT);
        const delta = shortestAngleDelta(this.animStartYaw, this.animEndYaw);
        this.currentYaw = this.animStartYaw + delta * Math.min(1.06, eased);
        roll = -Math.sign(delta) * Math.sin(rawT * Math.PI) * 0.16;
        this.currentThrottle = 0.6;
        break;
      }
      case 'pickup':
      case 'drop': {
        const dip = Math.sin(rawT * Math.PI);
        alt = 0.68 - dip * 0.16;
        this.drone.beamMat.opacity = dip * 0.48;
        if (rawT >= 0.5) {
          this.syncEnvironmentFromSnapshot(ev.snapshot, false);
        }
        this.currentThrottle = 0.7;
        break;
      }
      case 'charge': {
        alt = 0.56 + Math.sin(rawT * Math.PI * 2) * 0.03;
        this.currentThrottle = 0.5;
        break;
      }
      case 'crash':
      case 'laser_hit': {
        // Quick lunge into wall/laser then recoil back
        const lunge = rawT < 0.35 ? rawT / 0.35 : 1 - (rawT - 0.35) / 0.65;
        this.drone.root.position.lerpVectors(this.animStartPos, this.animEndPos, Math.max(0, lunge));
        pitch = lunge * 0.28;
        roll = Math.sin(rawT * Math.PI * 6) * 0.24 * (1 - rawT);
        this.currentThrottle = 0.9;
        break;
      }
      case 'battery_empty': {
        alt = 0.68 - easeInOutCubic(rawT) * 0.42;
        roll = Math.sin(rawT * Math.PI * 3) * 0.12;
        this.currentThrottle = 0.02;
        break;
      }
      case 'victory': {
        alt = 0.68 + easeInOutCubic(rawT) * 0.32 + hoverBob;
        this.currentYaw = this.animStartYaw + easeInOutCubic(rawT) * Math.PI * 2;
        this.currentThrottle = 0.9;
        break;
      }
      default:
        break;
    }

    this.drone.body.position.y = alt;
    this.drone.body.rotation.order = 'YXZ';
    this.drone.body.rotation.y = this.currentYaw;
    this.drone.body.rotation.x = pitch;
    this.drone.body.rotation.z = roll;

    if (rawT >= 1) {
      this.finishActiveEvent();
      if (this.stepOnceMode) {
        this.isPlaying = false;
        this.stepOnceMode = false;
        if (this.eventIdx >= this.events.length - 1) {
          this.callbacks.onPlaybackEnd?.(true);
        }
      } else if (this.isPlaying) {
        this.advanceEvent();
      }
    }
  }

  // --- Particle & FX Helpers ---

  private spawnSparks(x: number, y: number, z: number, hex: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.8;
      this.fxGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 1.5 + Math.random() * 2.8,
        vz: Math.sin(angle) * spd,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.45,
        gravity: 6.5,
        scaleSpeed: 1,
      });
    }
  }

  private spawnRing(
    x: number,
    y: number,
    z: number,
    hex: number,
    maxScale: number,
    maxLife: number,
    riseSpeed = 0
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 32), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.fxGroup.add(mesh);
    this.rings.push({ mesh, life: 0, maxLife, maxScale, riseSpeed });
  }

  private updateFX(dt: number): void {
    // Animate goal halo rings
    for (const r of this.goalRings) {
      r.rotation.z += dt * 1.1;
      r.position.y = 0.28 + Math.sin(this.elapsed * 2.4) * 0.05;
    }

    // Animate charger rings & bolts
    for (const r of this.chargerRings) {
      r.rotation.y += dt * 1.6;
    }

    // Animate dropzone target chevrons
    const dzPulse = 1 + Math.sin(this.elapsed * 3.0) * 0.06;
    for (const m of this.dropzoneMarkers) {
      m.scale.set(dzPulse, dzPulse, 1);
    }

    // Animate floating undelivered packages
    for (const vis of this.packageMap.values()) {
      if (vis.group.parent === this.arenaGroup) {
        vis.group.rotation.y += dt * 0.85;
      } else {
        vis.group.rotation.y = 0;
      }
    }

    // Smooth retracting energy gates
    for (const gate of this.gateMap.values()) {
      gate.barrierGroup.position.y += (gate.targetY - gate.barrierGroup.position.y) * Math.min(1, dt * 10);
      gate.barrierGroup.visible = gate.barrierGroup.position.y > -0.85;
    }

    // Smooth dissolving fog of war
    for (const fog of this.fogMap.values()) {
      const targetOp = fog.userData.targetOpacity as number | undefined;
      if (targetOp !== undefined) {
        const mat = fog.material as THREE.MeshStandardMaterial;
        mat.opacity += (targetOp - mat.opacity) * Math.min(1, dt * 7);
        fog.visible = mat.opacity > 0.03;
      }
    }

    // Laser beam subtle pulse shimmer
    for (const laser of this.laserMap.values()) {
      if (laser.beamGlow.visible) {
        const pulse = 0.38 + Math.sin(this.elapsed * 18) * 0.14;
        (laser.beamGlow.material as THREE.MeshBasicMaterial).opacity = pulse;
      }
    }

    // Update sparks
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.fxGroup.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.04, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 5;
      const ratio = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(ratio);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio;
    }

    // Update expanding rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.fxGroup.remove(r.mesh);
        this.rings.splice(i, 1);
        continue;
      }
      const p = r.life / r.maxLife;
      const sc = 0.4 + easeInOutCubic(p) * r.maxScale;
      r.mesh.scale.set(sc, sc, sc);
      r.mesh.position.y += r.riseSpeed * dt;
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
    }
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    this.drone.updateIdle(dt, this.elapsed, this.isPlaying ? this.currentThrottle : 0.22);

    if (this.isPlaying && this.activeEvent) {
      this.updatePlayback(dt);
    } else {
      // Gentle idle hover when stopped
      const bob = (this.drone.body.userData.hoverOffset as number) ?? 0;
      const microRoll = (this.drone.body.userData.microRoll as number) ?? 0;
      const microPitch = (this.drone.body.userData.microPitch as number) ?? 0;
      const baseAlt = this.victoryMode ? 0.96 : 0.68;
      this.drone.body.position.y += (baseAlt + bob - this.drone.body.position.y) * Math.min(1, dt * 8);
      this.drone.body.rotation.order = 'YXZ';
      this.drone.body.rotation.x += (microPitch - this.drone.body.rotation.x) * Math.min(1, dt * 8);
      this.drone.body.rotation.z += (microRoll - this.drone.body.rotation.z) * Math.min(1, dt * 8);
      if (this.victoryMode) {
        this.currentYaw += dt * 0.7;
      }
      this.drone.body.rotation.y = this.currentYaw;
    }

    this.updateFX(dt);

    // Smooth camera reset animation
    if (this.cameraResetAnim) {
      this.cameraResetAnim.t = Math.min(1, this.cameraResetAnim.t + dt * 2.5);
      const e = easeInOutCubic(this.cameraResetAnim.t);
      this.camera.position.lerpVectors(this.cameraResetAnim.startPos, this.homeCamPos, e);
      this.controls.target.lerpVectors(this.cameraResetAnim.startTarget, this.homeTarget, e);
      if (this.cameraResetAnim.t >= 1) {
        this.cameraResetAnim = null;
      }
    }

    // Apply brief impact shake
    if (this.shakeIntensity > 0.002) {
      this.controls.target.set(
        this.homeTarget.x + (Math.random() - 0.5) * this.shakeIntensity,
        this.homeTarget.y + (Math.random() - 0.5) * this.shakeIntensity * 0.5,
        this.homeTarget.z + (Math.random() - 0.5) * this.shakeIntensity
      );
      this.shakeIntensity *= Math.pow(0.06, dt);
    } else if (!this.cameraResetAnim) {
      this.controls.target.lerp(this.homeTarget, Math.min(1, dt * 8));
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
