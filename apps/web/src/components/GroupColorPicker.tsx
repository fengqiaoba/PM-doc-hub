import React, { useMemo, useRef, useState } from 'react';
import { Check, Folder, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { FOLDER_COLOR_PALETTE } from '@pm-doc-hub/shared';
import {
  hexToHsv,
  hsvToHex,
  isHexColor,
  isVeryLightHex,
  needsDarkCheck,
  normalizeHexInput,
  type HsvColor,
} from '../lib/color-utils';

const FALLBACK_PICKER_HEX = '#EAB308';

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

interface GroupColorPickerProps {
  value: string;
  onChange: (nextHex: string) => void;
  disabled?: boolean;
  defaultCustomOpen?: boolean;
}

export function GroupColorPicker({
  value,
  onChange,
  disabled = false,
  defaultCustomOpen = false,
}: GroupColorPickerProps) {
  const [hexInput, setHexInput] = useState(value);
  const [hexError, setHexError] = useState('');
  const [customOpen, setCustomOpen] = useState(defaultCustomOpen);
  const [hsvOverride, setHsvOverride] = useState<{ hex: string; hsv: HsvColor } | null>(null);

  const svBoardRef = useRef<HTMLDivElement>(null);
  const hueBarRef = useRef<HTMLDivElement>(null);

  const normalizedValue = value && isHexColor(value) ? value.trim().toUpperCase() : '';
  const activeHex = normalizedValue || FALLBACK_PICKER_HEX;

  const currentHsv = useMemo<HsvColor>(() => {
    if (hsvOverride && hsvOverride.hex === activeHex) return hsvOverride.hsv;
    return hexToHsv(activeHex);
  }, [activeHex, hsvOverride]);

  const pureHueHex = useMemo(
    () => hsvToHex({ h: currentHsv.h, s: 100, v: 100 }),
    [currentHsv.h],
  );

  const selectColor = (hex: string) => {
    setHexInput(hex);
    setHexError('');
    onChange(hex);
  };

  const commitHsv = (nextHsv: HsvColor) => {
    const nextHex = hsvToHex(nextHsv);
    setHsvOverride({ hex: nextHex, hsv: nextHsv });
    selectColor(nextHex);
  };

  const updateSv = (clientX: number, clientY: number) => {
    const rect = svBoardRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const s = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
    const v = clamp((1 - (clientY - rect.top) / rect.height) * 100, 0, 100);
    commitHsv({ h: currentHsv.h, s, v });
  };

  const updateHue = (clientX: number) => {
    const rect = hueBarRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const h = clamp(((clientX - rect.left) / rect.width) * 360, 0, 359);
    commitHsv({ h, s: currentHsv.s, v: currentHsv.v });
  };

  const handlePointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    handler: (x: number, y: number) => void,
  ) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    handler(e.clientX, e.clientY);
  };

  return (
    <div
      data-no-cooldown
      className={`space-y-3.5 ${disabled ? 'opacity-60 pointer-events-none' : ''}`}
    >
      {/* Section 1: 20 High-Contrast Presets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] font-semibold text-[#1c1917]">预设调色盘</span>
          <span className="text-[11.5px] text-[#9a948a]">20 种高对比度颜色</span>
        </div>
        <div
          className="grid grid-cols-10 gap-2"
          role="radiogroup"
          aria-label="预设图标颜色"
        >
          {FOLDER_COLOR_PALETTE.map((preset, index) => {
            const selected = normalizedValue === preset.hex;
            const darkTick = needsDarkCheck(preset.hex);
            const seq = index + 1;
            return (
              <button
                key={preset.hex}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${seq}号 ${preset.label}`}
                title={`${seq}. ${preset.label} (${preset.hex})`}
                onClick={() => {
                  setHsvOverride(null);
                  selectColor(preset.hex);
                }}
                style={{ backgroundColor: preset.hex }}
                className={`relative w-7 h-7 rounded-[8px] flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ${
                  selected ? 'ring-2 ring-offset-2 ring-[#1c1917]' : 'border border-black/10'
                }`}
              >
                <span
                  className={`text-[11px] font-semibold tabular-nums leading-none select-none ${
                    darkTick ? 'text-[#1c1917]' : 'text-white'
                  }`}
                >
                  {seq}
                </span>
                {selected && (
                  <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-[#1c1917] text-white flex items-center justify-center shadow-xs pointer-events-none">
                    <Check className="w-2.5 h-2.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: Custom 6-Digit HEX + Expandable HSV Palette */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] font-semibold text-[#1c1917]">自定义颜色</span>
          <span className="text-[11.5px] text-[#9a948a]">6 位十六进制，留空为默认</span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`w-[34px] h-[34px] rounded-[9px] shrink-0 flex items-center justify-center border ${
              normalizedValue
                ? isVeryLightHex(normalizedValue)
                  ? 'border-[#d4d0c5]'
                  : 'border-black/10'
                : 'border-[#e5e2da] bg-[#fcfbf9] text-[#9a948a]'
            }`}
            style={normalizedValue ? { backgroundColor: normalizedValue } : undefined}
          >
            {!normalizedValue && <Folder className="w-3.5 h-3.5" />}
          </span>

          <input
            type="text"
            value={hexInput}
            maxLength={12}
            spellCheck={false}
            autoComplete="off"
            placeholder="输入如 #EAB308（留空为默认）"
            onChange={(e) => {
              const raw = e.target.value;
              setHexInput(raw);
              const res = normalizeHexInput(raw);
              if (res.ok) {
                setHexError('');
                setHsvOverride(null);
                onChange(res.value);
              }
            }}
            onBlur={() => {
              const res = normalizeHexInput(hexInput);
              if (res.ok) {
                setHexInput(res.value);
                setHexError('');
                onChange(res.value);
              } else {
                setHexError(res.error);
              }
            }}
            className={`input-paper flex-1 font-mono uppercase ${
              hexError ? '!border-[#c4320a]' : ''
            }`}
          />

          <button
            type="button"
            onClick={() => setCustomOpen((v) => !v)}
            className={`btn-paper !px-2.5 ${
              customOpen ? '!border-[#0f766e]/40 !bg-[rgba(15,118,110,0.09)] !text-[#0f766e]' : ''
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{customOpen ? '收起调色板' : '自定义调色板'}</span>
          </button>
        </div>

        {hexError && <div className="text-[12px] text-[#c4320a]">{hexError}</div>}

        {customOpen && (
          <div className="p-3 rounded-[12px] border border-[#e5e2da] bg-[#fcfbf9] space-y-3">
            {/* 2D Saturation / Brightness Board */}
            <div
              ref={svBoardRef}
              onPointerDown={(e) => handlePointerDrag(e, updateSv)}
              onPointerMove={(e) => {
                if (e.buttons === 1) updateSv(e.clientX, e.clientY);
              }}
              style={{ backgroundColor: pureHueHex }}
              className="relative h-[144px] w-full rounded-[9px] overflow-hidden cursor-crosshair select-none touch-none border border-black/10"
            >
              <div
                className="absolute inset-0"
                style={{
                  background: 'linear-gradient(90deg, #ffffff 0%, rgba(255,255,255,0) 100%)',
                }}
              />
              <div
                className="absolute inset-0"
                style={{
                  background: 'linear-gradient(0deg, #000000 0%, rgba(0,0,0,0) 100%)',
                }}
              />
              <span
                style={{
                  left: `${currentHsv.s}%`,
                  top: `${100 - currentHsv.v}%`,
                  backgroundColor: activeHex,
                }}
                className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(28,25,23,0.45)] pointer-events-none"
              />
            </div>

            {/* Rainbow Hue Slider */}
            <div
              ref={hueBarRef}
              onPointerDown={(e) => handlePointerDrag(e, (x) => updateHue(x))}
              onPointerMove={(e) => {
                if (e.buttons === 1) updateHue(e.clientX);
              }}
              style={{
                background:
                  'linear-gradient(90deg, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
              }}
              className="relative h-3.5 w-full rounded-full cursor-pointer select-none touch-none border border-black/10"
            >
              <span
                style={{ left: `${(currentHsv.h / 360) * 100}%` }}
                className="absolute top-1/2 w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-2 border-[#1c1917] shadow-sm pointer-events-none"
              />
            </div>
          </div>
        )}

        {normalizedValue && (
          <button
            type="button"
            onClick={() => {
              setHsvOverride(null);
              selectColor('');
            }}
            className="inline-flex items-center gap-1 text-[12px] text-[#57534e] hover:text-[#0f766e] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>恢复默认文件夹图标</span>
          </button>
        )}
      </div>
    </div>
  );
}
