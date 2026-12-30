import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronsUpDown, CircleCheck, Copy, Save } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Layouted } from "../lib/collapse";
import type { Direction, Doc, Layout, Side } from "../lib/types";
import { ChangeBlock, MAX_RENDER_CHARS, SideCell, UnifiedCell } from "./ChangeBlock";
import { sideTitle } from "./InputView";
import { OverviewRuler } from "./OverviewRuler";
import { IconButton } from "./ui";

const ROW_H = 24;
const GAP_H = 30;

export interface ScrollRequest {
  change: number;
  /** Distinguishes repeated requests for the same change. */
  id: number;
}

interface Props {
  data: Layouted;
  docs: Record<Side, Doc>;
  maxCols: number;
  maxLine: number;
  layout: Layout;
  wrap: boolean;
  current: number;
  scroll: ScrollRequest | null;
  ignored: boolean;
  onSelect: (change: number) => void;
  onJump: (change: number) => void;
  onMerge: (change: number, direction: Direction) => void;
  onExpand: (gapId: string) => void;
  onCopy: (side: Side) => void;
  onSave: (side: Side) => void;
}

export function measureCols(lines: string[]): number {
  let max = 0;
  for (const l of lines) {
    let n = Math.min(l.length, MAX_RENDER_CHARS);
    if (n * 4 <= max) continue;
    if (l.includes("\t")) n += (l.slice(0, MAX_RENDER_CHARS).split("\t").length - 1) * 3;
    if (n > max) max = n;
  }
  return max;
}

function PaneTitle({ side, p }: { side: Side; p: Props }) {
  const doc = p.docs[side];
  return (
    <div className="diff-title">
      <span className={`dot ${side}`} />
      <strong>{sideTitle(side)}</strong>
      {doc.name && (
        <span className="file-chip" title={doc.path ?? doc.name}>
          {doc.name}
        </span>
      )}
      {doc.dirty && <span className="edited">edited</span>}
      <div className="spacer" />
      <IconButton label={`Copy ${side} text`} onClick={() => p.onCopy(side)}>
        <Copy size={15} />
      </IconButton>
      <IconButton label={`Save ${side} text`} onClick={() => p.onSave(side)}>
        <Save size={15} />
      </IconButton>
    </div>
  );
}

export function DiffView(p: Props) {
  const { rows, changes } = p.data;
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const hbar = useRef<HTMLDivElement>(null);
  const [overflowX, setOverflowX] = useState(0);

  const getItemKey = useCallback((i: number) => `${p.layout}${p.wrap ? "w" : "n"}${rows[i].key}`, [rows, p.layout, p.wrap]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i].type === "gap" ? GAP_H : ROW_H),
    getItemKey,
    overscan: 20,
    paddingEnd: 48,
  });
  const items = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  const offsetOf = useCallback(
    (row: number) => {
      const cache = virtualizer.measurementsCache;
      if (row < cache.length) return cache[row].start;
      const last = cache[cache.length - 1];
      return last ? last.end : 0;
    },
    // Measurements change together with totalSize and rows.
    [virtualizer, totalSize, rows],
  );

  const latest = useRef({ changes, virtualizer });
  latest.current = { changes, virtualizer };

  useEffect(() => {
    if (!p.scroll) return;
    const frame = requestAnimationFrame(() => {
      const { changes, virtualizer } = latest.current;
      const c = changes[p.scroll!.change];
      const el = scroller.current;
      if (!c || !el) return;
      const fits = c.length * ROW_H < el.clientHeight * 0.6;
      virtualizer.scrollToIndex(fits ? c.start + Math.floor(c.length / 2) : Math.max(c.start - 3, 0), {
        align: fits ? "center" : "start",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [p.scroll]);

  // Horizontal scrolling is shared by both panes through a CSS variable.
  const setX = (x: number) => body.current?.style.setProperty("--sx", `${-x}px`);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (p.wrap || !el) {
      setOverflowX(0);
      setX(0);
      return;
    }
    const measure = () => {
      const code = el.querySelector<HTMLElement>(".code");
      if (!code) return;
      const probe = document.createElement("span");
      probe.textContent = "0".repeat(100);
      probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
      code.appendChild(probe);
      const ch = probe.getBoundingClientRect().width / 100;
      probe.remove();
      setOverflowX(Math.max(0, Math.ceil(p.maxCols * ch + 32 - code.clientWidth)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [p.wrap, p.maxCols, p.layout, p.data]);

  useEffect(() => {
    const el = scroller.current;
    if (!el || !overflowX) {
      setX(0);
      return;
    }
    const onWheel = (e: WheelEvent) => {
      const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      if (!dx || !hbar.current) return;
      e.preventDefault();
      hbar.current.scrollLeft += dx;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [overflowX]);

  const style = { "--num-w": `${Math.max(String(p.maxLine).length, 3) + 2}ch` } as CSSProperties;

  return (
    <div className={`diff ${p.layout} ${p.wrap ? "wrap" : "nowrap"}`} style={style} ref={body}>
      <div className="diff-head">
        <PaneTitle side="left" p={p} />
        {p.layout === "split" && <div className="gutter" />}
        <PaneTitle side="right" p={p} />
        <div className="ruler-spacer" />
      </div>

      {changes.length === 0 && (
        <div className="identical" role="status">
          <CircleCheck size={18} />
          <strong>No differences found</strong>
          <span>{p.ignored ? "The texts match with the current ignore options." : "Both texts are identical."}</span>
        </div>
      )}

      <div className="diff-body">
        <div className="diff-scroll" ref={scroller} tabIndex={0} aria-label="Diff result">
          <div className="diff-canvas" style={{ height: totalSize }}>
            {items.map((item) => {
              const row = rows[item.index];
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={p.wrap ? virtualizer.measureElement : undefined}
                  className="vrow"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {row.type === "gap" ? (
                    <button type="button" className="gap" onClick={() => p.onExpand(row.gapId)}>
                      <ChevronsUpDown size={14} />
                      {row.count.toLocaleString()} hidden lines
                      <span className="gap-action">Show</span>
                    </button>
                  ) : row.type === "change" ? (
                    <ChangeBlock
                      row={row}
                      layout={p.layout}
                      active={row.change === p.current}
                      onMerge={p.onMerge}
                      onSelect={p.onSelect}
                    />
                  ) : p.layout === "split" ? (
                    <div className="row">
                      <SideCell cell={row.left} kind="equal" />
                      <div className="gutter" />
                      <SideCell cell={row.right} kind="equal" />
                    </div>
                  ) : (
                    <div className="row">
                      <UnifiedCell cell={row.left} left={row.left.line} right={row.right.line} kind="equal" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <OverviewRuler
          changes={changes}
          current={p.current}
          totalSize={totalSize}
          offsetOf={offsetOf}
          scroller={scroller}
          onJump={p.onJump}
        />
      </div>

      {overflowX > 0 && (
        <div className="hbar" ref={hbar} onScroll={(e) => setX(e.currentTarget.scrollLeft)}>
          <div style={{ width: `calc(100% + ${overflowX}px)`, height: 1 }} />
        </div>
      )}
    </div>
  );
}

export const useMaxCols = (a: string[], b: string[]) => useMemo(() => Math.max(measureCols(a), measureCols(b)), [a, b]);
