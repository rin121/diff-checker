import { useEffect, useRef } from "react";
import type { ChangeSpan } from "../lib/collapse";

interface Props {
  changes: ChangeSpan[];
  current: number;
  totalSize: number;
  /** Pixel offset of a row. */
  offsetOf: (row: number) => number;
  scroller: React.RefObject<HTMLDivElement | null>;
  onJump: (change: number) => void;
}

const WIDTH = 14;

export function OverviewRuler({ changes, current, totalSize, offsetOf, scroller, onJump }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const marks = useRef<{ top: number; bottom: number }[]>([]);

  useEffect(() => {
    const c = canvas.current!;
    const el = scroller.current;
    if (!el) return;

    const syncViewport = () => {
      const v = viewport.current;
      if (!v) return;
      const scale = c.clientHeight / Math.max(el.scrollHeight, 1);
      v.style.transform = `translateY(${el.scrollTop * scale}px)`;
      v.style.height = `${Math.max(el.clientHeight * scale, 8)}px`;
      v.style.display = el.scrollHeight > el.clientHeight ? "" : "none";
    };

    const draw = () => {
      const h = c.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      c.width = WIDTH * dpr;
      c.height = h * dpr;
      const ctx = c.getContext("2d")!;
      ctx.scale(dpr, dpr);
      const css = getComputedStyle(c);
      const del = css.getPropertyValue("--del-strong");
      const add = css.getPropertyValue("--add-strong");
      const accent = css.getPropertyValue("--accent");
      const scale = h / Math.max(totalSize, el.clientHeight, 1);

      marks.current = changes.map((ch, i) => {
        const top = offsetOf(ch.start) * scale;
        const size = Math.max((offsetOf(ch.start + ch.length) - offsetOf(ch.start)) * scale, 3);
        if (i === current) {
          ctx.fillStyle = accent;
          ctx.fillRect(0, top - 1, WIDTH, size + 2);
        }
        const { leftLen, rightLen } = ch.block;
        if (leftLen) {
          ctx.fillStyle = del;
          ctx.fillRect(2, top, rightLen ? 5 : 10, size);
        }
        if (rightLen) {
          ctx.fillStyle = add;
          ctx.fillRect(leftLen ? 7 : 2, top, leftLen ? 5 : 10, size);
        }
        return { top, bottom: top + size };
      });
      syncViewport();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    el.addEventListener("scroll", syncViewport, { passive: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
      el.removeEventListener("scroll", syncViewport);
    };
  }, [changes, current, totalSize, offsetOf, scroller]);

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    let best = -1;
    let dist = 6;
    marks.current.forEach((m, i) => {
      const d = y < m.top ? m.top - y : y > m.bottom ? y - m.bottom : 0;
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    if (best >= 0) onJump(best);
    else if (scroller.current) {
      const el = scroller.current;
      el.scrollTop = (y / rect.height) * el.scrollHeight - el.clientHeight / 2;
    }
  };

  return (
    <div className="ruler" onClick={onClick} title="Overview of changes">
      <div className="ruler-viewport" ref={viewport} />
      <canvas ref={canvas} />
    </div>
  );
}
