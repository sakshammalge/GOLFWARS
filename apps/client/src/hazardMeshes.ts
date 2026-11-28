import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  type BufferGeometry,
  type Object3D,
} from 'three';
import {
  HAZARD_TICK_HZ,
  cycleTick,
  hazardPose,
  hazardWarning,
  rollerSpin,
  zoneActive,
  type Hazard,
  type Hole,
} from '@golfwars/courses';

const STEEL = 0xc9d1d9;

interface View {
  hazard: Hazard;
  obj: Object3D;
  update(tick: number, time: number): void;
}

/**
 * Draws a hole's live hazards. Everything is a pure function of the (fractional) sim tick, the
 * same functions the physics uses (`hazardPose`, `zoneActive`), so the picture matches what pushes
 * the balls without any network traffic. Call `update` every frame with the tick being rendered.
 */
export class HazardViews {
  readonly group = new Group();
  private readonly views: View[] = [];
  private readonly geos: BufferGeometry[] = [];
  private readonly mats: (MeshStandardMaterial | MeshBasicMaterial)[] = [];

  constructor(hole: Hole) {
    this.group.name = 'hazards';
    for (const hz of hole.hazards) {
      const v = this.build(hz);
      if (v) {
        this.views.push(v);
        this.group.add(v.obj);
      }
    }
  }

  /** Hazards that need a HUD warning right now (a timed zone about to act), for the toast. */
  warning(hole: Hole, tick: number): Hazard | null {
    for (const hz of hole.hazards) if (hazardWarning(hz, tick)) return hz;
    return null;
  }

  update(tick: number, time: number): void {
    for (const v of this.views) v.update(tick, time);
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }

