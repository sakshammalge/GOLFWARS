import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { Keys } from './input.js';
import { settings } from './settings.js';

const MIN_PITCH = MathUtils.degToRad(15);
const MAX_PITCH = MathUtils.degToRad(70);
const MIN_DIST = 3;
const MAX_DIST = 18;
const KEY_ORBIT_SPEED = 1.8; // rad/s for Z/C (Q is the gadget key)
const DRAG_SPEED = 0.005; // rad/px

/** A right-button press that moves less than this (px) is a click (club swing), not an orbit drag. */
const CLICK_MAX_MOVE = 5;

/**
 * Third-person orbit camera that follows a target (the Windup, or the ball after a shot). Orbit
 * with right/middle mouse drag or Z/C, zoom with the wheel; a right click without dragging calls
 * `onRightClick` (the club swing). Pitch and distance are clamped so the camera never flips or ends
 * up inside the scene's geometry at a sensible scale.
 */
export class CameraRig {
  yaw = 0;
  pitch = MathUtils.degToRad(50);
  distance = 7;
  /** Zoom limit (raised by the wide-shot test hook only). */
  maxDistance = MAX_DIST;
  /** Called on a right click that was not a drag. */
  onRightClick: () => void = () => {};
  readonly target = new Vector3();
  /** Camera shake energy (decays); added by `shake`, skipped when reduced shake is on. */
  private shakeAmount = 0;
  /** Fixed look-at override for menu scenes (null = follow the target). */
  menuMode = false;
  private readonly goal = new Vector3();

  constructor(
    readonly camera: PerspectiveCamera,
    dom: HTMLElement,
    private readonly keys: Keys,
  ) {
    let dragging = false;
    let moved = 0;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerdown', (e) => {
      if (e.button === 2 || e.button === 1) {
        dragging = true;
        moved = 0;
        dom.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
    });
    dom.addEventListener('pointerup', (e) => {
      if (dragging && (e.button === 2 || e.button === 1)) {
        dragging = false;
        if (e.button === 2 && moved < CLICK_MAX_MOVE) this.onRightClick();
      }
    });
    dom.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      const { mouseSens, invertOrbit } = settings.get();
      const k = DRAG_SPEED * mouseSens * (invertOrbit ? -1 : 1);
      this.orbit(-e.movementX * k, e.movementY * k);
    });
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.001));
      },
      { passive: false },
    );
  }

  orbit(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = MathUtils.clamp(this.pitch + dPitch, MIN_PITCH, MAX_PITCH);
  }

  zoom(factor: number): void {
    this.distance = MathUtils.clamp(this.distance * factor, MIN_DIST, this.maxDistance);
  }

  /** Horizontal unit direction the camera looks along (from camera towards the target). */
  forwardXZ(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** Jump straight to a target position (no smoothing). */
  snapTo(x: number, y: number, z: number): void {
    if (this.pinned) return;
    this.target.set(x, y, z);
    this.goal.copy(this.target);
    this.apply();
  }

  /** Dev screenshots only: hold the camera on a fixed point (null releases it). */
  pin(p: [number, number, number] | null): void {
    this.pinned = p !== null;
    if (p) {
      this.target.set(...p);
      this.goal.set(...p);
    }
  }
  private pinned = false;

  setFollow(x: number, y: number, z: number): void {
    if (this.pinned) return;
    this.goal.set(x, y, z);
  }

  /** Adds a short shake (0..1); ignored with the "reduced camera shake" setting. */
  shake(amount: number): void {
    if (settings.get().reducedShake) return;
    this.shakeAmount = Math.min(1, this.shakeAmount + amount);
  }

  update(dt: number): void {
    if (this.menuMode) return;
    this.yaw += this.keys.axis('KeyC', 'KeyZ') * KEY_ORBIT_SPEED * dt;
    this.target.lerp(this.goal, 1 - Math.exp(-8 * dt));
    this.apply();
  }

  private apply(): void {
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance,
    );
    if (this.shakeAmount > 0.001) {
      const a = this.shakeAmount * 0.12;
      this.camera.position.x += (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a;
      this.camera.position.z += (Math.random() - 0.5) * a;
      this.shakeAmount *= 0.88;
    }
    this.camera.lookAt(this.target);
  }
}
