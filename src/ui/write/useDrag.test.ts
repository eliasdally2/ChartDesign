import { describe, expect, it } from 'vitest';
import { EDGE, EDGE_SPEED, edgeScroll } from './useDrag';

describe('edgeScroll', () => {
  it('away from the edges the list stays', () => {
    expect(edgeScroll(500, 100, 900)).toBe(0);
    expect(edgeScroll(100 + EDGE, 100, 900)).toBe(0);
    expect(edgeScroll(900 - EDGE, 100, 900)).toBe(0);
  });

  it('near the bottom it scrolls down, faster nearer the edge', () => {
    expect(edgeScroll(900 - EDGE + 1, 100, 900)).toBe(1);
    expect(edgeScroll(890, 100, 900)).toBeGreaterThan(edgeScroll(870, 100, 900));
    expect(edgeScroll(900, 100, 900)).toBe(EDGE_SPEED);
  });

  it('near the top it scrolls up', () => {
    expect(edgeScroll(100 + EDGE - 1, 100, 900)).toBe(-1);
    expect(edgeScroll(110, 100, 900)).toBeLessThan(edgeScroll(130, 100, 900));
    expect(edgeScroll(100, 100, 900)).toBe(-EDGE_SPEED);
  });

  it('past an edge it goes at the most', () => {
    expect(edgeScroll(1000, 100, 900)).toBe(EDGE_SPEED);
    expect(edgeScroll(20, 100, 900)).toBe(-EDGE_SPEED);
  });
});
