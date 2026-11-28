import { describe, expect, it } from 'vitest';
import { MODEL_COUNT } from './windupModels.js';
import { WindupModel } from './windupModel.js';

describe('Windup models', () => {
  it('ships four models, each under 5k triangles', () => {
    expect(MODEL_COUNT).toBe(4);
    for (let i = 0; i < MODEL_COUNT; i++) {
      const m = new WindupModel(0xff8800, i);
      expect(m.triangleCount, `model ${i}`).toBeGreaterThan(200);
      expect(m.triangleCount, `model ${i}`).toBeLessThan(5000);
    }
  });
});
