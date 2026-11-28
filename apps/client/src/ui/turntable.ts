import {
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { WindupModel } from '../windupModel.js';
import type { Stage } from '../scene.js';
import { MODEL_COUNT } from '../windupModels.js';

/** A brass turntable with a rotating Windup, shown behind the title screen and the lobby. */
export class Turntable {
  readonly group = new Group();
  private model: WindupModel | null = null;
  private readonly platform: Group;
  private angle = 0.6;
  private shown = false;
  private key = '';

  constructor(private readonly stage: Stage) {
    const brass = new MeshStandardMaterial({
      color: 0xd9a441,
      flatShading: true,
      roughness: 0.4,
      metalness: 0.3,
    });
    const base = new Mesh(new CylinderGeometry(1.5, 1.7, 0.25, 24), brass);
    base.position.y = -0.125;
    const top = new Mesh(
      new CylinderGeometry(1.35, 1.35, 0.04, 24),
      new MeshStandardMaterial({ color: 0x3f9d7c, flatShading: true, roughness: 0.9 }),
    );
    top.position.y = 0.0;
    base.castShadow = base.receiveShadow = true;
    this.platform = new Group();
    this.platform.add(base, top);
    this.group.add(this.platform);
    // Far from any course (courses are near the origin) so both can live in one scene.
    this.group.position.set(0, 0, 400);
    this.group.visible = false;
    stage.scene.add(this.group);
  }

  /** Shows the turntable with the given Windup model and accent colour. */
  show(model: number, color: number): void {
    const key = `${model}:${color}`;
    if (!this.shown || key !== this.key) {
      this.model?.dispose();
      if (this.model) this.group.remove(this.model.group);
      this.model = new WindupModel(color, model % MODEL_COUNT);
      this.model.group.scale.setScalar(1.45);
      this.group.add(this.model.group);
      this.key = key;
    }
    if (!this.shown) {
      this.shown = true;
      this.group.visible = true;
      const { camera, rig } = this.stage;
      rig.menuMode = true;
      camera.position.set(0, 2.0, 400 + 6.6);
      camera.lookAt(0, 1.0, 400);
      // Push the turntable to the right so the menu card has room on the left.
      const w = window.innerWidth;
      camera.setViewOffset(w, window.innerHeight, -w * 0.27, 0, w, window.innerHeight);
    }
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.group.visible = false;
    this.stage.rig.menuMode = false;
    this.stage.camera.clearViewOffset();
  }

  update(dt: number): void {
    if (!this.shown || !this.model) return;
    this.angle += dt * 0.7;
    this.platform.rotation.y = this.angle;
    this.model.group.rotation.y = 0;
    this.model.update(dt, {
      status: 'idle',
      speed: 0,
      yaw: Math.PI * 0.15 + this.angle,
      key: 0.9,
      toppleProgress: null,
      swingProgress: null,
      immune: false,
      sprinting: false,
    });
    this.model.group.position.set(0, 0, 0);
  }
}

// ---------------------------------------------------------------- lobby thumbnails

let thumbRenderer: WebGLRenderer | null = null;
const thumbCache = new Map<number, string[]>();

/** One small image of each Windup model in the given accent colour (cached). */
export function windupThumbnails(color: number, size = 128): string[] {
  const cached = thumbCache.get(color);
  if (cached) return cached;
  thumbRenderer ??= new WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  const r = thumbRenderer;
  r.setSize(size, size, false);
  r.setPixelRatio(1);
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x886644, 2.2));
  const sun = new DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const cam = new PerspectiveCamera(32, 1, 0.1, 20);
  cam.position.set(0.9, 1.1, 3.3);
  cam.lookAt(0, 0.58, 0);
  const out: string[] = [];
  for (let i = 0; i < MODEL_COUNT; i++) {
    const m = new WindupModel(color, i);
    m.group.rotation.y = 0.5;
    scene.add(m.group);
    m.update(0.016, {
      status: 'idle',
      speed: 0,
      yaw: 0.5,
      key: 0.9,
      toppleProgress: null,
      swingProgress: null,
      immune: false,
      sprinting: false,
    });
    r.render(scene, cam);
    out.push(r.domElement.toDataURL('image/png'));
    scene.remove(m.group);
    m.dispose();
  }
  thumbCache.set(color, out);
  return out;
}
