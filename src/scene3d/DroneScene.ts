import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  CameraMode,
  Direction,
  GhostStep,
  LevelDef,
  PackageWeight,
  SimEvent,
  UiMode,
  WindMode,
  WorldSnapshot,
  WorldThemeId,
} from '../types';
import { charToTile, DIR_DELTAS, posKey } from '../engine/simulator';
import { createDroneRig, DroneRig } from './DroneModel';
import { getWorldTheme, WorldThemeMeta } from './themes';
import {
  getSharedPropTextures,
  getThemePBRTextures,
  PBRSurface,
  SharedPropTextures,
} from './textures';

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
  warningDashes: THREE.Group;
  emitterMats: THREE.MeshStandardMaterial[];
  statusPrisms: THREE.Mesh[];
}

interface GateVisual {
  key: string;
  barrierGroup: THREE.Group;
  targetY: number;
  timerPips: THREE.Mesh[];
  maxDuration: number;
}

interface SwitchVisual {
  key: string;
  buttonMesh: THREE.Mesh;
  buttonMat: THREE.MeshStandardMaterial;
}

interface ScanZoneVisual {
  key: string;
  ring: THREE.Mesh;
  ringMat: THREE.MeshStandardMaterial;
  core: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  scanned: boolean;
}

interface WindVisual {
  group: THREE.Group;
  streaks: THREE.Mesh[];
  dir: Direction;
  mode: WindMode;
}

interface PackageVisual {
  id: string;
  group: THREE.Group;
  accentMat: THREE.MeshStandardMaterial;
  baseColor: number;
  weight: PackageWeight;
}

export interface SceneCallbacks {
  onEventStart?: (event: SimEvent, index: number, total: number) => void;
  onSnapshot?: (snapshot: WorldSnapshot) => void;
  onPlaybackEnd?: (completedAll: boolean) => void;
  onContextLostChange?: (lost: boolean) => void;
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

/**
 * C1-continuous cubic Hermite progress curve for chained drone moves:
 * preserves constant cruising velocity across consecutive straight tiles
 * instead of braking to a full stop on every tile boundary.
 */
function evalHermiteMove(t: number, prevMove: boolean, nextMove: boolean): number {
  const m0 = prevMove ? 1 : 0;
  const m1 = nextMove ? 1 : 0;
  if (m0 === 1 && m1 === 1) return t;
  const t2 = t * t;
  const t3 = t2 * t;
  return (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) + (t3 - t2) * m1;
}

/** Frame-rate-independent exponential damping factor. */
function expLerp(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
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
  private pausedForHiddenTab = false;
  private contextLost = false;

  // Lights & Atmospheric Backdrop
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private skyDome!: THREE.Mesh;
  private skyMat!: THREE.MeshBasicMaterial;
  private motePoints: THREE.Points | null = null;
  private moteMat: THREE.PointsMaterial | null = null;
  private moteSpeeds: Float32Array = new Float32Array(0);
  private perimeterBeacons: THREE.MeshStandardMaterial[] = [];
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  private arenaGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private trailGroup = new THREE.Group();

  private drone: DroneRig;
  private rivalDrone: DroneRig;
  private rivalYaw = 0;
  private ghostGroup: THREE.Group;
  private ghostTrace: GhostStep[] = [];
  private ghostEnabled = false;

  // Next-tile target telemetry indicator (color + shape independent)
  private nextTileGroup: THREE.Group;
  private nextTileBracketMat: THREE.MeshBasicMaterial;
  private nextTileCrossGroup: THREE.Group;

  private level: LevelDef | null = null;
  private lastSnapshot: WorldSnapshot | null = null;
  private themeId: WorldThemeId = 'lab';
  private uiMode: UiMode = 'light';
  private activeTheme: WorldThemeMeta = getWorldTheme('lab');

  private offsetX = 0;
  private offsetZ = 0;
  private boardWorldW = 8;
  private boardWorldD = 6;

  private packageMap = new Map<string, PackageVisual>();
  private laserMap = new Map<string, LaserVisual>();
  private gateMap = new Map<string, GateVisual>();
  private switchMap = new Map<string, SwitchVisual>();
  private scanZoneMap = new Map<string, ScanZoneVisual>();
  private windVisuals: WindVisual[] = [];
  private fogMap = new Map<string, THREE.Mesh>();
  private goalRings: THREE.Mesh[] = [];
  private chargerRings: THREE.Mesh[] = [];
  private dropzoneMarkers: THREE.Mesh[] = [];

  // Shared reusable FX geometries & materials
  private particles: Particle[] = [];
  private rings: ExpandingRing[] = [];
  private sparkGeo = new THREE.OctahedronGeometry(0.045, 0);
  private ringGeo = new THREE.RingGeometry(0.28, 0.36, 28);
  private trailGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.018, 10);
  private sharedTileGeo = new THREE.BoxGeometry(TILE_SIZE - 0.03, 0.06, TILE_SIZE - 0.03);
  private sharedWallBaseGeo = new THREE.BoxGeometry(1.16, 0.09, 1.16);
  private sharedWallGeo = new THREE.BoxGeometry(1.1, 0.5, 1.1);
  private sharedWallCapGeo = new THREE.BoxGeometry(1.02, 0.075, 1.02);
  private sharedTex: SharedPropTextures;

  private trailNormalMat = new THREE.MeshBasicMaterial({
    color: 0xd64515,
    transparent: true,
    opacity: 0.48,
  });
  private trailCargoMat = new THREE.MeshBasicMaterial({
    color: 0xd97706,
    transparent: true,
    opacity: 0.62,
  });
  private trailBoostMat = new THREE.MeshBasicMaterial({
    color: 0x1f7a4c,
    transparent: true,
    opacity: 0.62,
  });

  // Camera modes & smooth framing
  private cameraMode: CameraMode = 'orbit';
  private homeCamPos = new THREE.Vector3(0, 8, 8);
  private homeTarget = new THREE.Vector3(0, 0.16, 0);
  private topDownCamPos = new THREE.Vector3(0, 12, 0.15);
  private userAdjustedCamera = false;
  private cameraResetAnim: {
    t: number;
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endPos: THREE.Vector3;
    endTarget: THREE.Vector3;
  } | null = null;
  private shakeIntensity = 0;

  // Timeline playback state
  private callbacks: SceneCallbacks;
  private events: SimEvent[] = [];
  private initialSnapshot: WorldSnapshot | null = null;
  private eventIdx = -1;
  private activeEvent: SimEvent | null = null;
  private eventElapsed = 0;
  private eventDuration = 0.4;
  private isPlaying = false;
  private stepOnceMode = false;
  private speed = 1;

  // Smooth drone animation interpolation
  private animStartPos = new THREE.Vector3();
  private animEndPos = new THREE.Vector3();
  private animStartYaw = 0;
  private animEndYaw = 0;
  private currentYaw = 0;
  private currentThrottle = 0.2;
  private victoryMode = false;
  private carriedPackageId: string | null = null;
  private prevMoveChained = false;
  private nextMoveChained = false;

