import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  OctahedronGeometry,
  TorusGeometry,
  type BufferGeometry,
  type MeshStandardMaterial,
} from 'three';

/** The movable parts every Windup model exposes to the shared animation code (idle/run/swing/topple/frozen). */
export interface Rig {
  /** Everything that leans and falls over (torso, head, arms, legs, key). */
  pivot: Group;
  head: Group;
  armL: Group;
  armRYaw: Group;
  armRPitch: Group;
  legL: Group;
  legR: Group;
  /** The brass key on the back; spins around z. */
  keyGroup: Group;
}

export interface BuildKit {
  mat(color: number, roughness?: number, metalness?: number): MeshStandardMaterial;
  mesh(
    geo: BufferGeometry,
    material: MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    rx?: number,
    ry?: number,
    rz?: number,
  ): Mesh;
  /** Tinted with the player's colour. */
  accent: MeshStandardMaterial;
  accentDark: MeshStandardMaterial;
}

const BRASS = 0xd9a441;
const DARK = 0x2a2a33;
const WOOD = 0x9a6a3a;

/** Display order: index = wire id (`WINDUP_MODELS`). */
export const MODEL_COUNT = 4;

/** The brass key on the back, shared by all models (stem plus two flat wings, spinning around z). */
function addKey(kit: BuildKit, rig: Rig, y: number, z: number): void {
  const brass = kit.mat(BRASS, 0.45, 0.15);
  rig.keyGroup.position.set(0, y, z);
  rig.keyGroup.add(
    kit.mesh(new CylinderGeometry(0.04, 0.04, 0.16, 6), brass, 0, 0, 0.04, Math.PI / 2),
    kit.mesh(new BoxGeometry(0.4, 0.14, 0.04), brass, 0, 0, 0.14),
    kit.mesh(new BoxGeometry(0.14, 0.4, 0.04), brass, 0, 0, 0.1),
  );
}

/** The club arm: upper arm in `skin`, shaft and head in wood. The swing animation drives armRYaw / armRPitch. */
function addClubArm(
  kit: BuildKit,
  rig: Rig,
  skin: MeshStandardMaterial,
  x: number,
  y: number,
): void {
  const wood = kit.mat(WOOD);
  rig.armRYaw.position.set(x, y, 0);
  rig.armRYaw.add(rig.armRPitch);
  rig.armRPitch.add(
    kit.mesh(new BoxGeometry(0.12, 0.3, 0.12), skin, 0, -0.13, 0),
    kit.mesh(new CylinderGeometry(0.03, 0.03, 0.5, 6), wood, 0, -0.42, 0),
    kit.mesh(new BoxGeometry(0.1, 0.3, 0.1), wood, 0, -0.72, 0),
  );
}

/** Returns the material whose emissive glow shows bonk immunity. */
export type ModelBuilder = (kit: BuildKit, rig: Rig) => MeshStandardMaterial;

