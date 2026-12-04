import crypto from 'node:crypto';
import { sha256Hex } from './crypto.js';
import { signCaptchaToken, verifyCaptchaToken } from './jwt.js';

const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COLORS = ['#1d4ed8', '#0f766e', '#6d28d9', '#be123c', '#b45309', '#1e293b'];

function randInt(min: number, max: number): number {
  return crypto.randomInt(min, max + 1);
}

export async function createSvgCaptcha(jwtSecret: string): Promise<{
  svg: string;
  token: string;
  codeForTest?: string;
}> {
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)]!;
  }

  const width = 128;
  const height = 42;
  const noiseLines: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const x1 = randInt(0, width);
    const y1 = randInt(0, height);
    const x2 = randInt(0, width);
    const y2 = randInt(0, height);
    const color = COLORS[randInt(0, COLORS.length - 1)]!;
    noiseLines.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-opacity="0.25" stroke-width="1.2" />`,
    );
  }

  const noiseDots: string[] = [];
  for (let i = 0; i < 20; i += 1) {
    const cx = randInt(4, width - 4);
    const cy = randInt(4, height - 4);
    const color = COLORS[randInt(0, COLORS.length - 1)]!;
    noiseDots.push(`<circle cx="${cx}" cy="${cy}" r="1" fill="${color}" fill-opacity="0.3" />`);
  }

  const letters: string[] = [];
  for (let i = 0; i < code.length; i += 1) {
    const x = 18 + i * 26 + randInt(-2, 3);
    const y = 28 + randInt(-3, 4);
    const rot = randInt(-18, 18);
    const color = COLORS[randInt(0, COLORS.length - 1)]!;
    letters.push(
      `<text x="${x}" y="${y}" fill="${color}" font-size="24" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" transform="rotate(${rot} ${x} ${y})">${code[i]}</text>`,
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" rx="6" fill="#f8fafc" />`,
    ...noiseLines,
    ...noiseDots,
    ...letters,
    `</svg>`,
  ].join('');

  const digest = sha256Hex(`${code.toLowerCase()}:${jwtSecret}`);
  const token = await signCaptchaToken(digest, jwtSecret);

  return {
    svg,
    token,
    ...(process.env.NODE_ENV === 'test' ? { codeForTest: code } : {}),
  };
}

export async function verifySvgCaptcha(
  inputCode: string,
  token: string,
  jwtSecret: string,
): Promise<boolean> {
  const payload = await verifyCaptchaToken(token, jwtSecret);
  if (!payload) return false;
  const expected = sha256Hex(`${inputCode.trim().toLowerCase()}:${jwtSecret}`);
  const a = Buffer.from(payload.digest, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
