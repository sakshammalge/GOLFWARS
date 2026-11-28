import { parseHole, type Hole } from './schema.js';
import hole1 from '../holes/hole1-straight.json' with { type: 'json' };
import hole2 from '../holes/hole2-dogleg.json' with { type: 'json' };
import hole3 from '../holes/hole3-bumpers.json' with { type: 'json' };
import kt1 from '../holes/kt1-placemat-opener.json' with { type: 'json' };
import kt2 from '../holes/kt2-cutlery-crossing.json' with { type: 'json' };
import kt3 from '../holes/kt3-cereal-box-canyon.json' with { type: 'json' };
import kt4 from '../holes/kt4-sugar-cube-maze.json' with { type: 'json' };
import kt5 from '../holes/kt5-fruit-bowl-loop.json' with { type: 'json' };
import kt6 from '../holes/kt6-teapot-finale.json' with { type: 'json' };
import tutorial from '../holes/tutorial.json' with { type: 'json' };

/** The "Kitchen Table" course, in play order. Parsed (and so validated) at import time. */
export const KITCHEN_TABLE: Hole[] = [kt1, kt2, kt3, kt4, kt5, kt6].map((h) => parseHole(h));

/** Display name of the course above. */
export const KITCHEN_TABLE_NAME = 'Kitchen Table';

/** The three original M1 test holes, kept as a short "Practice" course. */
export const PRACTICE_HOLES: Hole[] = [hole1, hole2, hole3].map((h) => parseHole(h));

/** The offline "How to play" hole (one hole, dummy-free: the client adds the dummy). */
export const TUTORIAL_HOLE: Hole = parseHole(tutorial);

/** A playable course: what the host picks in the lobby. */
export interface CourseDef {
  id: string;
  name: string;
  blurb: string;
  holes: Hole[];
}

export const COURSES: readonly CourseDef[] = [
  {
    id: 'kitchen',
    name: KITCHEN_TABLE_NAME,
    blurb: '6 holes with live hazards',
    holes: KITCHEN_TABLE,
  },
  { id: 'practice', name: 'Practice', blurb: '3 short test holes', holes: PRACTICE_HOLES },
];

export const DEFAULT_COURSE_ID = 'kitchen';

/** The course with this id (the default one for unknown ids). */
export function getCourse(id: unknown): CourseDef {
  return COURSES.find((c) => c.id === id) ?? COURSES[0]!;
}

export function isCourseId(id: unknown): id is string {
  return typeof id === 'string' && COURSES.some((c) => c.id === id);
}