/** 0. Sprocket: a tin robot with a dented visor. Accent: chest plate and shoulder bolts. */
export const buildSprocket: ModelBuilder = (kit, rig) => {
  const tin = kit.mat(0x9aa7b4, 0.45, 0.12);
  const tinDark = kit.mat(0x6b7886, 0.5, 0.12);
  const glass = kit.mat(0x1c2b3a, 0.3, 0.1);
  const lamp = kit.mat(0xffe27a, 0.3, 0);
  const body = kit.mesh(new BoxGeometry(0.56, 0.5, 0.42), tin, 0, 0.55, 0);
  const plate = kit.mesh(new BoxGeometry(0.32, 0.28, 0.04), kit.accent, 0, 0.55, -0.22);
  const vent = kit.mesh(new BoxGeometry(0.2, 0.04, 0.04), tinDark, 0, 0.4, -0.22);
  const belt = kit.mesh(new BoxGeometry(0.58, 0.07, 0.44), tinDark, 0, 0.34, 0);
  rig.head.position.set(0, 0.97, 0);
  rig.head.add(
    kit.mesh(new BoxGeometry(0.42, 0.36, 0.38), tin, 0, 0, 0),
    kit.mesh(new BoxGeometry(0.34, 0.12, 0.05), glass, 0, 0.04, -0.2), // visor
    // The dent: a wedge knocked into the visor's upper corner.
    kit.mesh(new BoxGeometry(0.1, 0.07, 0.06), tinDark, 0.1, 0.12, -0.2, 0, 0, 0.6),
    kit.mesh(new BoxGeometry(0.05, 0.05, 0.05), lamp, -0.1, 0.04, -0.23),
    kit.mesh(new BoxGeometry(0.05, 0.05, 0.05), lamp, 0.02, 0.04, -0.23),
    kit.mesh(new CylinderGeometry(0.015, 0.015, 0.2, 5), tinDark, 0.12, 0.28, 0),
    kit.mesh(new IcosahedronGeometry(0.04, 0), kit.accent, 0.12, 0.4, 0),
  );
  for (const [leg, x] of [
    [rig.legL, -0.15],
    [rig.legR, 0.15],
  ] as const) {
    leg.position.set(x, 0.3, 0);
    leg.add(
      kit.mesh(new BoxGeometry(0.15, 0.22, 0.15), tinDark, 0, -0.1, 0),
      kit.mesh(new BoxGeometry(0.19, 0.08, 0.28), kit.mat(DARK), 0, -0.26, -0.04),
    );
  }
  rig.armL.position.set(-0.36, 0.72, 0);
  rig.armL.add(
    kit.mesh(new BoxGeometry(0.12, 0.36, 0.12), tin, 0, -0.16, 0),
    kit.mesh(new IcosahedronGeometry(0.06, 0), kit.accent, 0, 0.02, 0),
  );
  addClubArm(kit, rig, tin, 0.36, 0.72);
  rig.armRPitch.add(kit.mesh(new IcosahedronGeometry(0.06, 0), kit.accent, 0, 0.02, 0));
  addKey(kit, rig, 0.58, 0.3);
  rig.pivot.add(
    body,
    plate,
    vent,
    belt,
    rig.head,
    rig.legL,
    rig.legR,
    rig.armL,
    rig.armRYaw,
    rig.keyGroup,
  );
  return tin;
};

/** 1. Marmalade: a wooden duck on wheels. Accent: the scarf and wing tips. */
export const buildMarmalade: ModelBuilder = (kit, rig) => {
  const wood = kit.mat(0xe0b060, 0.85);
  const woodDark = kit.mat(0xa8793a, 0.9);
  const beak = kit.mat(0xf07a1a, 0.7);
  const dark = kit.mat(DARK);
  const body = kit.mesh(new IcosahedronGeometry(0.34, 1), wood, 0, 0.5, 0.02);
  body.scale.set(1, 0.9, 1.15);
  const tail = kit.mesh(new ConeGeometry(0.12, 0.3, 5), woodDark, 0, 0.62, 0.42, -1.1);
  const scarf = kit.mesh(
    new TorusGeometry(0.2, 0.06, 5, 10),
    kit.accent,
    0,
    0.8,
    -0.04,
    Math.PI / 2,
  );
  rig.head.position.set(0, 0.98, -0.04);
  rig.head.add(
    kit.mesh(new IcosahedronGeometry(0.22, 1), wood, 0, 0, 0),
    kit.mesh(new BoxGeometry(0.2, 0.06, 0.2), beak, 0, -0.04, -0.26),
    kit.mesh(new BoxGeometry(0.16, 0.03, 0.14), beak, 0, -0.08, -0.25),
    kit.mesh(new IcosahedronGeometry(0.035, 0), dark, -0.1, 0.07, -0.17),
    kit.mesh(new IcosahedronGeometry(0.035, 0), dark, 0.1, 0.07, -0.17),
    kit.mesh(new ConeGeometry(0.05, 0.12, 4), kit.accent, 0, 0.26, 0.02),
  );
  // Wheels instead of legs: the rotation the animation applies to the legs spins them.
  for (const [leg, x] of [
    [rig.legL, -0.22],
    [rig.legR, 0.22],
  ] as const) {
    leg.position.set(x, 0.16, 0.02);
    leg.add(
      kit.mesh(new CylinderGeometry(0.16, 0.16, 0.1, 12), dark, 0, 0, 0, 0, 0, Math.PI / 2),
      kit.mesh(
        new CylinderGeometry(0.06, 0.06, 0.12, 6),
        kit.mat(BRASS, 0.4, 0.2),
        0,
        0,
        0,
        0,
        0,
        Math.PI / 2,
      ),
      kit.mesh(new BoxGeometry(0.02, 0.28, 0.04), woodDark, 0, 0, 0),
    );
  }
  rig.armL.position.set(-0.34, 0.62, 0);
  rig.armL.add(
    kit.mesh(new BoxGeometry(0.06, 0.3, 0.2), wood, 0, -0.1, 0),
    kit.mesh(new BoxGeometry(0.07, 0.1, 0.22), kit.accent, 0, -0.26, 0),
  );
  addClubArm(kit, rig, woodDark, 0.34, 0.62);
  addKey(kit, rig, 0.62, 0.36);
  rig.pivot.add(
    body,
    tail,
    scarf,
    rig.head,
    rig.legL,
    rig.legR,
    rig.armL,
    rig.armRYaw,
    rig.keyGroup,
  );
  return wood;
};

