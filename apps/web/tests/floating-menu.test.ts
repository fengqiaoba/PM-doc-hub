import { describe, expect, it } from 'vitest';
import { computeFloatingMenuPosition } from '../src/lib/floating-menu';

describe('computeFloatingMenuPosition', () => {
  it('opens downward when there is sufficient space below the trigger', () => {
    const pos = computeFloatingMenuPosition({
      trigger: { top: 120, bottom: 148, left: 190, right: 218 },
      menuWidth: 192,
      menuHeight: 220,
      viewportWidth: 1280,
      viewportHeight: 900,
      boundaryBottom: 800,
    });

    expect(pos.placement).toBe('bottom');
    expect(pos.top).toBe(154);
    expect(pos.left).toBe(26);
  });

  it('flips upward when space below is obstructed by container bottom or storage widget', () => {
    const pos = computeFloatingMenuPosition({
      trigger: { top: 740, bottom: 768, left: 190, right: 218 },
      menuWidth: 192,
      menuHeight: 220,
      viewportWidth: 1280,
      viewportHeight: 900,
      boundaryBottom: 790,
    });

    expect(pos.placement).toBe('top');
    expect(pos.top).toBe(514);
    expect(pos.left).toBe(26);
  });

  it('clamps menu coordinates within the viewport bounds on small screens', () => {
    const pos = computeFloatingMenuPosition({
      trigger: { top: 150, bottom: 178, left: 10, right: 36 },
      menuWidth: 192,
      menuHeight: 220,
      viewportWidth: 375,
      viewportHeight: 300,
    });

    expect(pos.placement).toBe('top');
    expect(pos.top).toBe(8);
    expect(pos.left).toBe(8);
  });
});