  private mat(color: number, roughness = 0.7, metalness = 0): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ color, flatShading: true, roughness, metalness });
    this.mats.push(m);
    return m;
  }

  private box(w: number, h: number, d: number, m: MeshStandardMaterial, x = 0, y = 0, z = 0): Mesh {
    const g = new BoxGeometry(w, h, d);
    this.geos.push(g);
    const mesh = new Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  private build(hz: Hazard): View | null {
    switch (hz.kind) {
      case 'tilter': {
        // The knife: a silver blade with a darker spine strip, tilting like a seesaw.
        const g = new Group();
        const [w, t, d] = hz.size;
        g.add(this.box(w, t, d, this.mat(hz.color ?? 0xe6edf3, 0.35, 0.15)));
        g.add(
          this.box(w * 0.18, t * 1.4, d * 0.98, this.mat(0x8e99a6, 0.4, 0.15), w * 0.4, t * 0.2, 0),
        );
        g.add(
          this.box(
            w * 0.7,
            0.012,
            d * 0.9,
            this.mat(0xffffff, 0.4, 0.1),
            -w * 0.05,
            t / 2 + 0.003,
            0,
          ),
        );
        return {
          hazard: hz,
          obj: g,
          update: (tick) => {
            const p = hazardPose(hz, tick)!;
            g.position.set(...p.pos);
            g.quaternion.set(...p.quat);
          },
        };
      }
      case 'slider': {
        // A sugar cube with a slightly lighter inset so the edges read.
        const g = new Group();
        const [w, h, d] = hz.size;
        g.add(this.box(w, h, d, this.mat(hz.color ?? 0xf7f3ea, 0.95)));
        g.add(this.box(w * 0.86, h * 1.02, d * 0.86, this.mat(0xffffff, 1)));
        return {
          hazard: hz,
          obj: g,
          update: (tick) => {
            const p = hazardPose(hz, tick)!;
            g.position.set(...p.pos);
            g.quaternion.set(...p.quat);
          },
        };
      }
      case 'roller': {
        // The orange: a lumpy sphere with a green stem nub.
        const g = new Group();
        const geo = new IcosahedronGeometry(hz.radius, 2);
        this.geos.push(geo);
        const orange = new Mesh(geo, this.mat(hz.color ?? 0xff8c1a, 0.6));
        orange.castShadow = true;
        const spin = new Group();
        spin.add(orange);
        const stem = new Mesh(new CylinderGeometry(0.05, 0.07, 0.12, 6), this.mat(0x3b8a3a));
        this.geos.push(stem.geometry);
        stem.position.y = hz.radius * 0.98;
        spin.add(stem);
        g.add(spin);
        return {
          hazard: hz,
          obj: g,
          update: (tick) => {
            const p = hazardPose(hz, tick)!;
            g.position.set(...p.pos);
            spin.rotation.set(
              rollerSpin(hz, tick) * (hz.reverse ? -1 : 1),
              0,
              rollerSpin(hz, tick) * 0.4,
            );
          },
        };
      }
      case 'popper': {
        // Toaster plate with two slots; bread slices pop up when the toaster fires.
        const g = new Group();
        const [w, d] = hz.footprint;
        g.position.set(hz.position[0], hz.position[1], hz.position[2]);
        g.rotation.y = (hz.rotation * Math.PI) / 180;
        g.add(this.box(w, 0.05, d, this.mat(STEEL, 0.35, 0.15), 0, 0.025, 0));
        const slotMat = this.mat(0x1d1d22, 0.9);
        const slices: Mesh[] = [];
        for (const sx of [-w * 0.22, w * 0.22]) {
          g.add(this.box(w * 0.3, 0.02, d * 0.82, slotMat, sx, 0.055, 0));
          const bread = this.box(w * 0.26, 0.5, 0.1, this.mat(0xe9c88a, 0.9), sx, 0.0, 0);
          bread.rotation.y = Math.PI / 2;
          bread.scale.set(1, 1, 1);
          slices.push(bread);
          g.add(bread);
        }
        const lamp = this.mat(0xff6a2a, 0.5);
        const glow = this.box(w * 0.9, 0.03, 0.05, lamp, 0, 0.06, d / 2 - 0.08);
        g.add(glow);
        return {
          hazard: hz,
          obj: g,
          update: (tick) => {
            const c = cycleTick(hz, tick) / HAZARD_TICK_HZ;
            // Bread rises in the first 0.35 s of each cycle, then drops back out of sight.
            const up = c < 0.35 ? Math.sin((c / 0.35) * Math.PI) : 0;
            for (const s of slices) {
              s.position.y = -0.2 + up * 0.75;
              s.visible = up > 0.01;
            }
            const warn = hazardWarning(hz, tick);
            lamp.emissive.setHex(warn ? 0xff4400 : 0x000000);
            lamp.emissiveIntensity = warn ? 0.6 + 0.4 * Math.sin(tick * 0.4) : 0;
          },
        };
      }
      case 'gust': {
        // Steam vent: a grate on the floor and a stream of puffs that fills in when it blows.
        const g = new Group();
        const [w, d] = hz.footprint;
        g.position.set(hz.position[0], hz.position[1], hz.position[2]);
        g.add(this.box(w, 0.03, d, this.mat(0x6b7886, 0.45, 0.15), 0, 0.016, 0));
        for (let i = -3; i <= 3; i++)
          g.add(this.box(w * 0.9, 0.04, 0.05, this.mat(0x2a2f36, 0.6), 0, 0.03, (i * d) / 8));
        const puffMat = new MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
        });
        this.mats.push(puffMat);
        const puffGeo = new SphereGeometry(0.32, 8, 6);
        this.geos.push(puffGeo);
        const puffs: Mesh[] = [];
        for (let i = 0; i < 14; i++) {
          const p = new Mesh(puffGeo, puffMat);
          puffs.push(p);
          g.add(p);
        }
        const len = Math.hypot(hz.dir[0], hz.dir[1]) || 1;
        const dx = hz.dir[0] / len;
        const dz = hz.dir[1] / len;
        return {
          hazard: hz,
          obj: g,
          update: (tick, time) => {
            const on = zoneActive(hz, tick);
            const warn = hazardWarning(hz, tick);
            puffs.forEach((p, i) => {
              const ph = (time * (on ? 0.9 : 0.35) + i / puffs.length) % 1;
              p.visible = on || (warn && i % 3 === 0);
              const reach = (on ? w : 0.4) * ph;
              p.position.set(
                ((i % 4) - 1.5) * 0.3 + dx * reach,
                0.3 + ph * (on ? 1.4 : 0.8),
                (((i * 7) % 5) - 2) * (d / 6) + dz * reach,
              );
              p.scale.setScalar(0.5 + ph * 1.3);
              puffMat.opacity = on ? 0.5 : 0.28;
            });
          },
        };
      }
    }
  }
}
