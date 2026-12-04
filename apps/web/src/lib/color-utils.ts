export interface HsvColor {
  h: number; // 0..360
  s: number; // 0..100
  v: number; // 0..100
}

const HEX_6_RE = /^#[0-9A-F]{6}$/;
const HEX_3_RE = /^#[0-9A-F]{3}$/;

export function isHexColor(input: string | null | undefined): boolean {
  if (!input) return false;
  return HEX_6_RE.test(input.trim().toUpperCase());
}

export function normalizeHexInput(
  input: string | null | undefined,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = (input ?? '').trim();
  if (!trimmed) return { ok: true, value: '' };
  const upper = trimmed.toUpperCase();
  const withHash = upper.startsWith('#') ? upper : `#${upper}`;
  if (HEX_6_RE.test(withHash)) return { ok: true, value: withHash };
  if (HEX_3_RE.test(withHash)) {
    const r = withHash[1]!;
    const g = withHash[2]!;
    const b = withHash[3]!;
    return { ok: true, value: `#${r}${r}${g}${g}${b}${b}` };
  }
  return { ok: false, error: '请输入有效的 6 位十六进制颜色值，如 #EAB308' };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace(/^#/, '');
  return {
    r: Number.parseInt(clean.slice(0, 2), 16) || 0,
    g: Number.parseInt(clean.slice(2, 4), 16) || 0,
    b: Number.parseInt(clean.slice(4, 6), 16) || 0,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

export function darkenHex(hex: string, ratio: number): string {
  const { r, g, b } = hexToRgb(hex);
  const f = Math.max(0, 1 - ratio);
  return rgbToHex(r * f, g * f, b * f);
}

export function lightenHex(hex: string, ratio: number): string {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex(r + (255 - r) * ratio, g + (255 - g) * ratio, b + (255 - b) * ratio);
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function isVeryLightHex(hex: string): boolean {
  return relativeLuminance(hex) > 0.88;
}

export function needsDarkCheck(hex: string): boolean {
  return relativeLuminance(hex) > 0.65;
}

export function hexToHsv(hex: string): HsvColor {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;

  return {
    h: Math.round(h),
    s: max === 0 ? 0 : Math.round((d / max) * 100),
    v: Math.round(max * 100),
  };
}

export function hsvToHex({ h, s, v }: HsvColor): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const val = Math.max(0, Math.min(100, v)) / 100;
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hue < 60) [rp, gp, bp] = [c, x, 0];
  else if (hue < 120) [rp, gp, bp] = [x, c, 0];
  else if (hue < 180) [rp, gp, bp] = [0, c, x];
  else if (hue < 240) [rp, gp, bp] = [0, x, c];
  else if (hue < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];

  return rgbToHex((rp + m) * 255, (gp + m) * 255, (bp + m) * 255);
}
