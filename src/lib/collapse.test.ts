import { describe, expect, it } from "vitest";
import { buildRows, hiddenRange, nearestChange, splitLines, stepChange } from "./collapse";
import type { Block } from "./types";

const eq = (l: number, r: number, n: number): Block => ({
  kind: "equal",
  leftStart: l,
  leftLen: n,
  rightStart: r,
  rightLen: n,
});
const ch = (l: number, ln: number, r: number, rn: number): Block => ({
  kind: "change",
  leftStart: l,
  leftLen: ln,
  rightStart: r,
  rightLen: rn,
});
const lines = (n: number, p = "l") => Array.from({ length: n }, (_, i) => `${p}${i}`);

// 10 equal, 1->2 change, 20 equal, 1->0 change, 10 equal
const blocks = [eq(0, 0, 10), ch(10, 1, 10, 2), eq(11, 12, 20), ch(31, 1, 32, 0), eq(32, 32, 10)];
const L = lines(42, "L");
const R = lines(42, "R");

describe("splitLines", () => {
  it("matches the Rust splitter", () => {
    expect(splitLines("")).toEqual([]);
    expect(splitLines("a\n")).toEqual(["a", ""]);
  });
});

describe("hiddenRange", () => {
  it("keeps context next to changes only", () => {
    expect(hiddenRange(10, false, true)).toEqual([0, 7]);
    expect(hiddenRange(10, true, false)).toEqual([3, 10]);
    expect(hiddenRange(20, true, true)).toEqual([3, 17]);
  });
  it("skips short runs and fully identical files", () => {
    expect(hiddenRange(7, true, true)).toBeNull();
    expect(hiddenRange(100, false, false)).toBeNull();
  });
});

describe("buildRows", () => {
  it("lays out split rows with filler cells", () => {
    const { rows, changes } = buildRows(blocks, L, R, { layout: "split", collapse: false });
    expect(rows).toHaveLength(43);
    expect(changes.map((c) => [c.start, c.length])).toEqual([
      [10, 2],
      [32, 1],
    ]);
    const filler = rows[11];
    expect(filler.type === "change" && filler.left).toBeNull();
    expect(filler.type === "change" && filler.right?.text).toBe("R11");
  });

  it("stacks removals before additions in unified layout", () => {
    const { rows, changes } = buildRows(blocks, L, R, { layout: "unified", collapse: false });
    expect(changes[0].length).toBe(3);
    const cells = rows.slice(10, 13).map((r) => (r.type === "change" ? (r.left ?? r.right)!.text : ""));
    expect(cells).toEqual(["L10", "R10", "R11"]);
  });

  it("collapses unchanged runs and expands them again", () => {
    const { rows, changes } = buildRows(blocks, L, R, { layout: "split", collapse: true });
    const gaps = rows.filter((r) => r.type === "gap");
    expect(gaps.map((g) => g.count)).toEqual([7, 14, 7]);
    expect(rows).toHaveLength(43 - 28 + 3);
    expect(changes[0].start).toBe(4);

    const again = buildRows(blocks, L, R, {
      layout: "split",
      collapse: true,
      expanded: new Set([gaps[0].gapId]),
    });
    expect(again.changes[0].start).toBe(10);
  });
});

describe("navigation", () => {
  it("steps and wraps", () => {
    expect(stepChange(0, 3, 1)).toBe(1);
    expect(stepChange(2, 3, 1)).toBe(0);
    expect(stepChange(0, 3, -1)).toBe(2);
    expect(stepChange(-1, 3, 1)).toBe(0);
    expect(stepChange(-1, 3, -1)).toBe(2);
    expect(stepChange(0, 0, 1)).toBe(-1);
  });

  it("finds the nearest following change", () => {
    const { changes } = buildRows(blocks, L, R, { layout: "split", collapse: false });
    expect(nearestChange(changes, 10)).toBe(0);
    expect(nearestChange(changes, 11)).toBe(1);
    expect(nearestChange(changes, 99)).toBe(1);
    expect(nearestChange([], 0)).toBe(-1);
  });
});
