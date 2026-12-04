import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Inbox } from 'lucide-react';
import type { PrototypeGroupItem } from '@pm-doc-hub/shared';
import { GroupFolderIcon } from './GroupFolderIcon';
import { OverflowTooltip, OverflowTooltipRegion } from './OverflowTooltip';

interface GroupPathSelectProps {
  groups: PrototypeGroupItem[];
  value: string;
  onChange: (groupId: string) => void;
  placeholder?: string;
}

interface FlattenedGroupOption {
  id: string;
  name: string;
  color: string;
  path: string;
  depth: number;
}

export function GroupPathSelect({
  groups,
  value,
  onChange,
  placeholder = '未分组',
}: GroupPathSelectProps) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUpward = spaceBelow < 220 && rect.top > spaceBelow;
      setMenuStyle({
        position: 'fixed',
        left: rect.left,
        width: rect.width,
        ...(openUpward
          ? { bottom: window.innerHeight - rect.top + 4 }
          : { top: rect.bottom + 4 }),
        zIndex: 80,
      });
    };

    updatePosition();
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', onDocClick);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onDocClick);
    };
  }, [open]);

  const options = useMemo<FlattenedGroupOption[]>(() => {
    const byParent = new Map<string | null, PrototypeGroupItem[]>();
    for (const g of groups) {
      const key = g.parentId || null;
      const list = byParent.get(key) ?? [];
      list.push(g);
      byParent.set(key, list);
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'));
    }

    const result: FlattenedGroupOption[] = [];
    const visited = new Set<string>();

    const walk = (parentId: string | null, ancestors: string[], depth: number) => {
      const children = byParent.get(parentId) ?? [];
      for (const child of children) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        const pathParts = [...ancestors, child.name];
        result.push({
          id: child.id,
          name: child.name,
          color: child.color,
          path: pathParts.join(' / '),
          depth,
        });
        walk(child.id, pathParts, depth + 1);
      }
    };

    walk(null, [], 0);
    for (const g of groups) {
      if (!visited.has(g.id)) {
        result.push({
          id: g.id,
          name: g.name,
          color: g.color,
          path: g.name,
          depth: 0,
        });
      }
    }
    return result;
  }, [groups]);

  const selected = useMemo(
    () => options.find((opt) => opt.id === value) ?? null,
    [options, value],
  );

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-no-cooldown
        onClick={() => setOpen((v) => !v)}
        className={`w-full min-h-[38px] px-3 py-1.5 rounded-[10px] border bg-white text-[13px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
          open
            ? 'border-[#0f766e] ring-2 ring-[#0f766e]/15'
            : 'border-[#e5e2da] hover:border-[#d4d0c5]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selected ? (
            <>
              <GroupFolderIcon
                color={selected.color || '#0f766e'}
                className="w-[16px] h-[16px] shrink-0"
              />
              <OverflowTooltip as="span" text={selected.path} disabled={open} className="text-[#1c1917] truncate">
                {selected.path}
              </OverflowTooltip>
            </>
          ) : (
            <>
              <Inbox className="w-[15px] h-[15px] text-[#9a948a] shrink-0" />
              <span className="text-[#78716c] truncate">{placeholder}</span>
            </>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#78716c] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            data-no-cooldown
            className="max-h-[240px] overflow-y-auto p-1.5 rounded-[12px] border border-[#e5e2da] bg-white shadow-[0_18px_40px_-14px_rgba(28,25,23,0.18),0_2px_8px_rgba(28,25,23,0.06)] space-y-0.5"
          >
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className={`w-full px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-[13px] transition-colors cursor-pointer ${
                value === ''
                  ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
                  : 'text-[#57534e] hover:bg-[#efede8]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Inbox className="w-[15px] h-[15px] text-[#9a948a] shrink-0" />
                <span>{placeholder}</span>
              </span>
              {value === '' && <Check className="w-3.5 h-3.5 text-[#0f766e] shrink-0" />}
            </button>

            {options.map((opt) => {
              const isSelected = opt.id === value;
              return (
                <OverflowTooltipRegion key={opt.id} text={opt.path}>
                  {({ measureRef, triggerHandlers }) => (
                    <button
                      type="button"
                      onClick={() => {
                        onChange(opt.id);
                        setOpen(false);
                      }}
                      {...triggerHandlers}
                      style={{ paddingLeft: `${10 + opt.depth * 14}px` }}
                      className={`w-full pr-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-[13px] transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
                          : 'text-[#292524] hover:bg-[#efede8]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <GroupFolderIcon
                          color={opt.color || '#0f766e'}
                          className="w-[16px] h-[16px] shrink-0"
                        />
                        <span ref={measureRef} className="truncate">
                          {opt.name}
                        </span>
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#0f766e] shrink-0" />}
                    </button>
                  )}
                </OverflowTooltipRegion>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