  // Stabilized gimbal camera state for silky FPV / Follow flight
  private camYaw = 0;
  private camPitch = -0.1;
  private camRoll = 0;
  private camTargetQuat = new THREE.Quaternion();
  private camEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.pausedForHiddenTab = true;
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else if (this.pausedForHiddenTab && !this.contextLost) {
      this.pausedForHiddenTab = false;
      this.clock.getDelta();
      this.animate();
    }
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.callbacks.onContextLostChange?.(true);
  };

  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    this.setupEnvironment();
    if (this.level && this.lastSnapshot) {
      this.rebuildArenaGeometry(this.level);
      this.applySnapshotImmediate(this.lastSnapshot);
    }
    this.clock.getDelta();
    this.animate();
    this.callbacks.onContextLostChange?.(false);
  };

  constructor(container: HTMLElement, callbacks: SceneCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.activeTheme.palette.lightBg);
    this.scene.fog = new THREE.Fog(this.activeTheme.palette.lightBg, 19, 50);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 140);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.sharedTex = getSharedPropTextures();

    this.setupEnvironment();
    this.setupLights();
    this.setupSkyAndMotes();

    this.scene.add(this.arenaGroup);
    this.scene.add(this.trailGroup);
    this.scene.add(this.fxGroup);

    this.drone = createDroneRig();
    this.drone.applyTheme(this.activeTheme);
    this.scene.add(this.drone.root);

    this.rivalDrone = createDroneRig();
    this.rivalDrone.applyTheme({
      ...this.activeTheme,
      droneLivery: {
        chassis: 0x1e293b,
        canopy: 0x334155,
        frontRing: 0x2563eb,
        rearRing: 0x0f172a,
        trim: 0x0284c7,
        optic: 0x38bdf8,
        strobe: false,
      },
    });
    this.rivalDrone.root.visible = false;
    this.scene.add(this.rivalDrone.root);

    this.ghostGroup = this.buildGhostDrone();
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);

    const nextTileBuilt = this.buildNextTileIndicator();
    this.nextTileGroup = nextTileBuilt.group;
    this.nextTileBracketMat = nextTileBuilt.mat;
    this.nextTileCrossGroup = nextTileBuilt.crossGroup;
    this.scene.add(this.nextTileGroup);

    // Constrained OrbitControls — rotates around vertical Y axis (+/-75°), never full 360°
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.minAzimuthAngle = -Math.PI * 0.42;
    this.controls.maxAzimuthAngle = Math.PI * 0.42;
    this.controls.minPolarAngle = Math.PI * 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.minDistance = 4.0;
    this.controls.maxDistance = 26;

    this.controls.addEventListener('start', () => {
      this.cameraResetAnim = null;
      this.userAdjustedCamera = true;
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    this.animate();
  }

  private buildGhostDrone(): THREE.Group {
    const root = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.36,
      wireframe: false,
      depthWrite: false,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), mat);
    core.scale.set(1.2, 0.55, 1.4);
    core.position.y = 0.68;
    root.add(core);

    const armGeo = new THREE.BoxGeometry(0.76, 0.035, 0.045);
    const arm1 = new THREE.Mesh(armGeo, mat);
    arm1.rotation.y = Math.PI / 4;
    arm1.position.y = 0.68;
    const arm2 = new THREE.Mesh(armGeo, mat);
    arm2.rotation.y = -Math.PI / 4;
    arm2.position.y = 0.68;
    root.add(arm1, arm2);

    const ringGeo = new THREE.TorusGeometry(0.14, 0.015, 6, 16);
    for (const [rx, rz] of [
      [-0.27, -0.27],
      [0.27, -0.27],
      [-0.27, 0.27],
      [0.27, 0.27],
    ]) {
      const r = new THREE.Mesh(ringGeo, mat);
      r.rotation.x = Math.PI / 2;
      r.position.set(rx, 0.72, rz);
      root.add(r);
    }
    return root;
  }

  private buildNextTileIndicator(): {
    group: THREE.Group;
    mat: THREE.MeshBasicMaterial;
    crossGroup: THREE.Group;
  } {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1f7a4c,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });

    const segLong = new THREE.BoxGeometry(0.32, 0.025, 0.055);
    const segShort = new THREE.BoxGeometry(0.055, 0.025, 0.32);
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (const [sx, sz] of corners) {
      const h = new THREE.Mesh(segLong, mat);
      h.position.set(sx * 0.34, 0.05, sz * 0.48);
      const v = new THREE.Mesh(segShort, mat);
      v.position.set(sx * 0.48, 0.05, sz * 0.34);
      group.add(h, v);
    }

    // Diagonal X cross (shown when target tile is blocked or laser active — accessible without color alone)
    const crossGroup = new THREE.Group();
    const diagGeo = new THREE.BoxGeometry(0.76, 0.025, 0.06);
    const d1 = new THREE.Mesh(diagGeo, mat);
    d1.rotation.y = Math.PI / 4;
    d1.position.y = 0.055;
    const d2 = new THREE.Mesh(diagGeo, mat);
    d2.rotation.y = -Math.PI / 4;
    d2.position.y = 0.055;
    crossGroup.add(d1, d2);
    crossGroup.visible = false;
    group.add(crossGroup);

    group.visible = false;
    return { group, mat, crossGroup };
  }

  private setupEnvironment(): void {
    this.envRenderTarget?.dispose();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x283240);

    // Overhead twin studio/hangar light strips for crisp specular reflections on brushed metal & carbon fiber
    const stripMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    for (const zOff of [-5, 5]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(22, 4.5), stripMat);
      strip.position.set(0, 13, zOff);
      strip.rotation.x = Math.PI / 2;
      envScene.add(strip);
    }

    const warmPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 7),
      new THREE.MeshBasicMaterial({ color: 0xffe8c8, side: THREE.DoubleSide })
    );
    warmPanel.position.set(-14, 5.5, 8);
    warmPanel.lookAt(0, 0, 0);
    envScene.add(warmPanel);

    const coolPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 7),
      new THREE.MeshBasicMaterial({ color: 0xc5defa, side: THREE.DoubleSide })
    );
    coolPanel.position.set(14, 6.5, -8);
    coolPanel.lookAt(0, 0, 0);
    envScene.add(coolPanel);

    const floorBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshBasicMaterial({ color: 0x3b4452, side: THREE.DoubleSide })
    );
    floorBounce.position.set(0, -6, 0);
    floorBounce.rotation.x = -Math.PI / 2;
    envScene.add(floorBounce);

    const envRT = pmrem.fromScene(envScene, 0.035);
    this.envRenderTarget = envRT;
    this.scene.environment = envRT.texture;
    pmrem.dispose();
  }

  private setupLights(): void {
    this.hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x7c8a9a, 1.05);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff8ef, 2.0);
    this.keyLight.position.set(9, 18, 11);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 48;
    this.keyLight.shadow.bias = -0.0003;
    this.keyLight.shadow.normalBias = 0.024;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xb9d4f5, 0.88);
    this.rimLight.position.set(-11, 10, -9);
    this.scene.add(this.rimLight);
  }

  private setupSkyAndMotes(): void {
    const tex = getThemePBRTextures(this.themeId, this.uiMode);
    this.skyMat = new THREE.MeshBasicMaterial({
      map: tex.skyBackdrop,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(68, 28, 18), this.skyMat);
    this.scene.add(this.skyDome);

    // Lightweight drifting atmospheric motes (dust/snow/pollen) for spatial depth
    const count = 72;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 1] = 0.4 + Math.random() * 5.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 18;
      speeds[i] = 0.14 + Math.random() * 0.24;
    }
    this.moteSpeeds = speeds;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.moteMat = new THREE.PointsMaterial({
      map: this.sharedTex.moteSprite,
      color: this.activeTheme.lighting.moteLight,
      size: 0.15,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.motePoints = new THREE.Points(geo, this.moteMat);
    this.scene.add(this.motePoints);
  }

  private applyLightingForTheme(): void {
    const dark = this.uiMode === 'dark';
    const bgHex = dark ? this.activeTheme.palette.darkBg : this.activeTheme.palette.lightBg;
    (this.scene.background as THREE.Color).setHex(bgHex);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.setHex(bgHex);
      this.scene.fog.near = dark ? 16 : 20;
      this.scene.fog.far = dark ? 44 : 52;
    }

    const l = this.activeTheme.lighting;
    if (dark) {
      this.hemiLight.color.setHex(0xd4dde8);
      this.hemiLight.groundColor.setHex(0x1b2028);
      this.hemiLight.intensity = 0.92;
      this.keyLight.color.setHex(l.darkKey);
      this.keyLight.intensity = 2.15;
      this.rimLight.color.setHex(l.darkRim);
      this.rimLight.intensity = 0.98;
      this.renderer.toneMappingExposure = 1.15;
    } else {
      this.hemiLight.color.setHex(0xffffff);
      this.hemiLight.groundColor.setHex(0x8e9baa);
      this.hemiLight.intensity = 1.04;
      this.keyLight.color.setHex(l.lightKey);
      this.keyLight.intensity = 1.92;
      this.rimLight.color.setHex(l.lightRim);
      this.rimLight.intensity = 0.78;
      this.renderer.toneMappingExposure = 1.06;
    }

    if (this.skyMat) {
      this.skyMat.map = getThemePBRTextures(this.themeId, this.uiMode).skyBackdrop;
      this.skyMat.needsUpdate = true;
    }
    if (this.moteMat) {
      this.moteMat.color.setHex(dark ? l.moteDark : l.moteLight);
      this.moteMat.opacity = dark ? 0.36 : 0.28;
    }
    this.trailNormalMat.color.setHex(this.activeTheme.palette.trail);
  }

  private gridToWorld(gx: number, gy: number): THREE.Vector3 {
    return new THREE.Vector3(gx * TILE_SIZE - this.offsetX, 0, gy * TILE_SIZE - this.offsetZ);
  }

  private disposeGroup(group: THREE.Group, preserveSharedGeos = true): void {
    const sharedSet = new Set<THREE.BufferGeometry>([
      this.sparkGeo,
      this.ringGeo,
      this.trailGeo,
      this.sharedTileGeo,
      this.sharedWallBaseGeo,
      this.sharedWallGeo,
      this.sharedWallCapGeo,
    ]);
    const sharedMats = new Set<THREE.Material>([
      this.trailNormalMat,
      this.trailCargoMat,
      this.trailBoostMat,
    ]);

    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && (!preserveSharedGeos || !sharedSet.has(mesh.geometry))) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!sharedMats.has(m)) {
            m.dispose();
          }
        }
      }
    });

    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
  }

  setAppearance(themeId: WorldThemeId, uiMode: UiMode): void {
    if (this.themeId === themeId && this.uiMode === uiMode) return;
    this.themeId = themeId;
    this.uiMode = uiMode;
    this.activeTheme = getWorldTheme(themeId);
    this.drone.applyTheme(this.activeTheme);
    this.applyLightingForTheme();

    if (this.level && this.lastSnapshot) {
      const prevCam = this.camera.position.clone();
      const prevTarget = this.controls.target.clone();
      const prevAdjusted = this.userAdjustedCamera;
      this.rebuildArenaGeometry(this.level);
      this.applySnapshotImmediate(this.lastSnapshot);
      if (prevAdjusted && (this.cameraMode === 'orbit' || this.cameraMode === 'topdown')) {
        this.camera.position.copy(prevCam);
        this.controls.target.copy(prevTarget);
        this.controls.update();
        this.userAdjustedCamera = true;
      }
    }
  }

  private computeFitCamera(): void {
    const aspect = Math.max(0.45, this.camera.aspect);
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);

    const dir = new THREE.Vector3(0.22, 0.85, 0.84).normalize();
    const padW = this.boardWorldW * 1.18;
    const padD = this.boardWorldD * 1.18;
    const apparentHeight = padD * 0.7 + 1.55;
    const apparentWidth = padW * 1.06 + padD * 0.18;

    const distForHeight = apparentHeight / (2 * Math.tan(vFov / 2));
    const distForWidth = apparentWidth / (2 * Math.tan(hFov / 2));
    const dist = Math.max(6.4, distForHeight, distForWidth);

    this.homeTarget.set(0, 0.2, 0);
    this.homeCamPos.copy(this.homeTarget).addScaledVector(dir, dist);

    // Tactical top-down fit distance
    const topH = (this.boardWorldD * 1.14) / (2 * Math.tan(vFov / 2));
    const topW = (this.boardWorldW * 1.14) / (2 * Math.tan(hFov / 2));
    this.topDownCamPos.set(0, Math.max(7.2, topH, topW), 0.14);

    this.controls.minDistance = Math.max(3.6, dist * 0.42);
    this.controls.maxDistance = Math.max(22, dist * 1.95);
  }

  loadLevel(level: LevelDef, initialSnapshot: WorldSnapshot): void {
    this.level = level;
    this.initialSnapshot = initialSnapshot;
    this.stopPlayback();
    this.disposeGroup(this.trailGroup);
    this.disposeGroup(this.fxGroup);
    this.particles = [];
    this.rings = [];
    this.victoryMode = false;
    this.userAdjustedCamera = false;

    this.offsetX = ((level.width - 1) * TILE_SIZE) / 2;
    this.offsetZ = ((level.height - 1) * TILE_SIZE) / 2;
    this.boardWorldW = level.width * TILE_SIZE + 0.55;
    this.boardWorldD = level.height * TILE_SIZE + 0.55;

    const shadowHalf = Math.max(this.boardWorldW, this.boardWorldD) * 0.88 + 1.5;
    this.keyLight.shadow.camera.left = -shadowHalf;
    this.keyLight.shadow.camera.right = shadowHalf;
    this.keyLight.shadow.camera.top = shadowHalf;
    this.keyLight.shadow.camera.bottom = -shadowHalf;
    this.keyLight.shadow.camera.updateProjectionMatrix();

    this.applyLightingForTheme();
    this.rebuildArenaGeometry(level);

    this.computeFitCamera();
    if (this.cameraMode === 'topdown') {
      this.camera.position.copy(this.topDownCamPos);
      this.controls.target.set(0, 0, 0);
      this.controls.update();
    } else if (this.cameraMode === 'orbit') {
      this.camera.position.copy(this.homeCamPos);
      this.controls.target.copy(this.homeTarget);
      this.controls.update();
    }

    this.applySnapshotImmediate(initialSnapshot);
  }

  private makePBRMat(
    surface: PBRSurface,
    opts: {
      metalness?: number;
      roughness?: number;
      bumpScale?: number;
      color?: number;
      emissive?: number;
      emissiveIntensity?: number;
    } = {}
  ): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: opts.color ?? 0xffffff,
      map: surface.map,
      bumpMap: surface.bumpMap,
      bumpScale: opts.bumpScale ?? 0.028,
      roughnessMap: surface.roughnessMap,
      emissiveMap: surface.emissiveMap,
      emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : undefined,
      emissiveIntensity: opts.emissiveIntensity ?? (surface.emissiveMap ? 0.9 : 0),
      metalness: opts.metalness ?? 0.25,
      roughness: opts.roughness ?? 0.85,
    });
  }

  private rebuildArenaGeometry(level: LevelDef): void {
    this.disposeGroup(this.drone.cargoMount);
    this.disposeGroup(this.arenaGroup);

    this.packageMap.clear();
    this.laserMap.clear();
    this.gateMap.clear();
    this.switchMap.clear();
    this.scanZoneMap.clear();
    this.windVisuals = [];
    this.fogMap.clear();
    this.goalRings = [];
    this.chargerRings = [];
    this.dropzoneMarkers = [];
    this.perimeterBeacons = [];
    this.carriedPackageId = null;

    const pal = this.activeTheme.palette;
    const tex = getThemePBRTextures(this.themeId, this.uiMode);
    const dark = this.uiMode === 'dark';

    // 1. Grounded World Apron Deck, Textured Arena Plinth & Theme Environment Architecture
    this.buildWorldSurroundings(tex, dark);

    // Timed gate durations lookup
    const gateDurations = new Map<string, number>();
    for (const lk of level.links ?? []) {
      if (lk.duration && lk.duration > 0) {
        gateDurations.set(posKey(lk.gatePos.x, lk.gatePos.y), lk.duration);
      }
    }

    // 2. Collect tile & wall positions for InstancedMesh batching
    const floorEven: THREE.Vector3[] = [];
    const floorOdd: THREE.Vector3[] = [];
    const wallPositions: THREE.Vector3[] = [];

    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const ch = level.grid[y][x];
        const tileType = charToTile(ch);
        const pos = this.gridToWorld(x, y);

        if ((x + y) % 2 === 0) floorEven.push(pos);
        else floorOdd.push(pos);

        if (tileType === 'wall') {
          wallPositions.push(pos);
        } else if (tileType === 'goal') {
          this.buildGoalProp(pos.x, pos.z, tex.helipad);
        } else if (tileType === 'dropzone') {
          this.buildDropzoneProp(pos.x, pos.z, tex.dropzone);
        } else if (tileType === 'charger') {
          this.buildChargerProp(pos.x, pos.z, tex.charger);
        } else if (tileType === 'switch') {
          this.buildSwitchProp(x, y, pos.x, pos.z);
        } else if (tileType === 'gate') {
          this.buildGateProp(x, y, pos.x, pos.z, gateDurations.get(posKey(x, y)) ?? 0);
        } else if (tileType === 'scanzone') {
          this.buildScanZoneProp(x, y, pos.x, pos.z);
        }

        if (level.fogOfWar) {
          const fogMesh = new THREE.Mesh(
            new THREE.BoxGeometry(TILE_SIZE + 0.02, 1.12, TILE_SIZE + 0.02),
            new THREE.MeshStandardMaterial({
              map: tex.fogCube,
              roughness: 0.78,
              metalness: 0.08,
              transparent: true,
              opacity: 0.94,
            })
          );
          fogMesh.position.set(pos.x, 0.56, pos.z);
          this.arenaGroup.add(fogMesh);
          this.fogMap.set(posKey(x, y), fogMesh);
        }
      }
    }

    const dummy = new THREE.Object3D();

    if (floorEven.length > 0) {
      const matA = this.makePBRMat(tex.floorA, {
        metalness: this.themeId === 'lab' ? 0.22 : 0.12,
        roughness: 0.88,
        bumpScale: this.themeId === 'rescue' ? 0.042 : 0.03,
      });
      const instA = new THREE.InstancedMesh(this.sharedTileGeo, matA, floorEven.length);
      instA.receiveShadow = true;
      floorEven.forEach((p, i) => {
        dummy.position.set(p.x, -0.03, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        instA.setMatrixAt(i, dummy.matrix);
      });
      instA.instanceMatrix.needsUpdate = true;
      this.arenaGroup.add(instA);
    }

    if (floorOdd.length > 0) {
      const matB = this.makePBRMat(tex.floorB, {
        metalness: this.themeId === 'lab' ? 0.22 : 0.12,
        roughness: 0.88,
        bumpScale: this.themeId === 'rescue' ? 0.042 : 0.03,
      });
      const instB = new THREE.InstancedMesh(this.sharedTileGeo, matB, floorOdd.length);
      instB.receiveShadow = true;
      floorOdd.forEach((p, i) => {
        dummy.position.set(p.x, -0.03, p.z);
        dummy.updateMatrix();
        instB.setMatrixAt(i, dummy.matrix);
      });
      instB.instanceMatrix.needsUpdate = true;
      this.arenaGroup.add(instB);
    }

    if (wallPositions.length > 0) {
      // Heavy anchor skirt at wall base for strong architectural grounding
      const wallBaseMat = this.makePBRMat(this.sharedTex.diamondPlate, {
        color: dark ? 0x454d58 : 0x5c6674,
        metalness: 0.48,
        roughness: 0.65,
        bumpScale: 0.025,
      });
      const wallSideMat = this.makePBRMat(tex.wallSide, {
        metalness: this.themeId === 'logistics' ? 0.46 : this.themeId === 'lab' ? 0.36 : 0.14,
        roughness: this.themeId === 'eco' ? 0.92 : 0.72,
        bumpScale: this.themeId === 'logistics' ? 0.055 : 0.042,
      });
      const wallCapMat = this.makePBRMat(tex.wallCap, {
        metalness: this.themeId === 'lab' || this.themeId === 'logistics' ? 0.34 : 0.14,
        roughness: 0.74,
        bumpScale: 0.034,
      });

      const baseInst = new THREE.InstancedMesh(this.sharedWallBaseGeo, wallBaseMat, wallPositions.length);
      baseInst.castShadow = true;
      baseInst.receiveShadow = true;

      const wallInst = new THREE.InstancedMesh(this.sharedWallGeo, wallSideMat, wallPositions.length);
      wallInst.castShadow = true;
      wallInst.receiveShadow = true;

      const capInst = new THREE.InstancedMesh(this.sharedWallCapGeo, wallCapMat, wallPositions.length);
      capInst.castShadow = true;
      capInst.receiveShadow = true;

      wallPositions.forEach((p, i) => {
        dummy.position.set(p.x, 0.045, p.z);
        dummy.updateMatrix();
        baseInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, 0.31, p.z);
        dummy.updateMatrix();
        wallInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, 0.595, p.z);
        dummy.updateMatrix();
        capInst.setMatrixAt(i, dummy.matrix);
      });
      baseInst.instanceMatrix.needsUpdate = true;
      wallInst.instanceMatrix.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      this.arenaGroup.add(baseInst);
      this.arenaGroup.add(wallInst);
      this.arenaGroup.add(capInst);
    }

    // 3. Switch-to-Gate Conduits (armored insulated cables)
    for (const link of level.links ?? []) {
      const p1 = this.gridToWorld(link.switchPos.x, link.switchPos.y);
      const p2 = this.gridToWorld(link.gatePos.x, link.gatePos.y);
      const pts = [
        new THREE.Vector3(p1.x, 0.025, p1.z),
        new THREE.Vector3(p1.x, 0.025, p2.z),
        new THREE.Vector3(p2.x, 0.025, p2.z),
      ];
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.04);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 22, 0.036, 8, false),
        new THREE.MeshStandardMaterial({
          color: link.duration ? 0xd97706 : pal.conduit,
          emissive: link.duration ? 0xd97706 : pal.conduit,
          emissiveIntensity: 0.25,
          roughness: 0.35,
          metalness: 0.35,
        })
      );
      this.arenaGroup.add(tube);
    }

    // 4. Wind / Air Current Zones
    for (const wind of level.winds ?? []) {
      this.buildWindProp(wind.x, wind.y, wind.dir, wind.mode);
    }

    // 5. Lasers
    for (const laser of level.lasers ?? []) {
      this.buildLaserProp(laser.id, laser.x, laser.y, laser.axis);
    }

    // 6. Cargo Props (Standard / Heavy / Fragile)
    for (const pkg of level.packages ?? []) {
      this.buildPackageProp(pkg.id, pkg.x, pkg.y, pkg.color, pkg.weight ?? 'standard');
    }
  }

  private buildWorldSurroundings(tex: ReturnType<typeof getThemePBRTextures>, dark: boolean): void {
    const pal = this.activeTheme.palette;

    // 1. Expansive Grounded World Floor / Apron fading smoothly into themed distance fog
    const apronMat = this.makePBRMat(tex.apron, {
      metalness: this.themeId === 'lab' ? 0.16 : 0.06,
      roughness: 0.92,
      bumpScale: 0.048,
    });
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(76, 76), apronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.39;
    apron.receiveShadow = true;
    this.arenaGroup.add(apron);

    // 2. Heavy Textured Arena Plinth (riveted steel sides + solid deck top)
    const plinthTopMat = new THREE.MeshStandardMaterial({
      color: dark ? 0x1e2228 : pal.plinth,
      map: this.sharedTex.diamondPlate.map,
      bumpMap: this.sharedTex.diamondPlate.bumpMap,
      bumpScale: 0.02,
      roughnessMap: this.sharedTex.diamondPlate.roughnessMap,
      metalness: 0.45,
      roughness: 0.72,
    });
    const plinthSideMat = this.makePBRMat(tex.plinthSide, {
      metalness: 0.45,
      roughness: 0.68,
      bumpScale: 0.038,
    });
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(this.boardWorldW + 0.22, 0.36, this.boardWorldD + 0.22),
      [plinthSideMat, plinthSideMat, plinthTopMat, plinthTopMat, plinthSideMat, plinthSideMat]
    );
    plinth.position.y = -0.2;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.arenaGroup.add(plinth);

    // Outer stepped foundation curb on the apron
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(this.boardWorldW + 0.68, 0.08, this.boardWorldD + 0.68),
      new THREE.MeshStandardMaterial({
        color: dark ? 0x22272f : 0x56606d,
        map: this.sharedTex.diamondPlate.map,
        bumpMap: this.sharedTex.diamondPlate.bumpMap,
        bumpScale: 0.022,
        metalness: 0.38,
        roughness: 0.72,
      })
    );
    curb.position.y = -0.35;
    curb.receiveShadow = true;
    this.arenaGroup.add(curb);

    // 3. Theme-Specific Perimeter Architecture (pure environmental framing outside gameplay tiles)
    const hx = this.boardWorldW * 0.5 + 0.78;
    const hz = this.boardWorldD * 0.5 + 0.78;
    const corners: [number, number][] = [
      [-hx, -hz],
      [hx, -hz],
      [-hx, hz],
      [hx, hz],
    ];

    const metalPostMat = this.makePBRMat(this.sharedTex.hazardMetal, {
      metalness: 0.6,
      roughness: 0.58,
      bumpScale: 0.025,
    });
    const darkSteelMat = this.makePBRMat(this.sharedTex.droneBrushed, {
      color: 0x2d3540,
      metalness: 0.68,
      roughness: 0.48,
      bumpScale: 0.015,
    });

    if (this.themeId === 'lab') {
      // Robotics Cleanroom Floodlight & Sensor Stanchions at corners
      for (const [cx, cz] of corners) {
        const g = new THREE.Group();
        g.position.set(cx, -0.39, cz);
        g.lookAt(0, -0.39, 0);

        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.22, 8), darkSteelMat);
        base.position.y = 0.11;
        base.castShadow = true;
        g.add(base);

        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.085, 1.85, 10), metalPostMat);
        mast.position.y = 1.05;
        mast.castShadow = true;
        g.add(mast);

        const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.24), darkSteelMat);
        head.position.set(0, 1.98, 0.12);
        head.rotation.x = 0.45;
        head.castShadow = true;
        g.add(head);

        const lampMat = new THREE.MeshStandardMaterial({
          color: 0xf8fafc,
          emissive: 0xdbeafe,
          emissiveIntensity: dark ? 1.5 : 0.8,
          roughness: 0.2,
        });
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.18), lampMat);
        lamp.position.set(0, 1.92, 0.14);
        lamp.rotation.x = 0.45;
        g.add(lamp);

        const beaconMat = new THREE.MeshStandardMaterial({
          color: pal.conduit,
          emissive: pal.conduit,
          emissiveIntensity: 0.9,
        });
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), beaconMat);
        beacon.position.set(0, 2.1, 0);
        g.add(beacon);
        this.perimeterBeacons.push(beaconMat);

        this.arenaGroup.add(g);
      }
    } else if (this.themeId === 'logistics') {
      // Industrial Safety Bollards + Decorative Freight Crates stacked on outer apron
      const bollardMat = this.makePBRMat(this.sharedTex.hazardMetal, {
        color: 0xf59e0b,
        metalness: 0.45,
        roughness: 0.55,
      });
      for (const [cx, cz] of corners) {
        const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.95, 12), bollardMat);
        bollard.position.set(cx, 0.08, cz);
        bollard.castShadow = true;
        bollard.receiveShadow = true;
        this.arenaGroup.add(bollard);

        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), darkSteelMat);
        cap.position.set(cx, 0.56, cz);
        this.arenaGroup.add(cap);
      }
      // Background cargo pallet stacks outside north/west edges
      const crateMat = this.makePBRMat(this.sharedTex.cardboard, {
        metalness: 0.06,
        roughness: 0.9,
        bumpScale: 0.025,
      });
      const stacks: [number, number, number, number][] = [
        [-hx - 0.9, -hz + 0.6, 0.72, 0.15],
        [-hx - 1.1, -hz + 1.5, 0.56, -0.25],
        [hx + 0.95, -hz + 0.4, 0.78, 0.3],
        [hx + 0.85, hz - 0.9, 0.62, -0.1],
      ];
      for (const [sx, sz, size, rot] of stacks) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.78, size * 0.9), crateMat);
        box.position.set(sx, -0.39 + size * 0.39, sz);
        box.rotation.y = rot;
        box.castShadow = true;
        box.receiveShadow = true;
        this.arenaGroup.add(box);
      }
    } else if (this.themeId === 'rescue') {
      // Emergency Rescue Beacon Tripods & Concrete Perimeter Bumpers
      for (const [cx, cz] of corners) {
        const g = new THREE.Group();
        g.position.set(cx, -0.39, cz);
        g.lookAt(0, -0.39, 0);

        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 0.55, 6), metalPostMat);
        stand.position.y = 0.275;
        stand.castShadow = true;
        g.add(stand);

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.45, 8), darkSteelMat);
        pole.position.y = 1.1;
        pole.castShadow = true;
        g.add(pole);

        const beaconMat = new THREE.MeshStandardMaterial({
          color: 0xc42828,
          emissive: 0xdc2626,
          emissiveIntensity: 1.4,
          roughness: 0.2,
        });
        const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 12), beaconMat);
        dome.position.y = 1.88;
        g.add(dome);
        this.perimeterBeacons.push(beaconMat);

        this.arenaGroup.add(g);
      }
    } else {
      // Eco-Patrol: Solar Telemetry Masts + Stylized Evergreen Pines & Mossy Boulders outside arena
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x563f2a, roughness: 0.92 });
      const foliageMat = new THREE.MeshStandardMaterial({
        color: dark ? 0x2a4f2d : 0x356939,
        roughness: 0.88,
      });
      const rockMat = this.makePBRMat(tex.floorA, {
        color: dark ? 0x5a635c : 0x8f978e,
        roughness: 0.94,
        metalness: 0.04,
        bumpScale: 0.05,
      });

      const treeSpots: [number, number, number][] = [
        [-hx - 1.1, -hz - 0.6, 1.15],
        [-hx - 1.6, 0.4, 0.92],
        [-hx - 0.9, hz + 0.8, 1.05],
        [hx + 1.1, -hz - 0.5, 1.2],
        [hx + 1.4, 0.8, 0.88],
        [hx + 0.95, hz + 0.7, 1.0],
        [0, -hz - 1.4, 1.08],
      ];
      for (const [tx, tz, sc] of treeSpots) {
        const tree = new THREE.Group();
        tree.position.set(tx, -0.39, tz);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * sc, 0.13 * sc, 0.7 * sc, 7), trunkMat);
        trunk.position.y = 0.35 * sc;
        trunk.castShadow = true;
        tree.add(trunk);

        const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.55 * sc, 1.05 * sc, 7), foliageMat);
        c1.position.y = 1.05 * sc;
        c1.castShadow = true;
        const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.42 * sc, 0.85 * sc, 7), foliageMat);
        c2.position.y = 1.62 * sc;
        c2.castShadow = true;
        tree.add(c1, c2);
        this.arenaGroup.add(tree);
      }

      // Mossy corner boulders
      for (const [cx, cz] of corners) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), rockMat);
        rock.scale.set(1.25, 0.68, 1.05);
        rock.position.set(cx * 1.02, -0.22, cz * 1.02);
        rock.rotation.set(cx, cz, 0.3);
        rock.castShadow = true;
        rock.receiveShadow = true;
        this.arenaGroup.add(rock);
      }
    }
  }

  private buildGoalProp(wx: number, wz: number, helipadTex: PBRSurface): void {
    const pal = this.activeTheme.palette;
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const padSideMat = this.makePBRMat(this.sharedTex.diamondPlate, {
      color: 0x3b4450,
      metalness: 0.55,
      roughness: 0.5,
      bumpScale: 0.02,
    });
    const padTopMat = this.makePBRMat(helipadTex, {
      metalness: 0.25,
      roughness: 0.68,
      bumpScale: 0.025,
    });
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.56, 0.07, 28),
      [padSideMat, padTopMat, padSideMat]
    );
    pad.position.y = 0.035;
    pad.receiveShadow = true;
    pad.castShadow = true;
    group.add(pad);

    // 4 Corner Approach Beacon LEDs around helipad flange
    const ledMat = new THREE.MeshStandardMaterial({
      color: pal.goalRing,
      emissive: pal.goalRing,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const led = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.05, 8), ledMat);
      led.position.set(Math.cos(a) * 0.51, 0.06, Math.sin(a) * 0.51);
      group.add(led);
    }

    const holoRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.43, 0.02, 8, 28),
      new THREE.MeshStandardMaterial({
        color: pal.goalRing,
        emissive: pal.goalRing,
        emissiveIntensity: 0.9,
      })
    );
    holoRing.rotation.x = Math.PI / 2;
    holoRing.position.y = 0.22;
    group.add(holoRing);
    this.goalRings.push(holoRing);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.43, 0.88, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: pal.goalRing,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 0.45;
    group.add(beam);

    this.arenaGroup.add(group);
  }

  private buildDropzoneProp(wx: number, wz: number, dropzoneTex: PBRSurface): void {
    const pal = this.activeTheme.palette;
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const baseMat = this.makePBRMat(dropzoneTex, {
      metalness: 0.34,
      roughness: 0.72,
      bumpScale: 0.03,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.048, 1.04), baseMat);
    base.position.y = 0.024;
    base.receiveShadow = true;
    group.add(base);

    const frameMat = new THREE.MeshStandardMaterial({
      color: pal.dropzoneRing,
      emissive: pal.dropzoneRing,
      emissiveIntensity: 0.65,
    });
    // 4 Corner illuminated cargo locator diodes
    for (const [cx, cz] of [
      [-0.44, -0.44],
      [0.44, -0.44],
      [-0.44, 0.44],
      [0.44, 0.44],
    ]) {
      const diode = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.08), frameMat);
      diode.position.set(cx, 0.06, cz);
      group.add(diode);
    }

    const ring = new THREE.Mesh(new THREE.RingGeometry(0.29, 0.37, 4), frameMat);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = Math.PI / 4;
    ring.position.y = 0.056;
    group.add(ring);
    this.dropzoneMarkers.push(ring);

    this.arenaGroup.add(group);
  }

  private buildChargerProp(wx: number, wz: number, chargerTex: PBRSurface): void {
    const pal = this.activeTheme.palette;
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const padSideMat = this.makePBRMat(this.sharedTex.diamondPlate, {
      color: 0x3b4852,
      metalness: 0.62,
      roughness: 0.45,
    });
    const padTopMat = this.makePBRMat(chargerTex, {
      metalness: 0.42,
      roughness: 0.56,
      bumpScale: 0.032,
      emissive: pal.chargerRing,
      emissiveIntensity: 0.78,
    });
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.47, 0.52, 0.065, 24),
      [padSideMat, padTopMat, padSideMat]
    );
    pad.position.y = 0.032;
    pad.receiveShadow = true;
    pad.castShadow = true;
    group.add(pad);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.35, 0.026, 8, 26),
      new THREE.MeshStandardMaterial({
        color: pal.chargerRing,
        emissive: pal.chargerRing,
        emissiveIntensity: 0.9,
      })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.085;
    group.add(ring);
    this.chargerRings.push(ring);

    const bolt = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.125, 0),
      new THREE.MeshStandardMaterial({
        color: pal.chargerRing,
        emissive: pal.chargerRing,
        emissiveIntensity: 0.85,
        metalness: 0.25,
        roughness: 0.18,
      })
    );
    bolt.position.y = 0.22;
    bolt.castShadow = true;
    group.add(bolt);
    this.chargerRings.push(bolt);

    this.arenaGroup.add(group);
  }

  private buildScanZoneProp(gx: number, gy: number, wx: number, wz: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(1.04, 0.048, 1.04),
      this.makePBRMat(this.sharedTex.scanDish, {
        metalness: 0.32,
        roughness: 0.62,
        bumpScale: 0.028,
      })
    );
    pad.position.y = 0.024;
    pad.receiveShadow = true;
    group.add(pad);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x0d9488,
      emissive: 0x0d9488,
      emissiveIntensity: 0.9,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.022, 8, 28), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.24;
    group.add(ring);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x0d9488,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.88,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.115, 0), coreMat);
    core.position.y = 0.35;
    group.add(core);

    this.arenaGroup.add(group);
    this.scanZoneMap.set(posKey(gx, gy), {
      key: posKey(gx, gy),
      ring,
      ringMat,
      core,
      coreMat,
      scanned: false,
    });
  }

  private buildWindProp(gx: number, gy: number, dir: Direction, mode: WindMode): void {
    const pos = this.gridToWorld(gx, gy);
    const group = new THREE.Group();
    group.position.set(pos.x, 0, pos.z);
    // Rotate pad so local +X points along wind direction.
    const dirAngles: Record<Direction, number> = {
      0: Math.PI / 2,  // North (-Z)
      1: 0,            // East (+X)
      2: -Math.PI / 2, // South (+Z)
      3: Math.PI,      // West (-X)
    };
    group.rotation.y = dirAngles[dir];

    const grilleSurf = mode === 'push' ? this.sharedTex.windPushGrille : this.sharedTex.windDrainGrille;
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(1.04, 0.036, 1.04),
      this.makePBRMat(grilleSurf, {
        metalness: 0.42,
        roughness: 0.65,
        bumpScale: 0.04,
      })
    );
    pad.position.y = 0.018;
    pad.receiveShadow = true;
    group.add(pad);

    // Animated air-stream streaks drifting along local +X
    const streakColor = mode === 'push' ? 0x4ade80 : 0xf59e0b;
    const streakMat = new THREE.MeshBasicMaterial({
      color: streakColor,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const streakGeo = new THREE.BoxGeometry(0.36, 0.022, 0.036);
    const streaks: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(streakGeo, streakMat);
      m.position.set(-0.35 + i * 0.35, 0.19 + (i % 2) * 0.16, (i - 1) * 0.25);
      group.add(m);
      streaks.push(m);
    }

    this.arenaGroup.add(group);
    this.windVisuals.push({ group, streaks, dir, mode });
  }

  private buildSwitchProp(gx: number, gy: number, wx: number, wz: number): void {
    const pal = this.activeTheme.palette;
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.43, 0.14, 8),
      this.makePBRMat(this.sharedTex.diamondPlate, {
        color: 0x5c6674,
        metalness: 0.62,
        roughness: 0.48,
        bumpScale: 0.03,
      })
    );
    base.position.y = 0.07;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const buttonMat = new THREE.MeshStandardMaterial({
      color: pal.conduit,
      emissive: pal.conduit,
      emissiveIntensity: 0.65,
      map: this.sharedTex.droneBrushed.map,
      roughness: 0.32,
      metalness: 0.25,
    });
    const buttonMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.12, 16), buttonMat);
    buttonMesh.position.y = 0.18;
    buttonMesh.castShadow = true;
    group.add(buttonMesh);

    this.arenaGroup.add(group);
    this.switchMap.set(posKey(gx, gy), { key: posKey(gx, gy), buttonMesh, buttonMat });
  }

  private buildGateProp(gx: number, gy: number, wx: number, wz: number, maxDuration: number): void {
    const group = new THREE.Group();
    group.position.set(wx, 0, wz);

    const postMat = this.makePBRMat(this.sharedTex.hazardMetal, {
      metalness: 0.68,
      roughness: 0.48,
      bumpScale: 0.028,
    });
    const postGeo = new THREE.BoxGeometry(0.24, 0.86, 0.22);
    for (const zOff of [-0.52, 0.52]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(0, 0.43, zOff);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);
    }

    // Countdown pips on top bar for timed gates
    const timerPips: THREE.Mesh[] = [];
    if (maxDuration > 0) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 1.2), postMat);
      arch.position.set(0, 0.88, 0);
      arch.castShadow = true;
      group.add(arch);

      const pipCount = Math.min(6, maxDuration);
      const pipGeo = new THREE.BoxGeometry(0.2, 0.06, 0.1);
      for (let i = 0; i < pipCount; i++) {
        const pipMat = new THREE.MeshStandardMaterial({
          color: 0x475569,
          emissive: 0xd97706,
          emissiveIntensity: 0,
        });
        const pip = new THREE.Mesh(pipGeo, pipMat);
        const zSpan = 0.78;
        pip.position.set(0, 0.95, -zSpan / 2 + (i / Math.max(1, pipCount - 1)) * zSpan);
        group.add(pip);
        timerPips.push(pip);
      }
    }

    const barrierGroup = new THREE.Group();
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0xf87171,
      map: this.sharedTex.energyBarrier,
      emissive: 0xc42828,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.74, 0.92), shieldMat);
    shield.position.y = 0.4;
    barrierGroup.add(shield);

    const barGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.94, 8);
    const barMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xc42828,
      emissiveIntensity: 1.2,
    });
    for (const barY of [0.2, 0.45, 0.68]) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.rotation.x = Math.PI / 2;
      bar.position.y = barY;
      barrierGroup.add(bar);
    }

    group.add(barrierGroup);
    this.arenaGroup.add(group);
    this.gateMap.set(posKey(gx, gy), {
      key: posKey(gx, gy),
      barrierGroup,
      targetY: 0,
      timerPips,
      maxDuration,
    });
  }

  private buildLaserProp(id: string, gx: number, gy: number, axis: 'h' | 'v'): void {
    const pos = this.gridToWorld(gx, gy);
    const group = new THREE.Group();
    group.position.set(pos.x, 0, pos.z);
    if (axis === 'h') group.rotation.y = Math.PI / 2;

    const emitterPostMat = this.makePBRMat(this.sharedTex.hazardMetal, {
      metalness: 0.7,
      roughness: 0.46,
      bumpScale: 0.028,
    });
    const baseCollarMat = this.makePBRMat(this.sharedTex.diamondPlate, {
      color: 0x3b4450,
      metalness: 0.65,
      roughness: 0.44,
    });
    const towerGeo = new THREE.CylinderGeometry(0.09, 0.125, 0.74, 10);
    const collarGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.1, 8);
    const ledGeo = new THREE.SphereGeometry(0.068, 12, 12);
    const prismGeo = new THREE.OctahedronGeometry(0.08, 0);
    const emitterMats: THREE.MeshStandardMaterial[] = [];
    const statusPrisms: THREE.Mesh[] = [];

    for (const side of [-1, 1]) {
      const collar = new THREE.Mesh(collarGeo, baseCollarMat);
      collar.position.set(0, 0.05, side * 0.54);
      collar.castShadow = true;
      group.add(collar);

      const tower = new THREE.Mesh(towerGeo, emitterPostMat);
      tower.position.set(0, 0.38, side * 0.54);
      tower.castShadow = true;
      group.add(tower);

      const ledMat = new THREE.MeshStandardMaterial({
        color: 0xc42828,
        emissive: 0xc42828,
        emissiveIntensity: 1.35,
      });
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(0, 0.58, side * 0.47);
      group.add(led);
      emitterMats.push(ledMat);

      // Top status crystal (changes scale/shape by state: tall=ON, mid=WARN, flat=OFF)
      const prism = new THREE.Mesh(prismGeo, ledMat);
      prism.position.set(0, 0.82, side * 0.54);
      group.add(prism);
      statusPrisms.push(prism);
    }

    const beamCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 1.02, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe4e4 })
    );
    beamCore.rotation.x = Math.PI / 2;
    beamCore.position.y = 0.58;
    group.add(beamCore);

    const beamGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 1.02, 12),
      new THREE.MeshBasicMaterial({
        color: 0xdc2626,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      })
    );
    beamGlow.rotation.x = Math.PI / 2;
    beamGlow.position.y = 0.58;
    group.add(beamGlow);

    // Warning telegraph dashed segments when `warningNext` is true (next turn fires!)
    const warningDashes = new THREE.Group();
    const dashGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.14, 8);
    const dashMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    for (const zOff of [-0.36, -0.12, 0.12, 0.36]) {
      const dash = new THREE.Mesh(dashGeo, dashMat);
      dash.rotation.x = Math.PI / 2;
      dash.position.set(0, 0.58, zOff);
      warningDashes.add(dash);
    }
    warningDashes.visible = false;
    group.add(warningDashes);

    this.arenaGroup.add(group);
    this.laserMap.set(id, { id, beamCore, beamGlow, warningDashes, emitterMats, statusPrisms });
  }

  private buildPackageProp(
    id: string,
    gx: number,
    gy: number,
    color: 'amber' | 'cyan',
    weight: PackageWeight
  ): void {
    const pal = this.activeTheme.palette;
    const pos = this.gridToWorld(gx, gy);
    const group = new THREE.Group();
    group.position.set(pos.x, 0.3, pos.z);

    const baseHex = color === 'amber' ? pal.cargoPrimary : pal.cargoSecondary;
    let accentMat: THREE.MeshStandardMaterial;

    if (pal.cargoStyle === 'parcel') {
      const boxMat = this.makePBRMat(this.sharedTex.cardboard, {
        color: color === 'amber' ? 0xffffff : 0xdccbb8,
        roughness: 0.88,
        metalness: 0.05,
        bumpScale: 0.025,
      });
      accentMat = new THREE.MeshStandardMaterial({
        color: color === 'amber' ? 0xd97706 : 0x0284c7,
        map: this.sharedTex.droneBrushed.map,
        roughness: 0.45,
      });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.38, 0.46), boxMat);
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);

      const strap1 = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.4, 0.065), accentMat);
      const strap2 = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.4, 0.48), accentMat);
      group.add(strap1, strap2);
    } else if (pal.cargoStyle === 'medkit') {
      const caseMat = this.makePBRMat(this.sharedTex.medkitCase, {
        roughness: 0.48,
        metalness: 0.16,
        bumpScale: 0.024,
      });
      accentMat = new THREE.MeshStandardMaterial({
        color: 0xc42828,
        emissive: 0xc42828,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.44), caseMat);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.05, 0.05),
        this.makePBRMat(this.sharedTex.droneBrushed, { color: 0x334155, metalness: 0.65, roughness: 0.4 })
      );
      handle.position.set(0, 0.19, 0);
      group.add(handle);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.045, 0.46), accentMat);
      group.add(trim);
    } else if (pal.cargoStyle === 'canister') {
      accentMat = this.makePBRMat(this.sharedTex.canisterShell, {
        color: baseHex,
        emissive: baseHex,
        emissiveIntensity: 0.22,
        metalness: 0.38,
        roughness: 0.42,
        bumpScale: 0.024,
      });
      const frameMat = this.makePBRMat(this.sharedTex.diamondPlate, {
        color: 0x3d4650,
        metalness: 0.68,
        roughness: 0.42,
      });
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.4, 18), accentMat);
      tank.castShadow = true;
      group.add(tank);

      const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.065, 18), frameMat);
      capTop.position.y = 0.2;
      const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.065, 18), frameMat);
      capBot.position.y = -0.2;
      group.add(capTop, capBot);
    } else {
      const frameMat = this.makePBRMat(this.sharedTex.techCrate, {
        metalness: 0.58,
        roughness: 0.48,
        bumpScale: 0.03,
      });
      accentMat = new THREE.MeshStandardMaterial({
        color: baseHex,
        emissive: baseHex,
        emissiveIntensity: 0.52,
        metalness: 0.25,
        roughness: 0.28,
      });
      const outer = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.38, 0.48), frameMat);
      outer.castShadow = true;
      outer.receiveShadow = true;
      group.add(outer);

      const core1 = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.14, 0.26), accentMat);
      const core2 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.51), accentMat);
      const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.28), accentMat);
      topCap.position.y = 0.2;
      group.add(core1, core2, topCap);
    }

    // Distinct non-color 3D silhouettes for Heavy (2x battery) & Fragile (breakable) packages
    if (weight === 'heavy') {
      const ironMat = this.makePBRMat(this.sharedTex.heavyIron, {
        metalness: 0.8,
        roughness: 0.42,
        bumpScale: 0.035,
      });
      const clamp1 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.085, 0.54), ironMat);
      clamp1.position.y = -0.15;
      const clamp2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.085, 0.54), ironMat);
      clamp2.position.y = 0.15;
      const weightCap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.09, 6), ironMat);
      weightCap.position.y = 0.23;
      group.add(clamp1, clamp2, weightCap);
    } else if (weight === 'fragile') {
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.32,
        roughness: 0.08,
        metalness: 0.15,
      });
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.46, 0.54), glassMat);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.095, 0),
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.85,
        })
      );
      crystal.position.y = 0.31;
      group.add(shell, crystal);
    }

    this.arenaGroup.add(group);
    this.packageMap.set(id, { id, group, accentMat, baseColor: baseHex, weight });
  }

  // --- Ghost Run & Next-Tile Telemetry ---

  setGhostTrace(trace: GhostStep[], enabled: boolean): void {
    this.ghostTrace = trace;
    this.ghostEnabled = enabled;
    this.updateGhostForTurn(this.lastSnapshot?.turn ?? 0);
  }

  private updateGhostForTurn(turn: number): void {
    if (!this.ghostEnabled || this.ghostTrace.length === 0) {
      this.ghostGroup.visible = false;
      return;
    }
    // Find latest ghost step at or before `turn`
    let chosen = this.ghostTrace[0];
    for (const step of this.ghostTrace) {
      if (step.turn <= turn) chosen = step;
      else break;
    }
    const wp = this.gridToWorld(chosen.x, chosen.y);
    this.ghostGroup.visible = true;
    this.ghostGroup.position.set(wp.x, 0, wp.z);
    this.ghostGroup.rotation.y = dirToYaw(chosen.dir);
  }

  private updateNextTileIndicator(snap: WorldSnapshot): void {
    if (!this.level) {
      this.nextTileGroup.visible = false;
      return;
    }
    const delta = DIR_DELTAS[snap.droneDir];
    const tx = snap.droneX + delta.dx;
    const ty = snap.droneY + delta.dy;
    const inBounds = tx >= 0 && tx < this.level.width && ty >= 0 && ty < this.level.height;
    if (!inBounds || snap.sensors.atGoal) {
      this.nextTileGroup.visible = false;
      return;
    }

    const wp = this.gridToWorld(tx, ty);
    this.nextTileGroup.position.set(wp.x, 0, wp.z);
    this.nextTileGroup.visible = true;

    const laserAheadObj = snap.lasers.find((l) => l.x === tx && l.y === ty);
    const blocked = !snap.sensors.frontClear || Boolean(laserAheadObj?.active);
    const warnLaser = Boolean(laserAheadObj?.warningNext && !laserAheadObj.active);

    if (blocked) {
      this.nextTileBracketMat.color.setHex(0xc42828);
      this.nextTileCrossGroup.visible = true;
    } else if (warnLaser) {
      this.nextTileBracketMat.color.setHex(0xd97706);
      this.nextTileCrossGroup.visible = false;
    } else {
      this.nextTileBracketMat.color.setHex(0x1f7a4c);
      this.nextTileCrossGroup.visible = false;
    }
  }

  // --- World Snapshot Synchronization ---

  applySnapshotImmediate(snap: WorldSnapshot): void {
    this.lastSnapshot = snap;
    const wPos = this.gridToWorld(snap.droneX, snap.droneY);
    this.drone.root.position.set(wPos.x, 0, wPos.z);
    this.drone.body.position.set(0, snap.rthTriggered ? 0.28 : 0.68, 0);
    this.drone.body.rotation.set(0, dirToYaw(snap.droneDir), 0);
    this.currentYaw = dirToYaw(snap.droneDir);
    this.camYaw = this.currentYaw;
    this.camPitch = -0.1;
    this.camRoll = 0;
    this.drone.setStatusColor(this.activeTheme.droneLivery.trim, 0.75);
    this.drone.beamMat.opacity = 0;

    this.syncEnvironmentFromSnapshot(snap, true);
    this.callbacks.onSnapshot?.(snap);
  }

  private syncEnvironmentFromSnapshot(snap: WorldSnapshot, instant: boolean): void {
    this.lastSnapshot = snap;
    const pal = this.activeTheme.palette;

    // Lasers (active solid beam vs warningNext dashed telegraph vs safe)
    for (const l of snap.lasers) {
      const vis = this.laserMap.get(l.id);
      if (!vis) continue;
      vis.beamCore.visible = l.active;
      vis.beamGlow.visible = l.active;
      vis.warningDashes.visible = !l.active && l.warningNext;

      for (const m of vis.emitterMats) {
        if (l.active) {
          m.color.setHex(0xc42828);
          m.emissive.setHex(0xc42828);
          m.emissiveIntensity = 1.4;
        } else if (l.warningNext) {
          m.color.setHex(0xd97706);
          m.emissive.setHex(0xd97706);
          m.emissiveIntensity = 1.15;
        } else {
          m.color.setHex(0x64748b);
          m.emissive.setHex(0x1f7a4c);
          m.emissiveIntensity = 0.35;
        }
      }
      for (const p of vis.statusPrisms) {
        if (l.active) p.scale.set(1.2, 1.8, 1.2);
        else if (l.warningNext) p.scale.set(1.3, 0.9, 1.3);
        else p.scale.set(0.85, 0.4, 0.85);
      }
    }

    // Switches
    const activeSet = new Set(snap.activatedSwitches);
    for (const [key, sw] of this.switchMap) {
      const on = activeSet.has(key);
      sw.buttonMesh.position.y = on ? 0.13 : 0.18;
      sw.buttonMat.color.setHex(on ? 0x1f7a4c : pal.conduit);
      sw.buttonMat.emissive.setHex(on ? 0x1f7a4c : pal.conduit);
    }

    // Gates + Timed Gate Countdown Pips
    const openSet = new Set(snap.openGates);
    for (const [key, gate] of this.gateMap) {
      gate.targetY = openSet.has(key) ? -0.82 : 0;
      if (instant) {
        gate.barrierGroup.position.y = gate.targetY;
        gate.barrierGroup.visible = !openSet.has(key);
      }
      if (gate.timerPips.length > 0) {
        const rem = snap.gateTimers[key] ?? 0;
        const litCount = gate.maxDuration > 0 ? Math.ceil((rem / gate.maxDuration) * gate.timerPips.length) : 0;
        gate.timerPips.forEach((pip, idx) => {
          const mat = pip.material as THREE.MeshStandardMaterial;
          if (idx < litCount) {
            const urgent = rem <= 2;
            mat.color.setHex(urgent ? 0xc42828 : 0x1f7a4c);
            mat.emissive.setHex(urgent ? 0xc42828 : 0x1f7a4c);
            mat.emissiveIntensity = 1.1;
          } else {
            mat.color.setHex(0x3f4752);
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
          }
        });
      }
    }

    // Scan Zones
    const scannedSet = new Set(snap.scannedZones);
    for (const [key, sz] of this.scanZoneMap) {
      const done = scannedSet.has(key);
      sz.scanned = done;
      if (done) {
        sz.ringMat.color.setHex(0x1f7a4c);
        sz.ringMat.emissive.setHex(0x1f7a4c);
        sz.ringMat.emissiveIntensity = 0.5;
        sz.coreMat.color.setHex(0x4ade80);
        sz.coreMat.emissive.setHex(0x1f7a4c);
        sz.ring.position.y = 0.08;
        sz.core.visible = false;
      } else {
        sz.ringMat.color.setHex(0x0d9488);
        sz.ringMat.emissive.setHex(0x0d9488);
        sz.ringMat.emissiveIntensity = 0.85;
        sz.coreMat.color.setHex(0x2dd4bf);
        sz.coreMat.emissive.setHex(0x0d9488);
        sz.core.visible = true;
      }
    }

    // Packages
    for (const pkg of snap.packages) {
      const vis = this.packageMap.get(pkg.id);
      if (!vis) continue;

      if (pkg.carried) {
        if (this.carriedPackageId !== pkg.id) {
          this.carriedPackageId = pkg.id;
          this.drone.cargoMount.add(vis.group);
          vis.group.position.set(0, 0, 0);
          vis.group.scale.setScalar(0.84);
          vis.group.rotation.set(0, 0, 0);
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
        vis.group.rotation.z = pkg.damaged ? 0.42 : 0;
      }

      if (pkg.damaged) {
        vis.accentMat.color.setHex(0x7f1d1d);
        vis.accentMat.emissive.setHex(0xc42828);
        vis.accentMat.emissiveIntensity = 0.4;
      } else if (pkg.delivered) {
        vis.accentMat.color.setHex(0x1f7a4c);
        vis.accentMat.emissive.setHex(0x1f7a4c);
        vis.accentMat.emissiveIntensity = 0.6;
      } else if (pal.cargoStyle === 'medkit') {
        vis.accentMat.color.setHex(0xc42828);
        vis.accentMat.emissive.setHex(0xc42828);
        vis.accentMat.emissiveIntensity = 0.3;
      } else if (pal.cargoStyle === 'parcel') {
        vis.accentMat.color.setHex(0xd97706);
        vis.accentMat.emissive.setHex(0x000000);
        vis.accentMat.emissiveIntensity = 0;
      } else {
        vis.accentMat.color.setHex(vis.baseColor);
        vis.accentMat.emissive.setHex(vis.baseColor);
        vis.accentMat.emissiveIntensity = 0.4;
      }
    }

    // Fog of War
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

    // Rival / Relay Scout Drone synchronization
    if (snap.rival) {
      this.rivalDrone.root.visible = true;
      if (instant || this.activeEvent?.actorId !== 'rival') {
        const rp = this.gridToWorld(snap.rival.x, snap.rival.y);
        this.rivalDrone.root.position.set(rp.x, 0, rp.z);
        this.rivalYaw = dirToYaw(snap.rival.dir);
        this.rivalDrone.body.rotation.set(0, this.rivalYaw, 0);
        const sameTile = snap.rival.x === snap.droneX && snap.rival.y === snap.droneY;
        this.rivalDrone.body.position.y = sameTile ? 0.96 : 0.78;
      }
      if (snap.rival.crashed) {
        this.rivalDrone.setStatusColor(0xc42828, 1.3);
      } else if (snap.rival.finished) {
        this.rivalDrone.setStatusColor(0x1f7a4c, 1.3);
      } else {
        this.rivalDrone.setStatusColor(0x38bdf8, 0.95);
      }
    } else {
      this.rivalDrone.root.visible = false;
    }

    this.updateNextTileIndicator(snap);
    this.updateGhostForTurn(snap.turn);
  }

  // --- Camera & Playback Controls ---

  getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.userAdjustedCamera = false;
    this.computeFitCamera();

    if (mode !== 'fpv') {
      this.drone.root.visible = true;
    }

    if (mode === 'orbit') {
      this.controls.enabled = true;
      this.controls.minPolarAngle = Math.PI * 0.14;
      this.controls.maxPolarAngle = Math.PI * 0.42;
      this.cameraResetAnim = {
        t: 0,
        startPos: this.camera.position.clone(),
        startTarget: this.controls.target.clone(),
        endPos: this.homeCamPos.clone(),
        endTarget: this.homeTarget.clone(),
      };
    } else if (mode === 'topdown') {
      this.controls.enabled = true;
      this.controls.minPolarAngle = 0.02;
      this.controls.maxPolarAngle = Math.PI * 0.22;
      this.cameraResetAnim = {
        t: 0,
        startPos: this.camera.position.clone(),
        startTarget: this.controls.target.clone(),
        endPos: this.topDownCamPos.clone(),
        endTarget: new THREE.Vector3(0, 0, 0),
      };
    } else {
      // 'follow' or 'fpv' — smoothly driven by gimbal-stabilized controller in animate()
      this.controls.enabled = false;
      this.cameraResetAnim = null;
      this.camYaw = this.currentYaw;
      this.camPitch = -0.1;
      this.camRoll = 0;
    }
  }

  setSpeed(mult: number): void {
    this.speed = mult;
  }

  zoomBy(factor: number): void {
    if (this.cameraMode === 'follow' || this.cameraMode === 'fpv') return;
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
    this.setCameraMode(this.cameraMode === 'topdown' ? 'topdown' : 'orbit');
  }

  playEvents(events: SimEvent[], initialSnapshot: WorldSnapshot, stepOnce = false): void {
    this.stopPlayback();
    this.disposeGroup(this.trailGroup);
    this.victoryMode = false;
    this.initialSnapshot = initialSnapshot;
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
    if (this.activeEvent) this.finishActiveEvent();
    if (this.eventIdx < this.events.length - 1) {
      this.isPlaying = true;
      this.stepOnceMode = true;
      this.advanceEvent();
    }
  }

  /**
   * Instant timeline seek: jumps cleanly to any event index (-1 = initial state, 0..N-1 = event).
   * Rebuilds color-coded flight trail up to `idx` and positions drone + ghost + camera immediately.
   */
  seekToIndex(idx: number, events?: SimEvent[], initialSnapshot?: WorldSnapshot): void {
    if (events) this.events = events;
    if (initialSnapshot) this.initialSnapshot = initialSnapshot;
    this.isPlaying = false;
    this.stepOnceMode = false;
    this.activeEvent = null;

    const clamped = Math.max(-1, Math.min(this.events.length - 1, idx));
    this.eventIdx = clamped;
    this.disposeGroup(this.trailGroup);

    // Rebuild color-coded trail up to clamped index
    for (let i = 0; i <= clamped; i++) {
      const ev = this.events[i];
      if ((ev.type === 'move' || ev.type === 'wind_push') && ev.fromX !== undefined && ev.fromY !== undefined) {
        const mode: 'normal' | 'cargo' | 'boost' =
          ev.type === 'wind_push'
            ? 'boost'
            : ev.snapshot.carryingId !== null
            ? 'cargo'
            : 'normal';
        this.addTrailNode(ev.fromX, ev.fromY, mode);
      } else if (ev.type === 'charge') {
        this.addTrailNode(ev.snapshot.droneX, ev.snapshot.droneY, 'boost');
      }
    }

    const snap = clamped >= 0 ? this.events[clamped].snapshot : this.initialSnapshot;
    if (snap) {
      this.victoryMode = clamped >= 0 && this.events[clamped].type === 'victory';
      this.applySnapshotImmediate(snap);
    }
  }

  getCurrentEventIndex(): number {
    return this.eventIdx;
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  stopPlayback(): void {
    this.isPlaying = false;
    this.stepOnceMode = false;
    this.activeEvent = null;
    this.events = [];
    this.eventIdx = -1;
  }

  /**
   * Appends and smoothly animates a single live RC event without clearing the existing trail.
   */
  playSingleLiveEvent(ev: SimEvent): void {
    if (this.activeEvent) {
      this.finishActiveEvent();
    }
    this.events.push(ev);
    this.eventIdx = this.events.length - 2;
    this.isPlaying = true;
    this.stepOnceMode = true;
    this.advanceEvent(0);
  }

  private addTrailNode(gx: number, gy: number, style: 'normal' | 'cargo' | 'boost' = 'normal'): void {
    const wp = this.gridToWorld(gx, gy);
    const mat =
      style === 'cargo'
        ? this.trailCargoMat
        : style === 'boost'
        ? this.trailBoostMat
        : this.trailNormalMat;
    const dot = new THREE.Mesh(this.trailGeo, mat);
    dot.position.set(wp.x, 0.018, wp.z);
    this.trailGroup.add(dot);
  }

  private isSameDirectionMove(a: SimEvent | undefined, b: SimEvent | undefined): boolean {
    if (!a || !b) return false;
    if ((a.actorId ?? 'player') !== (b.actorId ?? 'player')) return false;
    const isMov = (e: SimEvent) => e.type === 'move' || e.type === 'wind_push';
    if (!isMov(a) || !isMov(b)) return false;
    const adx = (a.toX ?? a.snapshot.droneX) - (a.fromX ?? a.snapshot.droneX);
    const ady = (a.toY ?? a.snapshot.droneY) - (a.fromY ?? a.snapshot.droneY);
    const bdx = (b.toX ?? b.snapshot.droneX) - (b.fromX ?? b.snapshot.droneX);
    const bdy = (b.toY ?? b.snapshot.droneY) - (b.fromY ?? b.snapshot.droneY);
    return adx === bdx && ady === bdy && (adx !== 0 || ady !== 0);
  }

  private advanceEvent(carryOverElapsed = 0): void {
    this.eventIdx++;
    if (this.eventIdx >= this.events.length) {
      this.isPlaying = false;
      this.activeEvent = null;
      this.callbacks.onPlaybackEnd?.(true);
      return;
    }

    const ev = this.events[this.eventIdx];
    this.activeEvent = ev;
    this.eventElapsed = Math.min(0.12, Math.max(0, carryOverElapsed));
    this.callbacks.onEventStart?.(ev, this.eventIdx, this.events.length);

    const isRival = ev.actorId === 'rival';
    const rig = isRival ? this.rivalDrone : this.drone;
    if (isRival) {
      this.rivalDrone.root.visible = true;
    }

    const prevEv = this.eventIdx > 0 ? this.events[this.eventIdx - 1] : undefined;
    const nextEv = this.eventIdx + 1 < this.events.length ? this.events[this.eventIdx + 1] : undefined;
    this.prevMoveChained = !this.stepOnceMode && this.isSameDirectionMove(prevEv, ev);
    this.nextMoveChained = !this.stepOnceMode && this.isSameDirectionMove(ev, nextEv);

    this.animStartPos.copy(rig.root.position);
    this.animEndPos.copy(rig.root.position);
    this.animStartYaw = isRival ? this.rivalYaw : this.currentYaw;
    this.animEndYaw = this.animStartYaw;

    const targetGridX = isRival ? ev.toX ?? ev.snapshot.rival?.x ?? ev.snapshot.droneX : ev.toX ?? ev.snapshot.droneX;
    const targetGridY = isRival ? ev.toY ?? ev.snapshot.rival?.y ?? ev.snapshot.droneY : ev.toY ?? ev.snapshot.droneY;
    const targetDir = isRival ? ev.toDir ?? ev.snapshot.rival?.dir ?? ev.snapshot.droneDir : ev.toDir ?? ev.snapshot.droneDir;

    switch (ev.type) {
      case 'move': {
        this.eventDuration = this.prevMoveChained && this.nextMoveChained ? 0.34 : 0.4;
        if (!isRival && ev.fromX !== undefined && ev.fromY !== undefined) {
          this.addTrailNode(ev.fromX, ev.fromY, ev.snapshot.carryingId ? 'cargo' : 'normal');
        }
        const target = this.gridToWorld(targetGridX, targetGridY);
        this.animEndPos.set(target.x, 0, target.z);
        rig.setStatusColor(isRival ? 0x38bdf8 : this.activeTheme.droneLivery.optic, 0.9);
        break;
      }
      case 'wind_push': {
        this.eventDuration = 0.28;
        if (!isRival && ev.fromX !== undefined && ev.fromY !== undefined) {
          this.addTrailNode(ev.fromX, ev.fromY, 'boost');
        }
        const target = this.gridToWorld(targetGridX, targetGridY);
        this.animEndPos.set(target.x, 0, target.z);
        rig.setStatusColor(0x1f7a4c, 1.15);
        this.spawnSparks(rig.root.position.x, 0.55, rig.root.position.z, 0x1f7a4c, 10);
        break;
      }
      case 'turn': {
        this.eventDuration = 0.34;
        this.animEndYaw = dirToYaw(targetDir);
        rig.setStatusColor(isRival ? 0x0284c7 : this.activeTheme.droneLivery.trim, 0.9);
        break;
      }
      case 'pickup':
      case 'drop': {
        this.eventDuration = 0.44;
        rig.setStatusColor(isRival ? 0x38bdf8 : this.activeTheme.droneLivery.optic, 1.1);
        this.spawnRing(
          rig.root.position.x,
          0.35,
          rig.root.position.z,
          ev.type === 'pickup' ? 0xd97706 : 0x1f7a4c,
          1.1,
          0.42
        );
        break;
      }
      case 'activate': {
        this.eventDuration = 0.42;
        rig.setStatusColor(0x1f7a4c, 1.1);
        this.spawnRing(rig.root.position.x, 0.16, rig.root.position.z, 0x1f7a4c, 2.0, 0.55);
        break;
      }
      case 'gate_close': {
        this.eventDuration = 0.24;
        if (ev.gatePos) {
          const gp = this.gridToWorld(ev.gatePos.x, ev.gatePos.y);
          this.spawnRing(gp.x, 0.25, gp.z, 0xc42828, 1.4, 0.45);
        }
        break;
      }
      case 'sensor_fault': {
        this.eventDuration = 0.22;
        const fxHex = ev.sensorFault?.mitigated ? 0x1f7a4c : 0xd97706;
        rig.setStatusColor(fxHex, 1.5);
        this.spawnRing(rig.root.position.x, 0.72, rig.root.position.z, fxHex, 1.55, 0.36);
        if (!ev.sensorFault?.mitigated) {
          this.spawnSparks(rig.root.position.x, 0.76, rig.root.position.z, 0xd97706, 7);
        }
        break;
      }
      case 'charge': {
        this.eventDuration = 0.54;
        if (!isRival) this.addTrailNode(ev.snapshot.droneX, ev.snapshot.droneY, 'boost');
        rig.setStatusColor(0x1f7a4c, 1.3);
        for (let i = 0; i < 3; i++) {
          this.spawnRing(
            rig.root.position.x,
            0.12 + i * 0.14,
            rig.root.position.z,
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
        rig.setStatusColor(isRival ? 0x0284c7 : this.activeTheme.droneLivery.trim, 0.75);
        this.spawnRing(
          rig.root.position.x,
          0.62,
          rig.root.position.z,
          isRival ? 0x0284c7 : this.activeTheme.droneLivery.trim,
          1.0,
          0.38
        );
        break;
      }
      case 'scan': {
        this.eventDuration = 0.46;
        rig.setStatusColor(0x0d9488, 1.35);
        this.spawnRing(rig.root.position.x, 0.52, rig.root.position.z, 0x2dd4bf, 3.2, 0.6);
        break;
      }
      case 'crash':
      case 'cargo_damaged':
      case 'laser_hit': {
        this.eventDuration = 0.52;
        const target = this.gridToWorld(targetGridX, targetGridY);
        this.animEndPos.lerpVectors(this.animStartPos, new THREE.Vector3(target.x, 0, target.z), 0.38);
        rig.setStatusColor(0xc42828, 1.8);
        if (!isRival) this.shakeIntensity = 0.2;
        const sparkHex =
          ev.type === 'cargo_damaged' ? 0x38bdf8 : ev.type === 'laser_hit' ? 0xc42828 : 0xd64515;
        this.spawnSparks(
          (this.animStartPos.x + target.x) * 0.5,
          0.65,
          (this.animStartPos.z + target.z) * 0.5,
          sparkHex,
          18
        );
        break;
      }
      case 'battery_empty': {
        this.eventDuration = 0.58;
        rig.setStatusColor(0xc42828, 0.9);
        this.spawnRing(rig.root.position.x, 0.14, rig.root.position.z, 0xd97706, 1.8, 0.58);
        break;
      }
      case 'victory': {
        this.eventDuration = isRival ? 0.5 : 0.8;
        if (!isRival) this.victoryMode = true;
        rig.setStatusColor(0x1f7a4c, 1.4);
        this.spawnSparks(rig.root.position.x, 0.8, rig.root.position.z, 0x1f7a4c, 18);
        this.spawnSparks(
          rig.root.position.x,
          0.9,
          rig.root.position.z,
          isRival ? 0x38bdf8 : this.activeTheme.droneLivery.trim,
          12
        );
        this.spawnRing(rig.root.position.x, 0.2, rig.root.position.z, 0x1f7a4c, 2.6, 0.85, 0.8);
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

    const isRival = ev.actorId === 'rival';
    const rig = isRival ? this.rivalDrone : this.drone;

    if (ev.type === 'move' || ev.type === 'wind_push') {
      rig.root.position.copy(this.animEndPos);
    } else if (ev.type === 'crash' || ev.type === 'laser_hit' || ev.type === 'cargo_damaged') {
      rig.root.position.copy(this.animStartPos);
    } else if (ev.type === 'turn') {
      if (isRival) this.rivalYaw = this.animEndYaw;
      else this.currentYaw = this.animEndYaw;
    }

    rig.beamMat.opacity = 0;
    this.activeEvent = null;
    this.syncEnvironmentFromSnapshot(ev.snapshot, false);
    this.callbacks.onSnapshot?.(ev.snapshot);
  }

  private updatePlayback(dt: number): void {
    if (!this.activeEvent) return;

    const effectiveDt = dt * this.speed;
    this.eventElapsed += effectiveDt;
    const rawT = Math.min(1, this.eventElapsed / this.eventDuration);
    const ev = this.activeEvent;
    const isRival = ev.actorId === 'rival';
    const rig = isRival ? this.rivalDrone : this.drone;

    const hoverBob = (rig.body.userData.hoverOffset as number) ?? 0;
    const microRoll = (rig.body.userData.microRoll as number) ?? 0;
    const microPitch = (rig.body.userData.microPitch as number) ?? 0;

    const baseAlt = isRival ? 0.82 : 0.68;
    let pitch = microPitch;
    let roll = microRoll;
    let alt = baseAlt + hoverBob;
    let yawVal = isRival ? this.rivalYaw : this.currentYaw;
    this.currentThrottle = 0.35;

    switch (ev.type) {
      case 'move': {
        const eased = evalHermiteMove(rawT, this.prevMoveChained, this.nextMoveChained);
        rig.root.position.lerpVectors(this.animStartPos, this.animEndPos, eased);
        if (this.prevMoveChained && this.nextMoveChained) {
          pitch = -0.17 + microPitch * 0.35;
          alt = baseAlt + 0.035 + hoverBob * 0.35;
        } else if (!this.prevMoveChained && this.nextMoveChained) {
          const ramp = easeInOutCubic(rawT);
          pitch = -ramp * 0.17;
          alt = baseAlt + ramp * 0.035 + hoverBob * 0.35;
        } else if (this.prevMoveChained && !this.nextMoveChained) {
          const decel = 1 - easeInOutCubic(rawT);
          pitch = -decel * 0.17;
          alt = baseAlt + decel * 0.035 + hoverBob * 0.35;
        } else {
          pitch = -Math.sin(rawT * Math.PI) * 0.2;
          alt = baseAlt + Math.sin(rawT * Math.PI) * 0.045 + hoverBob * 0.4;
        }
        this.currentThrottle = 0.85;
        break;
      }
      case 'wind_push': {
        const eased = evalHermiteMove(rawT, true, this.nextMoveChained);
        rig.root.position.lerpVectors(this.animStartPos, this.animEndPos, eased);
        pitch = -0.2;
        roll = Math.sin(rawT * Math.PI) * 0.22;
        alt = baseAlt + 0.04 + Math.sin(rawT * Math.PI) * 0.045;
        this.currentThrottle = 0.92;
        break;
      }
      case 'turn': {
        // S-curve yaw rotation removes harsh angular jerk in FPV
        const eased = easeInOutCubic(rawT);
        const delta = shortestAngleDelta(this.animStartYaw, this.animEndYaw);
        yawVal = this.animStartYaw + delta * eased;
        if (isRival) this.rivalYaw = yawVal;
        else this.currentYaw = yawVal;
        roll = -Math.sign(delta) * Math.sin(rawT * Math.PI) * 0.16;
        this.currentThrottle = 0.6;
        break;
      }
      case 'pickup':
      case 'drop': {
        const dip = Math.sin(rawT * Math.PI);
        alt = baseAlt - dip * 0.16;
        rig.beamMat.opacity = dip * 0.38;
        if (rawT >= 0.5) {
          this.syncEnvironmentFromSnapshot(ev.snapshot, false);
        }
        this.currentThrottle = 0.7;
        break;
      }
      case 'sensor_fault': {
        roll = Math.sin(rawT * Math.PI * 5) * 0.14 * (1 - rawT);
        this.currentThrottle = 0.55;
        break;
      }
      case 'charge': {
        alt = baseAlt - 0.12 + Math.sin(rawT * Math.PI * 2) * 0.03;
        this.currentThrottle = 0.5;
        break;
      }
      case 'crash':
      case 'cargo_damaged':
      case 'laser_hit': {
        const lunge = rawT < 0.35 ? rawT / 0.35 : 1 - (rawT - 0.35) / 0.65;
        rig.root.position.lerpVectors(this.animStartPos, this.animEndPos, Math.max(0, lunge));
        pitch = lunge * 0.25;
        roll = Math.sin(rawT * Math.PI * 6) * 0.2 * (1 - rawT);
        this.currentThrottle = 0.9;
        break;
      }
      case 'battery_empty': {
        alt = baseAlt - easeInOutCubic(rawT) * 0.42;
        roll = Math.sin(rawT * Math.PI * 3) * 0.1;
        this.currentThrottle = 0.02;
        break;
      }
      case 'victory': {
        alt = baseAlt + easeInOutCubic(rawT) * 0.28 + hoverBob;
        yawVal = this.animStartYaw + easeInOutCubic(rawT) * Math.PI * 2;
        if (isRival) this.rivalYaw = yawVal;
        else this.currentYaw = yawVal;
        this.currentThrottle = 0.85;
        break;
      }
      default:
        break;
    }

    rig.body.position.y = alt;
    rig.body.rotation.order = 'YXZ';
    rig.body.rotation.y = yawVal;
    rig.body.rotation.x = pitch;
    rig.body.rotation.z = roll;

    if (rawT >= 1) {
      const leftover = this.eventElapsed - this.eventDuration;
      this.finishActiveEvent();
      if (this.stepOnceMode) {
        this.isPlaying = false;
        this.stepOnceMode = false;
        if (this.eventIdx >= this.events.length - 1) {
          this.callbacks.onPlaybackEnd?.(true);
        }
      } else if (this.isPlaying) {
        this.advanceEvent(leftover);
      }
    }
  }

  private spawnSparks(x: number, y: number, z: number, hex: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.4;
      this.fxGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 1.5 + Math.random() * 2.4,
        vz: Math.sin(angle) * spd,
        life: 0,
        maxLife: 0.4 + Math.random() * 0.36,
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
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.fxGroup.add(mesh);
    this.rings.push({ mesh, life: 0, maxLife, maxScale, riseSpeed });
  }

  private updateFX(dt: number): void {
    for (const r of this.goalRings) {
      r.rotation.z += dt * 0.9;
      r.position.y = 0.22 + Math.sin(this.elapsed * 2.2) * 0.035;
    }

    for (const r of this.chargerRings) {
      r.rotation.y += dt * 1.4;
    }

    for (const sz of this.scanZoneMap.values()) {
      if (!sz.scanned) {
        sz.ring.rotation.z -= dt * 1.2;
        sz.ring.position.y = 0.22 + Math.sin(this.elapsed * 3.1) * 0.05;
        sz.core.rotation.y += dt * 2.1;
        sz.core.position.y = 0.34 + Math.sin(this.elapsed * 3.1 + 1) * 0.04;
      }
    }

    // Wind air-stream animation
    for (const w of this.windVisuals) {
      const spd = w.mode === 'push' ? 1.55 : 0.9;
      for (const s of w.streaks) {
        s.position.x += dt * spd;
        if (s.position.x > 0.48) s.position.x = -0.48;
      }
    }

    const dzPulse = 1 + Math.sin(this.elapsed * 2.6) * 0.05;
    for (const m of this.dropzoneMarkers) {
      m.scale.set(dzPulse, dzPulse, 1);
    }

    if (this.nextTileGroup.visible) {
      this.nextTileBracketMat.opacity = 0.58 + Math.sin(this.elapsed * 5) * 0.22;
    }

    for (const vis of this.packageMap.values()) {
      if (vis.group.parent === this.arenaGroup) {
        vis.group.rotation.y += dt * 0.65;
      } else {
        vis.group.rotation.y = 0;
      }
    }

    // Scroll plasma scanline texture on energy gates
    this.sharedTex.energyBarrier.offset.y = (this.sharedTex.energyBarrier.offset.y + dt * 0.42) % 1;

    // Gentle drift of atmospheric dust/snow/pollen motes
    if (this.motePoints) {
      const posAttr = this.motePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const count = this.moteSpeeds.length;
      const isSnow = this.themeId === 'rescue';
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        if (isSnow) {
          arr[idx + 1] -= dt * this.moteSpeeds[i] * 1.4;
          arr[idx] += Math.sin(this.elapsed * 0.9 + i) * dt * 0.14;
          if (arr[idx + 1] < 0.25) arr[idx + 1] = 5.4;
        } else {
          arr[idx + 1] += Math.sin(this.elapsed * 0.7 + i * 1.3) * dt * 0.08;
          arr[idx] += dt * this.moteSpeeds[i] * 0.25;
          if (arr[idx] > 10) arr[idx] = -10;
        }
      }
      posAttr.needsUpdate = true;
    }

    // Perimeter aviation/lab beacon pulse
    if (this.perimeterBeacons.length > 0) {
      const isRescue = this.themeId === 'rescue';
      for (let i = 0; i < this.perimeterBeacons.length; i++) {
        const phase = Math.sin(this.elapsed * (isRescue ? 5.2 : 2.1) + i * 1.4);
        this.perimeterBeacons[i].emissiveIntensity = isRescue
          ? phase > 0.2
            ? 2.2
            : 0.3
          : 0.65 + phase * 0.35;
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
      if (laser.warningDashes.visible) {
        const blink = 0.35 + Math.abs(Math.sin(this.elapsed * 9)) * 0.65;
        laser.warningDashes.children.forEach((child) => {
          ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = blink;
        });
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.fxGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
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
        (r.mesh.material as THREE.Material).dispose();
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

  private updateCameraMode(dt: number): void {
    const droneWorld = this.drone.root.position;

    // Smooth dynamic FOV per camera mode (wide cinematic FPV with subtle speed breathing)
    const isMoving =
      this.isPlaying && (this.activeEvent?.type === 'move' || this.activeEvent?.type === 'wind_push');
    const targetFov =
      this.cameraMode === 'fpv'
        ? this.activeEvent?.type === 'wind_push'
          ? 70
          : isMoving
          ? 66.5
          : 62
        : this.cameraMode === 'follow'
        ? 44
        : 38;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * expLerp(6.5, dt);
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraMode === 'follow') {
      this.drone.root.visible = true;
      this.camYaw += shortestAngleDelta(this.camYaw, this.currentYaw) * expLerp(6.8, dt);
      const fwdX = -Math.sin(this.camYaw);
      const fwdZ = -Math.cos(this.camYaw);
      const desiredPos = new THREE.Vector3(
        droneWorld.x - fwdX * 3.15,
        2.55,
        droneWorld.z - fwdZ * 3.15
      );
      const desiredTarget = new THREE.Vector3(
        droneWorld.x + fwdX * 1.15,
        0.58,
        droneWorld.z + fwdZ * 1.15
      );
      this.camera.position.lerp(desiredPos, expLerp(8.5, dt));
      this.controls.target.lerp(desiredTarget, expLerp(10, dt));
      this.camera.lookAt(this.controls.target);
      return;
    }

    if (this.cameraMode === 'fpv') {
      // Stabilized 3-axis cinema gimbal tracking drone heading, subtle forward pitch, and turn bank roll
      const speedScale = Math.max(1, Math.min(2.6, this.speed));
      this.camYaw += shortestAngleDelta(this.camYaw, this.currentYaw) * expLerp(10.5 * speedScale, dt);

      const alt = this.drone.body.position.y;
      const bodyPitch = this.drone.body.rotation.x;
      const bodyRoll = this.drone.body.rotation.z;
      const desiredPitch = -0.11 + bodyPitch * 0.34;
      const desiredRoll = bodyRoll * 0.48;

      this.camPitch += (desiredPitch - this.camPitch) * expLerp(9.5, dt);
      this.camRoll += (desiredRoll - this.camRoll) * expLerp(9.5, dt);

      const fwdX = -Math.sin(this.camYaw);
      const fwdZ = -Math.cos(this.camYaw);
      const desiredPos = new THREE.Vector3(
        droneWorld.x + fwdX * 0.42,
        alt + 0.06,
        droneWorld.z + fwdZ * 0.42
      );

      // Subtle cockpit vibration on crash / laser impact
      if (this.shakeIntensity > 0.002) {
        desiredPos.x += (Math.random() - 0.5) * this.shakeIntensity * 0.35;
        desiredPos.y += (Math.random() - 0.5) * this.shakeIntensity * 0.25;
        desiredPos.z += (Math.random() - 0.5) * this.shakeIntensity * 0.35;
        this.shakeIntensity *= Math.pow(0.06, dt);
      }

      this.camera.position.lerp(desiredPos, expLerp(16 * speedScale, dt));

      this.camEuler.set(this.camPitch, this.camYaw, this.camRoll, 'YXZ');
      this.camTargetQuat.setFromEuler(this.camEuler);
      this.camera.quaternion.slerp(this.camTargetQuat, expLerp(14 * speedScale, dt));

      // Keep OrbitControls target ahead in case user switches back to Orbit
      this.controls.target.set(
        droneWorld.x + fwdX * 2.4,
        Math.max(0.25, alt - 0.14),
        droneWorld.z + fwdZ * 2.4
      );

      // Hide own airframe once lens settles inside cockpit so props never clip the view
      this.drone.root.visible = this.camera.position.distanceTo(desiredPos) > 0.62;
      return;
    }

    this.drone.root.visible = true;

    // Orbit or Top-Down with OrbitControls
    if (this.cameraResetAnim) {
      this.cameraResetAnim.t = Math.min(1, this.cameraResetAnim.t + dt * 2.8);
      const e = easeInOutCubic(this.cameraResetAnim.t);
      this.camera.position.lerpVectors(this.cameraResetAnim.startPos, this.cameraResetAnim.endPos, e);
      this.controls.target.lerpVectors(this.cameraResetAnim.startTarget, this.cameraResetAnim.endTarget, e);
      if (this.cameraResetAnim.t >= 1) {
        this.cameraResetAnim = null;
      }
    }

    const baseTarget = this.cameraMode === 'topdown' ? new THREE.Vector3(0, 0, 0) : this.homeTarget;
    if (this.shakeIntensity > 0.002) {
      this.controls.target.set(
        baseTarget.x + (Math.random() - 0.5) * this.shakeIntensity,
        baseTarget.y + (Math.random() - 0.5) * this.shakeIntensity * 0.5,
        baseTarget.z + (Math.random() - 0.5) * this.shakeIntensity
      );
      this.shakeIntensity *= Math.pow(0.06, dt);
    } else if (!this.cameraResetAnim) {
      this.controls.target.lerp(baseTarget, expLerp(8, dt));
    }

    this.controls.update();
  }

  private animate = (): void => {
    if (this.pausedForHiddenTab || this.contextLost) return;
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    const rivalActive = this.isPlaying && this.activeEvent?.actorId === 'rival';
    const playerActive = this.isPlaying && Boolean(this.activeEvent) && !rivalActive;

    this.drone.updateIdle(dt, this.elapsed, playerActive ? this.currentThrottle : 0.22);
    if (this.rivalDrone.root.visible) {
      this.rivalDrone.updateIdle(dt, this.elapsed + 1.3, rivalActive ? this.currentThrottle : 0.26);
    }

    if (this.isPlaying && this.activeEvent) {
      this.updatePlayback(dt);
    }

    if (!playerActive) {
      const bob = (this.drone.body.userData.hoverOffset as number) ?? 0;
      const microRoll = (this.drone.body.userData.microRoll as number) ?? 0;
      const microPitch = (this.drone.body.userData.microPitch as number) ?? 0;
      const baseAlt = this.lastSnapshot?.rthTriggered ? 0.28 : this.victoryMode ? 0.94 : 0.68;
      this.drone.body.position.y += (baseAlt + bob - this.drone.body.position.y) * Math.min(1, dt * 8);
      this.drone.body.rotation.order = 'YXZ';
      this.drone.body.rotation.x += (microPitch - this.drone.body.rotation.x) * Math.min(1, dt * 8);
      this.drone.body.rotation.z += (microRoll - this.drone.body.rotation.z) * Math.min(1, dt * 8);
      if (this.victoryMode) {
        this.currentYaw += dt * 0.65;
      }
      this.drone.body.rotation.y = this.currentYaw;
    }

    if (this.rivalDrone.root.visible && !rivalActive) {
      const rBob = (this.rivalDrone.body.userData.hoverOffset as number) ?? 0;
      const rRoll = (this.rivalDrone.body.userData.microRoll as number) ?? 0;
      const rPitch = (this.rivalDrone.body.userData.microPitch as number) ?? 0;
      const sameTile =
        this.lastSnapshot?.rival &&
        this.lastSnapshot.rival.x === this.lastSnapshot.droneX &&
        this.lastSnapshot.rival.y === this.lastSnapshot.droneY;
      const rAlt = sameTile ? 0.96 : 0.8;
      this.rivalDrone.body.position.y += (rAlt + rBob - this.rivalDrone.body.position.y) * Math.min(1, dt * 8);
      this.rivalDrone.body.rotation.order = 'YXZ';
      this.rivalDrone.body.rotation.x += (rPitch - this.rivalDrone.body.rotation.x) * Math.min(1, dt * 8);
      this.rivalDrone.body.rotation.z += (rRoll - this.rivalDrone.body.rotation.z) * Math.min(1, dt * 8);
      this.rivalDrone.body.rotation.y = this.rivalYaw;
    }

    this.updateFX(dt);
    this.updateCameraMode(dt);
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
      if (!this.userAdjustedCamera && (this.cameraMode === 'orbit' || this.cameraMode === 'topdown')) {
        this.camera.position.copy(this.cameraMode === 'topdown' ? this.topDownCamPos : this.homeCamPos);
        this.controls.target.copy(this.cameraMode === 'topdown' ? new THREE.Vector3(0, 0, 0) : this.homeTarget);
        this.controls.update();
      }
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver.disconnect();
    this.disposeGroup(this.arenaGroup, false);
    this.disposeGroup(this.trailGroup, false);
    this.disposeGroup(this.fxGroup, false);
    this.disposeGroup(this.ghostGroup, false);
    this.disposeGroup(this.nextTileGroup, false);
    this.disposeGroup(this.drone.root, false);
    this.disposeGroup(this.rivalDrone.root, false);
    this.trailNormalMat.dispose();
    this.trailCargoMat.dispose();
    this.trailBoostMat.dispose();
    this.skyDome?.geometry.dispose();
    this.skyMat?.dispose();
    this.motePoints?.geometry.dispose();
    this.moteMat?.dispose();
    this.envRenderTarget?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
