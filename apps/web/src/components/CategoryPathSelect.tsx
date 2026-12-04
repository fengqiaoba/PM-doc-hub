import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderTree,
  Search,
  Tag,
  X,
} from 'lucide-react';
import type { CategoryItem } from '@pm-doc-hub/shared';
import { OverflowTooltip, OverflowTooltipRegion } from './OverflowTooltip';

interface CategoryPathSelectProps {
  categories: CategoryItem[];
  value: string;
  onChange: (categoryId: string) => void;
  placeholder?: string;
}

export interface FlattenedCategoryOption {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
  parentPath: string;
  depth: number;
  hasChildren: boolean;
  childCount: number;
  ancestorIds: string[];
  descendantIds: string[];
}

export interface CategoryTreeOption extends FlattenedCategoryOption {
  children: CategoryTreeOption[];
}

export interface BuiltCategoryTree {
  roots: CategoryTreeOption[];
  byId: Map<string, CategoryTreeOption>;
  flatOptions: FlattenedCategoryOption[];
}

export function buildCategoryTree(categories: CategoryItem[]): BuiltCategoryTree {
  const byParent = new Map<string | null, CategoryItem[]>();
  const existingIds = new Set(categories.map((c) => c.id));

  for (const cat of categories) {
    const key = cat.parentId && existingIds.has(cat.parentId) ? cat.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(cat);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'));
  }

  const byId = new Map<string, CategoryTreeOption>();
  const flatOptions: FlattenedCategoryOption[] = [];
  const visited = new Set<string>();

  const buildBranch = (
    parentId: string | null,
    ancestorNames: string[],
    ancestorIds: string[],
    depth: number,
  ): CategoryTreeOption[] => {
    const rawChildren = byParent.get(parentId) ?? [];
    const nodes: CategoryTreeOption[] = [];

    for (const child of rawChildren) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);

      const pathParts = [...ancestorNames, child.name];
      const node: CategoryTreeOption = {
        id: child.id,
        name: child.name,
        parentId: parentId,
        path: pathParts.join(' / '),
        parentPath: ancestorNames.join(' / '),
        depth,
        hasChildren: false,
        childCount: 0,
        ancestorIds: [...ancestorIds],
        descendantIds: [],
        children: [],
      };

      byId.set(node.id, node);
      flatOptions.push(node);

      node.children = buildBranch(child.id, pathParts, [...ancestorIds, child.id], depth + 1);
      node.childCount = node.children.length;
      node.hasChildren = node.children.length > 0;
      node.descendantIds = node.children.flatMap((c) => [c.id, ...c.descendantIds]);

      nodes.push(node);
    }

    return nodes;
  };

  const roots = buildBranch(null, [], [], 0);

  // Guard against cycles that weren't reachable from null roots
  for (const cat of categories) {
    if (!visited.has(cat.id)) {
      const node: CategoryTreeOption = {
        id: cat.id,
        name: cat.name,
        parentId: null,
        path: cat.name,
        parentPath: '',
        depth: 0,
        hasChildren: false,
        childCount: 0,
        ancestorIds: [],
        descendantIds: [],
        children: [],
      };
      visited.add(cat.id);
      byId.set(node.id, node);
      flatOptions.push(node);
      roots.push(node);
    }
  }

  return { roots, byId, flatOptions };
}

export function flattenCategoryOptions(categories: CategoryItem[]): FlattenedCategoryOption[] {
  return buildCategoryTree(categories).flatOptions;
}

export function getInitialExpandedIds(
  tree: BuiltCategoryTree,
  selectedId: string,
): Set<string> {
  const expanded = new Set<string>();
  const selected = selectedId ? tree.byId.get(selectedId) : undefined;

  if (selected) {
    for (const ancId of selected.ancestorIds) {
      expanded.add(ancId);
    }
    if (selected.hasChildren) {
      expanded.add(selected.id);
    }
    return expanded;
  }

  // Default: fully expand the first top-level category (and its expandable descendants)
  const firstRoot = tree.roots[0];
  if (firstRoot) {
    const expandAll = (node: CategoryTreeOption) => {
      if (!node.hasChildren) return;
      expanded.add(node.id);
      for (const child of node.children) {
        expandAll(child);
      }
    };
    expandAll(firstRoot);
  }
  return expanded;
}

