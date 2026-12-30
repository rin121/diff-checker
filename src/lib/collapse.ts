import type { Block, Layout, Segment } from "./types";

export const CONTEXT_LINES = 3;
/** Collapsing fewer lines than this saves no space. */
const MIN_HIDDEN = 2;

export interface Cell {
  /** 0-based line index. */
  line: number;
  text: string;
  inline?: Segment[] | null;
}

export type Row =
  | { type: "equal"; key: string; left: Cell; right: Cell }
  | {
      type: "change";
      key: string;
      change: number;
      left: Cell | null;
      right: Cell | null;
      first: boolean;
      last: boolean;
    }
  | { type: "gap"; key: string; gapId: string; count: number };

export interface ChangeSpan {
  block: Block;
  /** Index of the first row of this change. */
  start: number;
  /** Number of rows this change occupies. */
  length: number;
}

export interface Layouted {
  rows: Row[];
  changes: ChangeSpan[];
}

export interface LayoutOptions {
  layout: Layout;
  collapse: boolean;
  expanded?: ReadonlySet<string>;
  context?: number;
}

export function splitLines(text: string): string[] {
  return text === "" ? [] : text.split("\n");
}

/** Returns the [from, to) offsets inside an equal block that should be hidden. */
export function hiddenRange(
  len: number,
  hasBefore: boolean,
  hasAfter: boolean,
  context = CONTEXT_LINES,
): [number, number] | null {
  if (!hasBefore && !hasAfter) return null;
  const from = hasBefore ? context : 0;
  const to = len - (hasAfter ? context : 0);
  return to - from >= MIN_HIDDEN ? [from, to] : null;
}

export function buildRows(blocks: Block[], left: string[], right: string[], opts: LayoutOptions): Layouted {
  const rows: Row[] = [];
  const changes: ChangeSpan[] = [];
  const context = opts.context ?? CONTEXT_LINES;

  blocks.forEach((b, bi) => {
    if (b.kind === "equal") {
      const gapId = `${b.leftStart}:${b.rightStart}:${b.leftLen}`;
      const hidden =
        opts.collapse && !opts.expanded?.has(gapId)
          ? hiddenRange(b.leftLen, bi > 0, bi < blocks.length - 1, context)
          : null;
      const push = (from: number, to: number) => {
        for (let i = from; i < to; i++) {
          const l = b.leftStart + i;
          const r = b.rightStart + i;
          rows.push({
            type: "equal",
            key: `e${l}`,
            left: { line: l, text: left[l] },
            right: { line: r, text: right[r] },
          });
        }
      };
      if (hidden) {
        push(0, hidden[0]);
        rows.push({ type: "gap", key: `g${gapId}`, gapId, count: hidden[1] - hidden[0] });
        push(hidden[1], b.leftLen);
      } else {
        push(0, b.leftLen);
      }
      return;
    }

    const change = changes.length;
    const start = rows.length;
    const lc = (i: number): Cell | null =>
      i < b.leftLen ? { line: b.leftStart + i, text: left[b.leftStart + i], inline: b.leftInline?.[i] } : null;
    const rc = (i: number): Cell | null =>
      i < b.rightLen
        ? { line: b.rightStart + i, text: right[b.rightStart + i], inline: b.rightInline?.[i] }
        : null;

    const length = opts.layout === "split" ? Math.max(b.leftLen, b.rightLen) : b.leftLen + b.rightLen;
    for (let i = 0; i < length; i++) {
      const split = opts.layout === "split";
      rows.push({
        type: "change",
        key: `c${change}:${i}`,
        change,
        left: split || i < b.leftLen ? lc(i) : null,
        right: split ? rc(i) : i >= b.leftLen ? rc(i - b.leftLen) : null,
        first: i === 0,
        last: i === length - 1,
      });
    }
    changes.push({ block: b, start, length });
  });

  return { rows, changes };
}

/** Next or previous change index, wrapping around at both ends. */
export function stepChange(current: number, total: number, delta: 1 | -1): number {
  if (total <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : total - 1;
  return (current + delta + total) % total;
}

/** Picks the change to focus after the diff was recomputed, e.g. following a merge. */
export function nearestChange(changes: ChangeSpan[], leftLine: number): number {
  if (changes.length === 0) return -1;
  const i = changes.findIndex((c) => c.block.leftStart >= leftLine);
  return i < 0 ? changes.length - 1 : i;
}
