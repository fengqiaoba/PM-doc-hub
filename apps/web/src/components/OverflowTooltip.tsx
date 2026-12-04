import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const DEFAULT_DELAY_MS = 450;
const VIEWPORT_PADDING = 8;
const ANCHOR_GAP = 8;

export function isElementOverflowing(el: HTMLElement): boolean {
  if (el.scrollWidth > el.clientWidth + 1) return true;
  if (el.scrollHeight > el.clientHeight + 1) return true;
  return false;
}

interface TooltipPopupProps {
  anchorEl: HTMLElement;
  content: string;
  onDismiss: () => void;
}

function TooltipPopup({ anchorEl, content, onDismiss }: TooltipPopupProps) {
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false,
  });

  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup || !anchorEl.isConnected) {
      onDismiss();
      return;
    }

    const anchorRect = anchorEl.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer above the anchor; flip below if not enough room above.
    let top = anchorRect.top - popupRect.height - ANCHOR_GAP;
    if (top < VIEWPORT_PADDING) {
      const belowTop = anchorRect.bottom + ANCHOR_GAP;
      if (belowTop + popupRect.height <= vh - VIEWPORT_PADDING) {
        top = belowTop;
      } else {
        top = Math.max(VIEWPORT_PADDING, Math.min(belowTop, vh - popupRect.height - VIEWPORT_PADDING));
      }
    }

    let left = anchorRect.left + anchorRect.width / 2 - popupRect.width / 2;
    left = Math.max(VIEWPORT_PADDING, Math.min(left, vw - popupRect.width - VIEWPORT_PADDING));

    setPosition({ top, left, ready: true });
  }, [anchorEl, content, onDismiss]);

  useEffect(() => {
    const handleScroll = () => onDismiss();
    const handleResize = () => onDismiss();
    const handleBlur = () => onDismiss();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };

    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onDismiss]);

  return createPortal(
    <div
      ref={popupRef}
      role="tooltip"
      style={{ top: `${position.top}px`, left: `${position.left}px` }}
      className={`fixed z-[9999] pointer-events-none max-w-[340px] sm:max-w-[400px] rounded-[8px] bg-[#1c1917] px-2.5 py-1.5 text-[12px] leading-[1.45] font-normal text-[#faf9f6] shadow-[0_12px_28px_-8px_rgba(28,25,23,0.38),0_2px_6px_rgba(28,25,23,0.2)] border border-white/10 break-words whitespace-pre-wrap transition-opacity duration-150 ${
        position.ready ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {content}
    </div>,
    document.body,
  );
}

export interface UseOverflowTooltipOptions {
  /** Explicit text shown in the tooltip; defaults to measureRef.current.textContent */
  text?: string | null;
  /** Delay before showing tooltip in ms (default: 450) */
  delay?: number;
  /** Disable tooltip display (e.g. when a context menu is open) */
  disabled?: boolean;
  /** Show even when text is not overflowing (default: false) */
  alwaysShow?: boolean;
}

export function useOverflowTooltip<M extends HTMLElement = HTMLElement>({
  text,
  delay = DEFAULT_DELAY_MS,
  disabled = false,
  alwaysShow = false,
}: UseOverflowTooltipOptions = {}) {
  const measureRef = useRef<M | null>(null);
  const timerRef = useRef<number | null>(null);
  const [openState, setOpenState] = useState<{ anchor: HTMLElement; content: string } | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimer();
    setOpenState(null);
  }, [clearTimer]);

  useEffect(() => {
    if (disabled) {
      dismiss();
    }
  }, [disabled, dismiss]);

  useEffect(() => clearTimer, [clearTimer]);

  const handleMouseEnter = useCallback(() => {
    if (disabled) return;
    clearTimer();

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const el = measureRef.current;
      if (!el || !el.isConnected) return;

      const resolved = (text ?? el.textContent ?? '').trim();
      if (!resolved) return;

      if (!alwaysShow && !isElementOverflowing(el)) return;

      setOpenState({ anchor: el, content: resolved });
    }, delay);
  }, [alwaysShow, clearTimer, delay, disabled, text]);

  const triggerHandlers = {
    onMouseEnter: handleMouseEnter,
    onMouseLeave: dismiss,
    onMouseDown: dismiss,
  };

  const portal =
    openState && !disabled ? (
      <TooltipPopup anchorEl={openState.anchor} content={openState.content} onDismiss={dismiss} />
    ) : null;

  return {
    measureRef,
    triggerHandlers,
    dismiss,
    portal,
  };
}

type AllowedTag = 'span' | 'div' | 'h1' | 'h3' | 'p' | 'td' | 'a' | 'button';

export type OverflowTooltipProps<T extends AllowedTag = 'span'> = {
  as?: T;
  /** Explicit tooltip text; defaults to the rendered element's textContent */
  text?: string | null;
  delay?: number;
  disabled?: boolean;
  alwaysShow?: boolean;
  children?: React.ReactNode;
} & Omit<React.ComponentPropsWithoutRef<T>, 'as' | 'title' | 'children'>;

export function OverflowTooltip<T extends AllowedTag = 'span'>({
  as,
  text,
  delay,
  disabled,
  alwaysShow,
  children,
  onMouseEnter,
  onMouseLeave,
  onMouseDown,
  ...rest
}: OverflowTooltipProps<T>) {
  const { measureRef, triggerHandlers, portal } = useOverflowTooltip<HTMLElement>({
    text,
    delay,
    disabled,
    alwaysShow,
  });

  const Tag = (as ?? 'span') as React.ElementType;

  return (
    <>
      <Tag
        ref={measureRef}
        {...rest}
        onMouseEnter={(e: React.MouseEvent) => {
          triggerHandlers.onMouseEnter();
          (onMouseEnter as ((ev: React.MouseEvent) => void) | undefined)?.(e);
        }}
        onMouseLeave={(e: React.MouseEvent) => {
          triggerHandlers.onMouseLeave();
          (onMouseLeave as ((ev: React.MouseEvent) => void) | undefined)?.(e);
        }}
        onMouseDown={(e: React.MouseEvent) => {
          triggerHandlers.onMouseDown();
          (onMouseDown as ((ev: React.MouseEvent) => void) | undefined)?.(e);
        }}
      >
        {children}
      </Tag>
      {portal}
    </>
  );
}

export interface OverflowTooltipRegionProps {
  text?: string | null;
  delay?: number;
  disabled?: boolean;
  alwaysShow?: boolean;
  children: (args: {
    measureRef: React.RefObject<HTMLElement | null>;
    triggerHandlers: {
      onMouseEnter: () => void;
      onMouseLeave: () => void;
      onMouseDown: () => void;
    };
  }) => React.ReactNode;
}

export function OverflowTooltipRegion({
  text,
  delay,
  disabled,
  alwaysShow,
  children,
}: OverflowTooltipRegionProps) {
  const { measureRef, triggerHandlers, portal } = useOverflowTooltip<HTMLElement>({
    text,
    delay,
    disabled,
    alwaysShow,
  });

  return (
    <>
      {children({ measureRef, triggerHandlers })}
      {portal}
    </>
  );
}