export function toggleAccordionExpand(
  current: Set<string>,
  targetId: string,
  tree: BuiltCategoryTree,
): Set<string> {
  const target = tree.byId.get(targetId);
  if (!target || !target.hasChildren) return current;

  const next = new Set(current);
  if (next.has(targetId)) {
    next.delete(targetId);
    for (const descId of target.descendantIds) {
      next.delete(descId);
    }
    return next;
  }

  // Collapse sibling nodes at the same level (and their descendants) for accordion behavior
  const siblings = target.parentId
    ? tree.byId.get(target.parentId)?.children ?? []
    : tree.roots;
  for (const sibling of siblings) {
    if (sibling.id === targetId) continue;
    next.delete(sibling.id);
    for (const descId of sibling.descendantIds) {
      next.delete(descId);
    }
  }

  next.add(targetId);
  return next;
}

export function filterCategoryOptions(
  flatOptions: FlattenedCategoryOption[],
  rawQuery: string,
): FlattenedCategoryOption[] {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return flatOptions;

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored: Array<{ opt: FlattenedCategoryOption; rank: number; index: number }> = [];

  flatOptions.forEach((opt, index) => {
    const nameLower = opt.name.toLowerCase();
    const pathLower = opt.path.toLowerCase();
    const matched = tokens.every((tok) => nameLower.includes(tok) || pathLower.includes(tok));
    if (!matched) return;

    // Prioritize exact name > right-fuzzy (prefix) match > name substring > full path match
    let rank = 3;
    if (nameLower === trimmed) rank = 0;
    else if (nameLower.startsWith(trimmed)) rank = 1;
    else if (nameLower.includes(trimmed)) rank = 2;

    scored.push({ opt, rank, index });
  });

  scored.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return scored.map((s) => s.opt);
}

