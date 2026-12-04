import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { OverflowTooltip } from './OverflowTooltip';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-[440px]',
  md: 'max-w-[580px]',
  lg: 'max-w-[740px]',
  xl: 'max-w-[1040px]',
  full: 'max-w-[92vw]',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  children,
  footer,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c1917]/38 backdrop-blur-[5px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${SIZE_CLASSES[size]} bg-white rounded-[18px] border border-[#e5e2da] shadow-[0_28px_64px_-18px_rgba(28,25,23,0.28)] flex flex-col max-h-[90dvh] overflow-hidden`}
      >
        <div className="min-h-[54px] flex items-center justify-between gap-4 px-5 py-3 border-b border-[#ece9e1] shrink-0">
          <div className="min-w-0">
            <OverflowTooltip as="h3" className="text-[15px] font-semibold text-[#1c1917] truncate">
              {title}
            </OverflowTooltip>
            {subtitle && (
              <OverflowTooltip as="p" className="text-[12px] text-[#9a948a] mt-0.5 truncate">
                {subtitle}
              </OverflowTooltip>
            )}
          </div>
          <button
            type="button"
            data-no-cooldown
            onClick={onClose}
            className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] transition-colors cursor-pointer shrink-0"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-[18px]">{children}</div>
        {footer && (
          <div className="min-h-[58px] px-5 py-3 border-t border-[#ece9e1] bg-[#faf9f6] flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
