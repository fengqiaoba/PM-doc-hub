export type DiffLineType = 'equal' | 'add' | 'remove';

export interface DiffLine {
  type: DiffLineType;
  leftLineNumber: number | null;
  rightLineNumber: number | null;
  content: string;
}

export interface SideBySideRow {
  leftLineNumber: number | null;
  leftContent: string | null;
  leftType: 'equal' | 'remove' | 'empty';
  rightLineNumber: number | null;
  rightContent: string | null;
  rightType: 'equal' | 'add' | 'empty';
}

export interface LineDiffSummary {
  added: number;
  removed: number;
  unchanged: number;
  truncated: boolean;
  lines: DiffLine[];
  sideBySide: SideBySideRow[];
}

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

const MAX_LCS_CELLS = 4_000_000;

/**
 * Line-level LCS diff with automatic prefix/suffix trimming and fallback for huge files.
 */
export function computeLineDiff(leftText: string, rightText: string): LineDiffSummary {
  const leftLines = splitLines(leftText);
  const rightLines = splitLines(rightText);

  let prefixLen = 0;
  const minLen = Math.min(leftLines.length, rightLines.length);
  while (prefixLen < minLen && leftLines[prefixLen] === rightLines[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    leftLines[leftLines.length - 1 - suffixLen] === rightLines[rightLines.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const leftMid = leftLines.slice(prefixLen, leftLines.length - suffixLen);
  const rightMid = rightLines.slice(prefixLen, rightLines.length - suffixLen);

  const rawOps: Array<{ type: DiffLineType; content: string }> = [];

  for (let i = 0; i < prefixLen; i += 1) {
    rawOps.push({ type: 'equal', content: leftLines[i]! });
  }

  let truncated = false;
  const m = leftMid.length;
  const n = rightMid.length;

  if (m === 0 && n === 0) {
    // identical
  } else if (m === 0) {
    for (const line of rightMid) rawOps.push({ type: 'add', content: line });
  } else if (n === 0) {
    for (const line of leftMid) rawOps.push({ type: 'remove', content: line });
  } else if (m * n > MAX_LCS_CELLS) {
    // Safe fallback for very large files to avoid OOM
    truncated = true;
    for (const line of leftMid) rawOps.push({ type: 'remove', content: line });
    for (const line of rightMid) rawOps.push({ type: 'add', content: line });
  } else {
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;

    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (leftMid[i] === rightMid[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)]! + 1;
        } else {
          const down = dp[(i + 1) * stride + j]!;
          const right = dp[i * stride + (j + 1)]!;
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (leftMid[i] === rightMid[j]) {
        rawOps.push({ type: 'equal', content: leftMid[i]! });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + (j + 1)]!) {
        rawOps.push({ type: 'remove', content: leftMid[i]! });
        i += 1;
      } else {
        rawOps.push({ type: 'add', content: rightMid[j]! });
        j += 1;
      }
    }
    while (i < m) {
      rawOps.push({ type: 'remove', content: leftMid[i]! });
      i += 1;
    }
    while (j < n) {
      rawOps.push({ type: 'add', content: rightMid[j]! });
      j += 1;
    }
  }

  for (let i = leftLines.length - suffixLen; i < leftLines.length; i += 1) {
    rawOps.push({ type: 'equal', content: leftLines[i]! });
  }

  const lines: DiffLine[] = [];
  let leftNum = 1;
  let rightNum = 1;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (const op of rawOps) {
    if (op.type === 'equal') {
      lines.push({
        type: 'equal',
        leftLineNumber: leftNum++,
        rightLineNumber: rightNum++,
        content: op.content,
      });
      unchanged += 1;
    } else if (op.type === 'remove') {
      lines.push({
        type: 'remove',
        leftLineNumber: leftNum++,
        rightLineNumber: null,
        content: op.content,
      });
      removed += 1;
    } else {
      lines.push({
        type: 'add',
        leftLineNumber: null,
        rightLineNumber: rightNum++,
        content: op.content,
      });
      added += 1;
    }
  }

  const sideBySide = buildSideBySideRows(lines);
  return { added, removed, unchanged, truncated, lines, sideBySide };
}

export function buildSideBySideRows(lines: DiffLine[]): SideBySideRow[] {
  const rows: SideBySideRow[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const current = lines[idx]!;
    if (current.type === 'equal') {
      rows.push({
        leftLineNumber: current.leftLineNumber,
        leftContent: current.content,
        leftType: 'equal',
        rightLineNumber: current.rightLineNumber,
        rightContent: current.content,
        rightType: 'equal',
      });
      idx += 1;
      continue;
    }

    const removes: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (idx < lines.length && lines[idx]!.type !== 'equal') {
      const item = lines[idx]!;
      if (item.type === 'remove') removes.push(item);
      else adds.push(item);
      idx += 1;
    }

    const maxPairs = Math.max(removes.length, adds.length);
    for (let k = 0; k < maxPairs; k += 1) {
      const rem = removes[k];
      const add = adds[k];
      rows.push({
        leftLineNumber: rem?.leftLineNumber ?? null,
        leftContent: rem?.content ?? null,
        leftType: rem ? 'remove' : 'empty',
        rightLineNumber: add?.rightLineNumber ?? null,
        rightContent: add?.content ?? null,
        rightType: add ? 'add' : 'empty',
      });
    }
  }

  return rows;
}