function renderHighlightedText(text: string, rawQuery: string): React.ReactNode {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (tokens.length === 0) return text;

  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="bg-[rgba(15,118,110,0.16)] text-[#0f766e] font-semibold rounded-[3px] px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export function CategoryPathSelect({
  categories,
  value,
  onChange,
  placeholder = '不归类',
}: CategoryPathSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const [listMaxHeight, setListMaxHeight] = useState(260);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedItemRef = useRef<HTMLDivElement>(null);

  const tree = useMemo(() => buildCategoryTree(categories), [categories]);

  const selected = useMemo(
    () => (value ? tree.byId.get(value) ?? null : null),
    [tree, value],
  );

  const searchResults = useMemo(
    () => (query.trim() ? filterCategoryOptions(tree.flatOptions, query) : []),
    [tree.flatOptions, query],
  );

  const isSearching = query.trim().length > 0;

  useEffect(() => {
    if (!open) return;

    setQuery('');
    setExpandedIds(getInitialExpandedIds(tree, value));

    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;
      const available = openUpward ? spaceAbove : spaceBelow;
      const headerAllowance = 54;
      setListMaxHeight(Math.max(150, Math.min(280, available - headerAllowance)));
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

    const rafId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
      if (value && selectedItemRef.current && listRef.current) {
        const listEl = listRef.current;
        const itemEl = selectedItemRef.current;
        const offsetTop = itemEl.offsetTop;
        const targetTop = Math.max(0, offsetTop - listEl.clientHeight / 2 + itemEl.clientHeight / 2);
        listEl.scrollTop = targetTop;
      } else if (listRef.current) {
        listRef.current.scrollTop = 0;
      }
    });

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

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, tree, value]);

  const handleSelect = (categoryId: string) => {
    onChange(categoryId);
    setOpen(false);
  };

  const renderTreeNodes = (nodes: CategoryTreeOption[]): React.ReactNode =>
    nodes.map((node) => {
      const isSelected = node.id === value;
      const isExpanded = node.hasChildren && expandedIds.has(node.id);

      return (
        <React.Fragment key={node.id}>
          <div
            ref={isSelected ? selectedItemRef : undefined}
            style={{ paddingLeft: `${6 + node.depth * 14}px` }}
            className={`group pr-2 py-1 rounded-[8px] flex items-center gap-1 text-[13px] transition-colors ${
              isSelected
                ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
                : 'text-[#292524] hover:bg-[#efede8]'
            }`}
          >
            {node.hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedIds((prev) => toggleAccordionExpand(prev, node.id, tree));
                }}
                title={isExpanded ? '收起子分类' : '展开子分类'}
                aria-label={isExpanded ? `收起${node.name}` : `展开${node.name}`}
                aria-expanded={isExpanded}
                className="w-6 h-6 rounded-[6px] inline-flex items-center justify-center shrink-0 text-[#78716c] hover:text-[#1c1917] hover:bg-[#e5e2da]/70 transition-colors cursor-pointer"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-6 h-6 shrink-0" aria-hidden="true" />
            )}

            <OverflowTooltipRegion text={node.path}>
              {({ measureRef, triggerHandlers }) => (
                <button
                  type="button"
                  onClick={() => handleSelect(node.id)}
                  {...triggerHandlers}
                  className="flex-1 min-w-0 py-1 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Folder className="w-[14px] h-[14px] text-[#0f766e]/75 shrink-0" />
                    <span ref={measureRef} className="truncate">
                      {node.name}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {node.hasChildren && !isExpanded && (
                      <span className="text-[11px] font-normal tabular-nums text-[#9a948a]">
                        {node.childCount}
                      </span>
                    )}
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#0f766e] shrink-0" />}
                  </span>
                </button>
              )}
            </OverflowTooltipRegion>
          </div>
          {isExpanded && renderTreeNodes(node.children)}
        </React.Fragment>
      );
    });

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
              <FolderTree className="w-[15px] h-[15px] text-[#0f766e] shrink-0" />
              <OverflowTooltip
                as="span"
                text={selected.path}
                disabled={open}
                className="text-[#1c1917] truncate"
              >
                {selected.path}
              </OverflowTooltip>
            </>
          ) : (
            <>
              <Tag className="w-[15px] h-[15px] text-[#9a948a] shrink-0" />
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
            className="flex flex-col overflow-hidden rounded-[12px] border border-[#e5e2da] bg-white shadow-[0_18px_40px_-14px_rgba(28,25,23,0.18),0_2px_8px_rgba(28,25,23,0.06)]"
          >
            {/* Fixed Search Header above "不归类" */}
            <div className="p-2 border-b border-[#ece9e1] bg-[#fcfbf9] shrink-0">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[#9a948a] absolute left-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isSearching && searchResults.length > 0) {
                      e.preventDefault();
                      handleSelect(searchResults[0]!.id);
                    }
                  }}
                  placeholder="搜索业务分类（支持模糊匹配）"
                  className="w-full h-[32px] pl-8 pr-7 rounded-[8px] border border-[#e5e2da] bg-white text-[12.5px] text-[#1c1917] placeholder:text-[#9a948a] outline-none focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/15"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus({ preventScroll: true });
                    }}
                    title="清空搜索"
                    aria-label="清空搜索"
                    className="w-5 h-5 rounded-[5px] absolute right-1.5 inline-flex items-center justify-center text-[#9a948a] hover:text-[#1c1917] hover:bg-[#efede8] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Options Area */}
            <div
              ref={listRef}
              style={{ maxHeight: `${listMaxHeight}px` }}
              className="overflow-y-auto p-1.5 space-y-0.5"
            >
              {!isSearching ? (
                <>
                  <div
                    ref={value === '' ? selectedItemRef : undefined}
                    className={`rounded-[8px] transition-colors ${
                      value === ''
                        ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
                        : 'text-[#57534e] hover:bg-[#efede8]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelect('')}
                      className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-[13px] cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Tag className="w-[14px] h-[14px] text-[#9a948a] shrink-0" />
                        <span>{placeholder}</span>
                      </span>
                      {value === '' && <Check className="w-3.5 h-3.5 text-[#0f766e] shrink-0" />}
                    </button>
                  </div>

                  {tree.roots.length > 0 && (
                    <div className="my-1 border-t border-[#ece9e1]" role="separator" />
                  )}

                  {renderTreeNodes(tree.roots)}
                </>
              ) : searchResults.length === 0 ? (
                <div className="py-6 px-3 text-center space-y-1.5">
                  <p className="text-[12.5px] text-[#78716c]">未找到匹配的业务分类</p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus({ preventScroll: true });
                    }}
                    className="text-[12px] font-medium text-[#0f766e] hover:underline cursor-pointer"
                  >
                    清空搜索词
                  </button>
                </div>
              ) : (
                searchResults.map((opt) => {
                  const isSelected = opt.id === value;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelect(opt.id)}
                      className={`w-full px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e]'
                          : 'text-[#292524] hover:bg-[#efede8]'
                      }`}
                    >
                      <span className="flex items-start gap-2 min-w-0">
                        <Folder className="w-[14px] h-[14px] text-[#0f766e]/75 shrink-0 mt-0.5" />
                        <span className="min-w-0 flex flex-col">
                          <span
                            className={`text-[13px] leading-snug truncate ${
                              isSelected ? 'font-semibold text-[#0f766e]' : 'font-medium text-[#1c1917]'
                            }`}
                          >
                            {renderHighlightedText(opt.name, query)}
                          </span>
                          {opt.parentPath && (
                            <span className="text-[11.5px] leading-tight text-[#78716c] truncate mt-0.5">
                              {renderHighlightedText(opt.parentPath, query)}
                            </span>
                          )}
                        </span>
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#0f766e] shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
