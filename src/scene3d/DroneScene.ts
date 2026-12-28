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

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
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
  private boardWorldW = 8;
  private boardWorldD = 6;

  private packageMap = new Map<string, PackageVisual>();
  private laserMap = new Map<string, LaserVisual>();
  private gateMap = new Map<string, GateVisual>();
  private switchMap = new Map<string, SwitchVisual>();
  private fogMap = new Map<string, THREE.Mesh>();
  private goalRings: THREE.Mesh[] = [];
  private chargerRings: THREE.Mesh[] = [];
  private dropzoneMarkers: THREE.Mesh[] = [];

  private particles: Particle[] = [];
  private rings: ExpandingRing[] = [];
  private sparkGeo = new THREE.OctahedronGeometry(0.045, 0);

  // Exact aspect-aware camera framing state
  private homeCamPos = new THREE.Vector3(0, 8, 8);
  private homeTarget = new THREE.Vector3(0, 0.2, 0);
  private userAdjustedCamera = false;
  private cameraResetAnim: {
    t: number;
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
  } | null = null;
  private shakeIntensity = 0;

  // Timeline playback state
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
    // Daylight architectural robotics test chamber ground
    this.scene.background = new THREE.Color(0xe1e6ec);
    this.scene.fog = new THREE.Fog(0xe1e6ec, 24, 52);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.setupEnvironment();
    this.setupLights();

    this.scene.add(this.arenaGroup);
    this.scene.add(this.trailGroup);
    this.scene.add(this.fxGroup);

    this.drone = createDroneRig();
    this.scene.add(this.drone.root);

    // Constrained OrbitControls — rotates around Y axis within a clean +/-75° arc, never full 360°
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.minAzimuthAngle = -Math.PI * 0.42;
    this.controls.maxAzimuthAngle = Math.PI * 0.42;
    this.controls.minPolarAngle = Math.PI * 0.14;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.minDistance = 4.0;
    this.controls.maxDistance = 24;

    this.controls.addEventListener('start', () => {
      this.cameraResetAnim = null;
      this.userAdjustedCamera = true;
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private setupEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0xdce2e8);

    const overhead = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    overhead.position.set(0, 12, 2);
    overhead.rotation.x = Math.PI / 2;
    envScene.add(overhead);

    const warmPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff3e0, side: THREE.DoubleSide })
    );
    warmPanel.position.set(-12, 5, 6);
    warmPanel.lookAt(0, 0, 0);
    envScene.add(warmPanel);

    const coolPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 6),
      new THREE.MeshBasicMaterial({ color: 0xdbeafe, side: THREE.DoubleSide })
    );
    coolPanel.position.set(12, 6, -6);
    coolPanel.lookAt(0, 0, 0);
    envScene.add(coolPanel);

    const envRT = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = envRT.texture;
    pmrem.dispose();
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xffffff, 0xb8c3d0, 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffaf2, 1.85);
    key.position.set(8, 18, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 42;
    const d = 13;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xc7dcf5, 0.72);
    rim.position.set(-10, 9, -8);
    this.scene.add(rim);
  }

  private gridToWorld(gx: number, gy: number): THREE.Vector3 {
    return new THREE.Vector3(gx * TILE_SIZE - this.offsetX, 0, gy * TILE_SIZE - this.offsetZ);
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
  }

  /**
   * Computes exact aspect-aware camera distance so the entire 3D arena fits
   * inside any viewport shape (wide desktop, narrow side-pane, or mobile).
   */
  private computeFitCamera(): void {
    const aspect = Math.max(0.45, this.camera.aspect);
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);

    // Direction unit vector for our 3/4 isometric-ish hero angle
    const dir = new THREE.Vector3(0.18, 0.96, 0.78).normalize();

    // Effective projected extents seen from this camera tilt
    const padW = this.boardWorldW * 1.14;
    const padD = this.boardWorldD * 1.16;
    const apparentHeight = padD * 0.72 + 1.35;
    const apparentWidth = padW * 1.04 + padD * 0.14;

    const distForHeight = apparentHeight / (2 * Math.tan(vFov / 2));
    const distForWidth = apparentWidth / (2 * Math.tan(hFov / 2));
    const dist = Math.max(6.2, distForHeight, distForWidth);

    this.homeTarget.set(0, 0.16, 0);
    this.homeCamPos.copy(this.homeTarget).addScaledVector(dir, dist);
    this.controls.minDistance = Math.max(3.6, dist * 0.42);
    this.controls.maxDistance = Math.max(18, dist * 1.85);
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
    this.userAdjustedCamera = false;

    this.offsetX = ((level.width - 1) * TILE_SIZE) / 2;
    this.offsetZ = ((level.height - 1) * TILE_SIZE) / 2;
    this.boardWorldW = level.width * TILE_SIZE + 0.55;
    this.boardWorldD = level.height * TILE_SIZE + 0.55;

    // 1. Machined Graphite Platform Plinth
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(this.boardWorldW, 0.36, this.boardWorldD),
      new THREE.MeshStandardMaterial({
        color: 0x363e49,
        metalness: 0.45,
        roughness: 0.5,
      })
    );
    plinth.position.y = -0.2;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.arenaGroup.add(plinth);

    // Subtle ground contact shadow plane beneath the whole chamber
    const baseShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(this.boardWorldW + 1.2, this.boardWorldD + 1.2),
      new THREE.MeshBasicMaterial({
        color: 0x9aa6b5,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    baseShadow.rotation.x = -Math.PI / 2;
    baseShadow.position.y = -0.39;
    this.arenaGroup.add(baseShadow);

    // Shared Floor & Wall Materials (Clean Daylight Robotics Lab)
    const tileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.05, 0.06, TILE_SIZE - 0.05);
    const floorMatA = new THREE.MeshStandardMaterial({
      color: 0xf4f6f8,
      metalness: 0.08,
      roughness: 0.68,
    });
    const floorMatB = new THREE.MeshStandardMaterial({
      color: 0xe9eef3,
      metalness: 0.08,
      roughness: 0.68,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      metalness: 0.32,
      roughness: 0.48,
    });
    const wallCapMat = new THREE.MeshStandardMaterial({
      color: 0xdbe1e8,
      metalness: 0.25,
      roughness: 0.38,
    });

    // 2. Build Grid Tiles
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const ch = level.grid[y][x];
        const tileType = charToTile(ch);
        const pos = this.gridToWorld(x, y);

        const tileMesh = new THREE.Mesh(tileGeo, (x + y) % 2 === 0 ? floorMatA : floorMatB);
        tileMesh.position.set(pos.x, -0.03, pos.z);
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

        if (level.fogOfWar) {
          const fogMesh = new THREE.Mesh(
            new THREE.BoxGeometry(TILE_SIZE + 0.02, 1.15, TILE_SIZE + 0.02),
            new THREE.MeshStandardMaterial({
              color: 0xcbd3dc,
              roughness: 0.85,
              metalness: 0.05,
              transparent: true,
              opacity: 0.94,
            })
          );
          fogMesh.position.set(pos.x, 0.58, pos.z);
          this.arenaGroup.add(fogMesh);
          this.fogMap.set(posKey(x, y), fogMesh);
        }
      }
    }

    // 3. Switch-to-Gate Physical Floor Conduits
    for (const link of level.links ?? []) {
      const p1 = this.gridToWorld(link.switchPos.x, link.switchPos.y);
      const p2 = this.gridToWorld(link.gatePos.x, link.gatePos.y);
      const pts = [
        new THREE.Vector3(p1.x, 0.02, p1.z),
        new THREE.Vector3(p1.x, 0.02, p2.z),
        new THREE.Vector3(p2.x, 0.02, p2.z),
      ];
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.04);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, 0.032, 8, false),
        new THREE.MeshStandardMaterial({
          color: 0xd64515,
          roughness: 0.35,
          metalness: 0.2,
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

    // 6. Fit Camera cleanly to exact viewport dimensions
    this.computeFitCamera();
    this.camera.position.copy(this.homeCamPos);
    this.controls.target.copy(this.homeTarget);
    this.controls.update();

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

    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 1.1), wallMat);
    mainBlock.position.y = 0.24;
    mainBlock.castShadow = true;
    mainBlock.receiveShadow = true;
    group.add(mainBlock);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.07, 1.0), capMat);
    cap.position.y = 0.51;
    cap.castShadow = true;
    cap.receiveShadow = true;
    group.add(cap);

    this.arenaGroup.add(group);
  }

  private buildGoalProp(wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.52, 0.06, 24),
      new THREE.MeshStandardMaterial({
        color: 0x24303c,
        metalness: 0.45,
        roughness: 0.4,
      })
    );
    pad.position.y = 0.03;
    pad.receiveShadow = true;
    group.add(pad);

    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.4, 0.032, 12, 32),
      new THREE.MeshStandardMaterial({
        color: 0x1f7a4c,
        emissive: 0x1f7a4c,
        emissiveIntensity: 0.75,
      })
    );
    ringOuter.rotation.x = Math.PI / 2;
    ringOuter.position.y = 0.07;
    group.add(ringOuter);

    const holoRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.018, 10, 6),
      new THREE.MeshStandardMaterial({
        color: 0x25965d,
        emissive: 0x1f7a4c,
        emissiveIntensity: 0.9,
      })
    );
    holoRing.rotation.x = Math.PI / 2;
    holoRing.position.y = 0.26;
    group.add(holoRing);
    this.goalRings.push(holoRing);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.4, 0.95, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x1f7a4c,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 0.48;
    group.add(beam);

    this.arenaGroup.add(group);
  }

  private buildDropzoneProp(wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.035, 0.96),
      new THREE.MeshStandardMaterial({
        color: 0xdbe6f3,
        metalness: 0.15,
        roughness: 0.55,
      })
    );
    base.position.y = 0.018;
    base.receiveShadow = true;
    group.add(base);

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e5aa8,
      emissive: 0x1e5aa8,
      emissiveIntensity: 0.4,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.37, 4), frameMat);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = Math.PI / 4;
    ring.position.y = 0.045;
    group.add(ring);
    this.dropzoneMarkers.push(ring);

    this.arenaGroup.add(group);
  }

  private buildChargerProp(wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.48, 0.05, 20),
      new THREE.MeshStandardMaterial({
        color: 0xd7ebdf,
        metalness: 0.2,
        roughness: 0.45,
      })
    );
    pad.position.y = 0.025;
    pad.receiveShadow = true;
    group.add(pad);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.03, 10, 24),
      new THREE.MeshStandardMaterial({
        color: 0x1f7a4c,
        emissive: 0x1f7a4c,
        emissiveIntensity: 0.65,
      })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.065;
    group.add(ring);
    this.chargerRings.push(ring);

    const bolt = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12, 0),
      new THREE.MeshStandardMaterial({
        color: 0x1f7a4c,
        emissive: 0x1f7a4c,
        emissiveIntensity: 0.5,
      })
    );
    bolt.position.y = 0.16;
    bolt.castShadow = true;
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
        color: 0x374151,
        metalness: 0.5,
        roughness: 0.4,
      })
    );
    base.position.y = 0.07;
    base.castShadow = true;
    group.add(base);

    const buttonMat = new THREE.MeshStandardMaterial({
      color: 0xd64515,
      emissive: 0xd64515,
      emissiveIntensity: 0.55,
    });
    const buttonMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.12, 16), buttonMat);
    buttonMesh.position.y = 0.18;
    buttonMesh.castShadow = true;
    group.add(buttonMesh);

    this.arenaGroup.add(group);
    this.switchMap.set(posKey(gx, gy), { key: posKey(gx, gy), buttonMesh, buttonMat });
  }

  private buildGateProp(gx: number, gy: number, wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const postMat = new THREE.MeshStandardMaterial({
      color: 0x2c3440,
      metalness: 0.65,
      roughness: 0.35,
    });
    for (const zOff of [-0.52, 0.52]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.78, 0.18), postMat);
      post.position.set(0, 0.39, zOff);
      post.castShadow = true;
      group.add(post);
    }

    const barrierGroup = new THREE.Group();
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0xc42828,
      emissive: 0xc42828,
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.55,
    });
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.92), shieldMat);
    shield.position.y = 0.38;
    barrierGroup.add(shield);

    for (const barY of [0.2, 0.44, 0.66]) {
      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.94, 8),
        new THREE.MeshStandardMaterial({
          color: 0xdc2626,
          emissive: 0xc42828,
          emissiveIntensity: 1.1,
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
      color: 0x2c3440,
      metalness: 0.65,
      roughness: 0.35,
    });

    const emitterMats: THREE.MeshStandardMaterial[] = [];

    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.72, 10), emitterPostMat);
      tower.position.set(0, 0.36, side * 0.54);
      tower.castShadow = true;
      group.add(tower);

      const ledMat = new THREE.MeshStandardMaterial({
        color: 0xc42828,
        emissive: 0xc42828,
        emissiveIntensity: 1.2,
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 12), ledMat);
      led.position.set(0, 0.58, side * 0.48);
      group.add(led);
      emitterMats.push(ledMat);
    }

    const beamCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 1.02, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd7d7 })
    );
    beamCore.rotation.x = Math.PI / 2;
    beamCore.position.y = 0.58;
    group.add(beamCore);

    const beamGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 1.02, 12),
      new THREE.MeshBasicMaterial({
        color: 0xdc2626,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    beamGlow.rotation.x = Math.PI / 2;
    beamGlow.position.y = 0.58;
    group.add(beamGlow);

    this.arenaGroup.add(group);
    this.laserMap.set(id, { id, beamCore, beamGlow, emitterMats });
  }

  private buildPackageProp(id: string, gx: number, gy: number, color: 'amber' | 'cyan'): void {
    const pos = this.gridToWorld(gx, gy);
    const group = new THREE.Group();
    group.position.set(pos.x, 0.3, pos.z);

    const hex = color === 'amber' ? 0xd64515 : 0x1e5aa8;
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2c3440,
      metalness: 0.55,
      roughness: 0.35,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 0.42,
      metalness: 0.2,
      roughness: 0.3,
    });

    const outer = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.46), frameMat);
    outer.castShadow = true;
    group.add(outer);

    const core = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.16, 0.26), coreMat);
    group.add(core);
    const core2 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.49), coreMat);
    group.add(core2);
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.28), coreMat);
    topCap.position.y = 0.19;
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
    this.drone.setStatusColor(0xd64515, 0.7);
    this.drone.beamMat.opacity = 0;

    this.syncEnvironmentFromSnapshot(snap, true);
    this.callbacks.onSnapshot?.(snap);
  }

  private syncEnvironmentFromSnapshot(snap: WorldSnapshot, instant: boolean): void {
    for (const l of snap.lasers) {
      const vis = this.laserMap.get(l.id);
      if (!vis) continue;
      vis.beamCore.visible = l.active;
      vis.beamGlow.visible = l.active;
      for (const m of vis.emitterMats) {
        if (l.active) {
          m.color.setHex(0xc42828);
          m.emissive.setHex(0xc42828);
          m.emissiveIntensity = 1.4;
        } else if (l.warningNext) {
          m.color.setHex(0xd97706);
          m.emissive.setHex(0xd97706);
          m.emissiveIntensity = 1.0;
        } else {
          m.color.setHex(0x64748b);
          m.emissive.setHex(0x1f7a4c);
          m.emissiveIntensity = 0.35;
        }
      }
    }

    const activeSet = new Set(snap.activatedSwitches);
    for (const [key, sw] of this.switchMap) {
      const on = activeSet.has(key);
      sw.buttonMesh.position.y = on ? 0.13 : 0.18;
      sw.buttonMat.color.setHex(on ? 0x1f7a4c : 0xd64515);
      sw.buttonMat.emissive.setHex(on ? 0x1f7a4c : 0xd64515);
    }

    const openSet = new Set(snap.openGates);
    for (const [key, gate] of this.gateMap) {
      gate.targetY = openSet.has(key) ? -0.82 : 0;
      if (instant) {
        gate.barrierGroup.position.y = gate.targetY;
        gate.barrierGroup.visible = !openSet.has(key);
      }
    }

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
        vis.group.position.set(wp.x, pkg.delivered ? 0.2 : 0.3, wp.z);
        vis.group.scale.setScalar(1);
      }

      if (pkg.delivered) {
        vis.coreMat.color.setHex(0x1f7a4c);
        vis.coreMat.emissive.setHex(0x1f7a4c);
        vis.coreMat.emissiveIntensity = 0.65;
      } else {
        vis.coreMat.color.setHex(vis.baseColor);
        vis.coreMat.emissive.setHex(vis.baseColor);
        vis.coreMat.emissiveIntensity = 0.42;
      }
    }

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

  // --- Camera & Playback Controls ---

  setSpeed(mult: number): void {
    this.speed = mult;
  }

  zoomBy(factor: number): void {
    this.userAdjustedCamera = true;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const nextLen = THREE.MathUtils.clamp(
      offset.length() * factor,
      this.controls.minDistance,
      this.controls.maxDistance
    );
    offset.setLength(nextLen);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  resetCamera(): void {
    this.userAdjustedCamera = false;
    this.computeFitCamera();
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
        color: 0xd64515,
        transparent: true,
        opacity: 0.42,
      })
    );
    dot.position.set(wp.x, 0.018, wp.z);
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
        this.eventDuration = 0.4;
        if (ev.fromX !== undefined && ev.fromY !== undefined) {
          this.addTrailNode(ev.fromX, ev.fromY);
        }
        const target = this.gridToWorld(ev.toX ?? ev.snapshot.droneX, ev.toY ?? ev.snapshot.droneY);
        this.animEndPos.set(target.x, 0, target.z);
        this.drone.setStatusColor(0x1e5aa8, 0.9);
        break;
      }
      case 'turn': {
        this.eventDuration = 0.28;
        this.animEndYaw = dirToYaw(ev.toDir ?? ev.snapshot.droneDir);
        this.drone.setStatusColor(0xd64515, 0.9);
        break;
      }
      case 'pickup':
      case 'drop': {
        this.eventDuration = 0.44;
        this.drone.setStatusColor(0x1e5aa8, 1.1);
        break;
      }
      case 'activate': {
        this.eventDuration = 0.42;
        this.drone.setStatusColor(0x1f7a4c, 1.1);
        this.spawnRing(this.drone.root.position.x, 0.16, this.drone.root.position.z, 0x1f7a4c, 2.0, 0.55);
        break;
      }
      case 'charge': {
        this.eventDuration = 0.54;
        this.drone.setStatusColor(0x1f7a4c, 1.3);
        for (let i = 0; i < 3; i++) {
          this.spawnRing(
            this.drone.root.position.x,
            0.12 + i * 0.14,
            this.drone.root.position.z,
            0x1f7a4c,
            0.9,
            0.62,
            1.0
          );
        }
        break;
      }
      case 'wait': {
        this.eventDuration = 0.34;
        this.drone.setStatusColor(0xd64515, 0.75);
        this.spawnRing(this.drone.root.position.x, 0.62, this.drone.root.position.z, 0xd64515, 1.0, 0.38);
        break;
      }
      case 'scan': {
        this.eventDuration = 0.46;
        this.drone.setStatusColor(0x1e5aa8, 1.3);
        this.spawnRing(this.drone.root.position.x, 0.52, this.drone.root.position.z, 0x1e5aa8, 3.2, 0.6);
        break;
      }
      case 'crash':
      case 'laser_hit': {
        this.eventDuration = 0.52;
        const target = this.gridToWorld(ev.toX ?? ev.snapshot.droneX, ev.toY ?? ev.snapshot.droneY);
        this.animEndPos.lerpVectors(this.animStartPos, new THREE.Vector3(target.x, 0, target.z), 0.38);
        this.drone.setStatusColor(0xc42828, 1.8);
        this.shakeIntensity = 0.2;
        this.spawnSparks(
          (this.animStartPos.x + target.x) * 0.5,
          0.65,
          (this.animStartPos.z + target.z) * 0.5,
          ev.type === 'laser_hit' ? 0xc42828 : 0xd64515,
          20
        );
        break;
      }
      case 'battery_empty': {
        this.eventDuration = 0.5;
        this.drone.setStatusColor(0xc42828, 0.9);
        break;
      }
      case 'victory': {
        this.eventDuration = 0.8;
        this.victoryMode = true;
        this.drone.setStatusColor(0x1f7a4c, 1.4);
        this.spawnSparks(this.drone.root.position.x, 0.8, this.drone.root.position.z, 0x1f7a4c, 22);
        this.spawnSparks(this.drone.root.position.x, 0.9, this.drone.root.position.z, 0xd64515, 14);
        this.spawnRing(this.drone.root.position.x, 0.2, this.drone.root.position.z, 0x1f7a4c, 2.6, 0.85, 0.8);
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
        pitch = -Math.sin(rawT * Math.PI) * 0.22;
        alt = 0.68 + Math.sin(rawT * Math.PI) * 0.055 + hoverBob * 0.4;
        this.currentThrottle = 0.85;
        break;
      }
      case 'turn': {
        const eased = easeOutCubic(rawT);
        const delta = shortestAngleDelta(this.animStartYaw, this.animEndYaw);
        this.currentYaw = this.animStartYaw + delta * eased;
        roll = -Math.sign(delta) * Math.sin(rawT * Math.PI) * 0.14;
        this.currentThrottle = 0.6;
        break;
      }
      case 'pickup':
      case 'drop': {
        const dip = Math.sin(rawT * Math.PI);
        alt = 0.68 - dip * 0.16;
        this.drone.beamMat.opacity = dip * 0.36;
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
        const lunge = rawT < 0.35 ? rawT / 0.35 : 1 - (rawT - 0.35) / 0.65;
        this.drone.root.position.lerpVectors(this.animStartPos, this.animEndPos, Math.max(0, lunge));
        pitch = lunge * 0.25;
        roll = Math.sin(rawT * Math.PI * 6) * 0.2 * (1 - rawT);
        this.currentThrottle = 0.9;
        break;
      }
      case 'battery_empty': {
        alt = 0.68 - easeInOutCubic(rawT) * 0.42;
        roll = Math.sin(rawT * Math.PI * 3) * 0.1;
        this.currentThrottle = 0.02;
        break;
      }
      case 'victory': {
        alt = 0.68 + easeInOutCubic(rawT) * 0.28 + hoverBob;
        this.currentYaw = this.animStartYaw + easeInOutCubic(rawT) * Math.PI * 2;
        this.currentThrottle = 0.85;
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

  private spawnSparks(x: number, y: number, z: number, hex: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.5;
      this.fxGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 1.5 + Math.random() * 2.5,
        vz: Math.sin(angle) * spd,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.4,
        gravity: 6.5,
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
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 32), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.fxGroup.add(mesh);
    this.rings.push({ mesh, life: 0, maxLife, maxScale, riseSpeed });
  }

  private updateFX(dt: number): void {
    for (const r of this.goalRings) {
      r.rotation.z += dt * 1.0;
      r.position.y = 0.26 + Math.sin(this.elapsed * 2.2) * 0.04;
    }

    for (const r of this.chargerRings) {
      r.rotation.y += dt * 1.4;
    }

    const dzPulse = 1 + Math.sin(this.elapsed * 2.6) * 0.05;
    for (const m of this.dropzoneMarkers) {
      m.scale.set(dzPulse, dzPulse, 1);
    }

    for (const vis of this.packageMap.values()) {
      if (vis.group.parent === this.arenaGroup) {
        vis.group.rotation.y += dt * 0.75;
      } else {
        vis.group.rotation.y = 0;
      }
    }

    for (const gate of this.gateMap.values()) {
      gate.barrierGroup.position.y += (gate.targetY - gate.barrierGroup.position.y) * Math.min(1, dt * 10);
      gate.barrierGroup.visible = gate.barrierGroup.position.y > -0.76;
    }

    for (const fog of this.fogMap.values()) {
      const targetOp = fog.userData.targetOpacity as number | undefined;
      if (targetOp !== undefined) {
        const mat = fog.material as THREE.MeshStandardMaterial;
        mat.opacity += (targetOp - mat.opacity) * Math.min(1, dt * 7);
        fog.visible = mat.opacity > 0.03;
      }
    }

    for (const laser of this.laserMap.values()) {
      if (laser.beamGlow.visible) {
        const pulse = 0.45 + Math.sin(this.elapsed * 16) * 0.14;
        (laser.beamGlow.material as THREE.MeshBasicMaterial).opacity = pulse;
      }
    }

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
      p.mesh.rotation.x += dt * 5;
      p.mesh.rotation.y += dt * 4;
      const ratio = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(ratio);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio;
    }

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
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.72;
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
      const bob = (this.drone.body.userData.hoverOffset as number) ?? 0;
      const microRoll = (this.drone.body.userData.microRoll as number) ?? 0;
      const microPitch = (this.drone.body.userData.microPitch as number) ?? 0;
      const baseAlt = this.victoryMode ? 0.94 : 0.68;
      this.drone.body.position.y += (baseAlt + bob - this.drone.body.position.y) * Math.min(1, dt * 8);
      this.drone.body.rotation.order = 'YXZ';
      this.drone.body.rotation.x += (microPitch - this.drone.body.rotation.x) * Math.min(1, dt * 8);
      this.drone.body.rotation.z += (microRoll - this.drone.body.rotation.z) * Math.min(1, dt * 8);
      if (this.victoryMode) {
        this.currentYaw += dt * 0.65;
      }
      this.drone.body.rotation.y = this.currentYaw;
    }

    this.updateFX(dt);

    if (this.cameraResetAnim) {
      this.cameraResetAnim.t = Math.min(1, this.cameraResetAnim.t + dt * 2.6);
      const e = easeInOutCubic(this.cameraResetAnim.t);
      this.camera.position.lerpVectors(this.cameraResetAnim.startPos, this.homeCamPos, e);
      this.controls.target.lerpVectors(this.cameraResetAnim.startTarget, this.homeTarget, e);
      if (this.cameraResetAnim.t >= 1) {
        this.cameraResetAnim = null;
      }
    }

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

    if (this.level) {
      this.computeFitCamera();
      if (!this.userAdjustedCamera) {
        this.camera.position.copy(this.homeCamPos);
        this.controls.target.copy(this.homeTarget);
        this.controls.update();
      }
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
