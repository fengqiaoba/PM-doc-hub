import { describe, expect, it } from 'vitest';
import { isElementOverflowing } from '../src/components/OverflowTooltip';

function mockElement(dims: {
  scrollWidth: number;
  clientWidth: number;
  scrollHeight?: number;
  clientHeight?: number;
}): HTMLElement {
  return {
    scrollWidth: dims.scrollWidth,
    clientWidth: dims.clientWidth,
    scrollHeight: dims.scrollHeight ?? 20,
    clientHeight: dims.clientHeight ?? 20,
  } as HTMLElement;
}

describe('isElementOverflowing', () => {
  it('returns false when text fits within container width and height', () => {
    expect(isElementOverflowing(mockElement({ scrollWidth: 100, clientWidth: 100 }))).toBe(false);
    expect(isElementOverflowing(mockElement({ scrollWidth: 80, clientWidth: 120 }))).toBe(false);
  });

  it('ignores 1px subpixel rounding jitter', () => {
    expect(
      isElementOverflowing(
        mockElement({ scrollWidth: 101, clientWidth: 100, scrollHeight: 21, clientHeight: 20 }),
      ),
    ).toBe(false);
  });

  it('returns true when single-line text overflows horizontally', () => {
    expect(isElementOverflowing(mockElement({ scrollWidth: 128, clientWidth: 100 }))).toBe(true);
  });

  it('returns true when multi-line clamped text overflows vertically', () => {
    expect(
      isElementOverflowing(
        mockElement({ scrollWidth: 200, clientWidth: 200, scrollHeight: 58, clientHeight: 38 }),
      ),
    ).toBe(true);
  });
});