/** 2. Captain Fizz: a bottle-cap soldier. Accent: the tunic sash, plume and epaulettes. */
export const buildFizz: ModelBuilder = (kit, rig) => {
  const cap = kit.mat(0xd8d8d0, 0.4, 0.15);
  const capDark = kit.mat(0x8f1f1f, 0.5, 0.1);
  const skin = kit.mat(0xf2d3b0);
  const dark = kit.mat(DARK);
  const gold = kit.mat(0xe6c04a, 0.4, 0.15);
  // Body: a crimped cap standing on its rim, with a ridge ring and a printed top.
  const body = kit.mesh(new CylinderGeometry(0.3, 0.27, 0.46, 16), capDark, 0, 0.55, 0);
  const ridge = kit.mesh(new CylinderGeometry(0.33, 0.33, 0.07, 16), cap, 0, 0.3, 0);
  const crimp = kit.mesh(new CylinderGeometry(0.335, 0.335, 0.06, 20), cap, 0, 0.78, 0);
  const sash = kit.mesh(new BoxGeometry(0.62, 0.1, 0.5), kit.accent, 0, 0.55, 0, 0, 0, 0.5);
  const medal = kit.mesh(new OctahedronGeometry(0.06, 0), gold, -0.14, 0.62, -0.28);
  rig.head.position.set(0, 0.96, 0);
  rig.head.add(
    kit.mesh(new IcosahedronGeometry(0.2, 1), skin, 0, 0, 0),
    kit.mesh(new IcosahedronGeometry(0.04, 0), dark, -0.08, 0.02, -0.17),
    kit.mesh(new IcosahedronGeometry(0.04, 0), dark, 0.08, 0.02, -0.17),
    kit.mesh(new BoxGeometry(0.2, 0.04, 0.05), dark, 0, -0.07, -0.19), // moustache
    // Shako hat with a plume.
    kit.mesh(new CylinderGeometry(0.17, 0.2, 0.26, 10), cap, 0, 0.2, 0),
    kit.mesh(new BoxGeometry(0.3, 0.03, 0.1), dark, 0, 0.1, -0.2),
    kit.mesh(new ConeGeometry(0.05, 0.3, 5), kit.accent, 0, 0.45, 0.02),
  );
  for (const [leg, x] of [
    [rig.legL, -0.15],
    [rig.legR, 0.15],
  ] as const) {
    leg.position.set(x, 0.3, 0);
    leg.add(
      kit.mesh(new BoxGeometry(0.14, 0.22, 0.14), kit.mat(0x2f3b5c), 0, -0.1, 0),
      kit.mesh(new BoxGeometry(0.18, 0.08, 0.27), dark, 0, -0.26, -0.04),
    );
  }
  rig.armL.position.set(-0.36, 0.72, 0);
  rig.armL.add(
    kit.mesh(new BoxGeometry(0.11, 0.34, 0.11), capDark, 0, -0.15, 0),
    kit.mesh(new BoxGeometry(0.15, 0.06, 0.15), kit.accent, 0, 0.02, 0),
  );
  addClubArm(kit, rig, skin, 0.36, 0.72);
  rig.armRPitch.add(kit.mesh(new BoxGeometry(0.15, 0.06, 0.15), kit.accent, 0, 0.02, 0));
  addKey(kit, rig, 0.58, 0.3);
  rig.pivot.add(
    body,
    ridge,
    crimp,
    sash,
    medal,
    rig.head,
    rig.legL,
    rig.legR,
    rig.armL,
    rig.armRYaw,
    rig.keyGroup,
  );
  return capDark;
};

