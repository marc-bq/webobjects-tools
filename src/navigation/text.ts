export interface OffsetRange {
  start: number;
  end: number;
}

export interface LinePosition {
  line: number;
  character: number;
}

export function offsetAt(text: string, line: number, character: number): number {
  let offset = 0;
  let current = 0;
  while (current < line && offset < text.length) {
    const next = text.indexOf("\n", offset);
    if (next < 0) {
      return text.length;
    }
    offset = next + 1;
    current += 1;
  }
  return Math.min(text.length, offset + character);
}

export function positionAt(text: string, offset: number): LinePosition {
  const clamped = Math.max(0, Math.min(text.length, offset));
  let line = 0;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, character: clamped - lineStart };
}

export function contains(range: OffsetRange, offset: number): boolean {
  return offset >= range.start && offset <= range.end;
}

export function isIdentStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch);
}

export function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}
