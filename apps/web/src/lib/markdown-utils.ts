import MarkdownIt from 'markdown-it';

export interface TocHeading {
  id: string;
  level: number;
  text: string;
  line: number;
}

export interface MarkdownSegment {
  type: 'html' | 'mermaid';
  content: string;
  index: number;
}

export interface ParsedMarkdownDocument {
  segments: MarkdownSegment[];
  headings: TocHeading[];
}

export type SourceLineKind =
  | 'heading'
  | 'fence'
  | 'code'
  | 'blockquote'
  | 'hr'
  | 'list'
  | 'table'
  | 'text';

export interface SourceInlineToken {
  kind: 'plain' | 'code' | 'link' | 'strong' | 'marker';
  text: string;
}

export interface SourceLineItem {
  lineNumber: number;
  lineIndex: number;
  raw: string;
  kind: SourceLineKind;
  tokens: SourceInlineToken[];
}

function createMarkdownRenderer(): MarkdownIt {
  return new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: true,
  });
}

export function parseMarkdownDocument(content: string): ParsedMarkdownDocument {
  const md = createMarkdownRenderer();
  const extractedHeadings: TocHeading[] = [];
  const seenIds = new Map<string, number>();

  const makeHeadingId = (text: string) => {
    const base =
      text
        .trim()
        .toLowerCase()
        .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'section';
    const count = seenIds.get(base) ?? 0;
    seenIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  const tokens = md.parse(content || '', {});
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.type === 'heading_open') {
      const level = Number(token.tag.slice(1));
      const inline = tokens[i + 1];
      const text = inline?.content?.trim() || '';
      if (level >= 2 && level <= 3 && text) {
        const id = makeHeadingId(text);
        token.attrSet('id', id);
        extractedHeadings.push({
          id,
          level,
          text,
          line: token.map ? token.map[0] : 0,
        });
      }
    }
  }

  const segs: MarkdownSegment[] = [];
  let htmlTokenBuffer: typeof tokens = [];
  let mermaidCounter = 0;

  const flushHtml = () => {
    if (htmlTokenBuffer.length === 0) return;
    const html = md.renderer.render(htmlTokenBuffer, md.options, {});
    segs.push({ type: 'html', content: html, index: segs.length });
    htmlTokenBuffer = [];
  };

  for (const token of tokens) {
    if (token.type === 'fence' && token.info.trim().toLowerCase() === 'mermaid') {
      flushHtml();
      segs.push({ type: 'mermaid', content: token.content.trim(), index: mermaidCounter++ });
    } else {
      htmlTokenBuffer.push(token);
    }
  }
  flushHtml();

  return { segments: segs, headings: extractedHeadings };
}

export function extractMarkdownHeadings(content: string): TocHeading[] {
  return parseMarkdownDocument(content).headings;
}

const INLINE_PATTERN = /(`[^`]+`|!?\[[^\]]*\]\([^)]+\)|\*\*[^*]+\*\*)/g;

function tokenizeInlineMarkdown(text: string): SourceInlineToken[] {
  if (!text) return [];
  const result: SourceInlineToken[] = [];
  let lastIndex = 0;
  INLINE_PATTERN.lastIndex = 0;

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const idx = match.index ?? 0;
    const value = match[0];
    if (idx > lastIndex) {
      result.push({ kind: 'plain', text: text.slice(lastIndex, idx) });
    }
    if (value.startsWith('`')) {
      result.push({ kind: 'code', text: value });
    } else if (value.startsWith('**')) {
      result.push({ kind: 'strong', text: value });
    } else {
      result.push({ kind: 'link', text: value });
    }
    lastIndex = idx + value.length;
  }

  if (lastIndex < text.length) {
    result.push({ kind: 'plain', text: text.slice(lastIndex) });
  }

  return result;
}

export function tokenizeMarkdownSourceLines(content: string): SourceLineItem[] {
  const normalized = (content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');

  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  return rawLines.map((raw, lineIndex) => {
    const lineNumber = lineIndex + 1;
    const fenceMatch = raw.match(/^\s*(`{3,}|~{3,})/);

    if (activeFenceChar) {
      const closeMatch = raw.match(new RegExp(`^\\s*${activeFenceChar}{${activeFenceLen},}\\s*$`));
      if (closeMatch) {
        activeFenceChar = null;
        activeFenceLen = 0;
        return {
          lineNumber,
          lineIndex,
          raw,
          kind: 'fence',
          tokens: [{ kind: 'marker', text: raw }],
        };
      }
      return {
        lineNumber,
        lineIndex,
        raw,
        kind: 'code',
        tokens: raw ? [{ kind: 'plain', text: raw }] : [],
      };
    }

    if (fenceMatch && fenceMatch[1]) {
      activeFenceChar = fenceMatch[1][0] as '`' | '~';
      activeFenceLen = fenceMatch[1].length;
      return {
        lineNumber,
        lineIndex,
        raw,
        kind: 'fence',
        tokens: [{ kind: 'marker', text: raw }],
      };
    }

    if (/^\s*#{1,6}\s+/.test(raw)) {
      return {
        lineNumber,
        lineIndex,
        raw,
        kind: 'heading',
        tokens: [{ kind: 'plain', text: raw }],
      };
    }

    if (/^\s*(?:[-*_]\s*){3,}$/.test(raw)) {
      return {
        lineNumber,
        lineIndex,
        raw,
        kind: 'hr',
        tokens: [{ kind: 'marker', text: raw }],
      };
    }

    const blockquoteMatch = raw.match(/^(\s*>\s?)(.*)$/);
    if (blockquoteMatch) {
      return {
        lineNumber,
        lineIndex,
        raw,
        kind: 'blockquote',
        tokens: [
          { kind: 'marker', text: blockquoteMatch[1]! },
          ...tokenizeInlineMarkdown(blockquoteMatch[2] || ''),
        ],
      };
    }

    const listMatch = raw.match(/^(\s*(?:[-*+]|\d+\.)\s+)(.*)$/);
    if (listMatch) {
      return {
        lineNumber,
        lineIndex,
        raw,
        kind: 'list',
        tokens: [
          { kind: 'marker', text: listMatch[1]! },
          ...tokenizeInlineMarkdown(listMatch[2] || ''),
        ],
      };
    }

    if (/^\s*\|.*\|\s*$/.test(raw)) {
      return {
        lineNumber,
        lineIndex,
        raw,
        kind: 'table',
        tokens: tokenizeInlineMarkdown(raw),
      };
    }

    return {
      lineNumber,
      lineIndex,
      raw,
      kind: 'text',
      tokens: tokenizeInlineMarkdown(raw),
    };
  });
}