/** 3. Pip: a clockwork mouse in a tiny cap. Smaller and rounder. Accent: the cap and tail ribbon. */
export const buildPip: ModelBuilder = (kit, rig) => {
  const fur = kit.mat(0xb8b3ad, 0.8);
  const pink = kit.mat(0xf3a6b8, 0.7);
  const dark = kit.mat(DARK);
  const body = kit.mesh(new IcosahedronGeometry(0.3, 1), fur, 0, 0.45, 0);
  body.scale.set(1, 1.05, 1.1);
  const belly = kit.mesh(new IcosahedronGeometry(0.2, 1), pink, 0, 0.42, -0.18);
  belly.scale.set(1, 1, 0.5);
  const tail = new Group();
  tail.add(
    kit.mesh(new CylinderGeometry(0.02, 0.03, 0.3, 5), pink, 0, 0, 0, Math.PI / 2.4),
    kit.mesh(new CylinderGeometry(0.015, 0.02, 0.3, 5), pink, 0, 0.17, 0.2, -Math.PI / 3),
    kit.mesh(new IcosahedronGeometry(0.045, 0), kit.accent, 0, 0.3, 0.3),
  );
  tail.position.set(0, 0.3, 0.32);
  rig.head.position.set(0, 0.88, -0.04);
  rig.head.add(
    kit.mesh(new IcosahedronGeometry(0.22, 1), fur, 0, 0, 0),
    kit.mesh(new ConeGeometry(0.12, 0.26, 6), fur, 0, -0.03, -0.26, -Math.PI / 2),
    kit.mesh(new IcosahedronGeometry(0.04, 0), pink, 0, -0.03, -0.39),
    kit.mesh(new IcosahedronGeometry(0.04, 0), dark, -0.09, 0.06, -0.17),
    kit.mesh(new IcosahedronGeometry(0.04, 0), dark, 0.09, 0.06, -0.17),
    kit.mesh(new CylinderGeometry(0.11, 0.11, 0.03, 10), pink, -0.18, 0.18, 0.02, 0, 0, 0.5),
    kit.mesh(new CylinderGeometry(0.11, 0.11, 0.03, 10), pink, 0.18, 0.18, 0.02, 0, 0, -0.5),
    // The tiny cap, tilted.
    kit.mesh(new CylinderGeometry(0.12, 0.15, 0.1, 10), kit.accent, 0, 0.21, 0, 0.12, 0, 0.12),
    kit.mesh(new BoxGeometry(0.16, 0.025, 0.1), kit.accentDark, 0, 0.17, -0.15),
  );
  for (const [leg, x] of [
    [rig.legL, -0.13],
    [rig.legR, 0.13],
  ] as const) {
    leg.position.set(x, 0.27, 0);
    leg.add(
      kit.mesh(new BoxGeometry(0.13, 0.16, 0.13), fur, 0, -0.07, 0),
      kit.mesh(new BoxGeometry(0.17, 0.07, 0.26), pink, 0, -0.2, -0.05),
    );
  }
  rig.armL.position.set(-0.32, 0.62, 0);
  rig.armL.add(kit.mesh(new BoxGeometry(0.1, 0.3, 0.1), fur, 0, -0.13, 0));
  addClubArm(kit, rig, fur, 0.32, 0.62);
  addKey(kit, rig, 0.5, 0.3);
  rig.pivot.add(
    body,
    belly,
    tail,
    rig.head,
    rig.legL,
    rig.legR,
    rig.armL,
    rig.armRYaw,
    rig.keyGroup,
  );
  return fur;
};

export const MODEL_BUILDERS: readonly ModelBuilder[] = [
  buildSprocket,
  buildMarmalade,
  buildFizz,
  buildPip,
];
