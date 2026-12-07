export interface FloatingMenuRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ComputeFloatingMenuPositionInput {
  trigger: FloatingMenuRect;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  boundaryBottom?: number;
  gap?: number;
  padding?: number;
}

export interface FloatingMenuPosition {
  placement: 'bottom' | 'top';
  top: number;
  left: number;
}

export function computeFloatingMenuPosition({
  trigger,
  menuWidth,
  menuHeight,
  viewportWidth,
  viewportHeight,
  boundaryBottom,
  gap = 6,
  padding = 8,
}: ComputeFloatingMenuPositionInput): FloatingMenuPosition {
  const effectiveBottom =
    boundaryBottom !== undefined ? Math.min(viewportHeight, boundaryBottom) : viewportHeight;
  const spaceBelow = effectiveBottom - trigger.bottom - gap - padding;
  const spaceAbove = trigger.top - gap - padding;

  const openUpward = spaceBelow < menuHeight && spaceAbove > spaceBelow;
  const rawTop = openUpward ? trigger.top - gap - menuHeight : trigger.bottom + gap;

  const maxTop = Math.max(padding, viewportHeight - menuHeight - padding);
  const top = Math.max(padding, Math.min(rawTop, maxTop));

  const rawLeft = trigger.right - menuWidth;
  const maxLeft = Math.max(padding, viewportWidth - menuWidth - padding);
  const left = Math.max(padding, Math.min(rawLeft, maxLeft));

  return {
    placement: openUpward ? 'top' : 'bottom',
    top,
    left,
  };
}
