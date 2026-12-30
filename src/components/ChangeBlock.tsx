import { ArrowLeft, ArrowRight } from "lucide-react";
import { memo } from "react";
import type { Cell, Row } from "../lib/collapse";
import type { Direction, Layout } from "../lib/types";

export const MAX_RENDER_CHARS = 10_000;

export function LineText({ cell }: { cell: Cell }) {
  if (cell.inline) {
    return (
      <span className="text">
        {cell.inline.map((s, i) =>
          s.changed ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>,
        )}
      </span>
    );
  }
  if (cell.text.length > MAX_RENDER_CHARS) {
    return (
      <span className="text">
        {cell.text.slice(0, MAX_RENDER_CHARS)}
        <span className="truncated"> … {(cell.text.length - MAX_RENDER_CHARS).toLocaleString()} more chars</span>
      </span>
    );
  }
  return <span className="text">{cell.text}</span>;
}

export function SideCell({ cell, kind }: { cell: Cell | null; kind: "equal" | "del" | "add" }) {
  if (!cell) return <div className="cell filler" />;
  return (
    <div className={`cell ${kind}`}>
      <span className="num">{cell.line + 1}</span>
      <span className="sign">{kind === "del" ? "−" : kind === "add" ? "+" : ""}</span>
      <div className="code">
        <LineText cell={cell} />
      </div>
    </div>
  );
}

export function UnifiedCell({
  cell,
  left,
  right,
  kind,
}: {
  cell: Cell;
  left: number | null;
  right: number | null;
  kind: "equal" | "del" | "add";
}) {
  return (
    <div className={`cell ${kind}`}>
      <span className="num">{left === null ? "" : left + 1}</span>
      <span className="num">{right === null ? "" : right + 1}</span>
      <span className="sign">{kind === "del" ? "−" : kind === "add" ? "+" : ""}</span>
      <div className="code">
        <LineText cell={cell} />
      </div>
    </div>
  );
}

interface Props {
  row: Extract<Row, { type: "change" }>;
  layout: Layout;
  active: boolean;
  onMerge: (change: number, direction: Direction) => void;
  onSelect: (change: number) => void;
}

/** One row of a change block. The first row carries the merge controls. */
export const ChangeBlock = memo(function ChangeBlock({ row, layout, active, onMerge, onSelect }: Props) {
  const cls = `row change ${active ? "active" : ""} ${row.first ? "first" : ""} ${row.last ? "last" : ""}`;
  const controls = row.first && (
    <div className="merge" onMouseDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="merge-btn to-right"
        title="Apply left to right"
        aria-label="Apply left to right"
        onClick={() => onMerge(row.change, "leftToRight")}
      >
        <ArrowRight size={14} />
      </button>
      <button
        type="button"
        className="merge-btn to-left"
        title="Apply right to left"
        aria-label="Apply right to left"
        onClick={() => onMerge(row.change, "rightToLeft")}
      >
        <ArrowLeft size={14} />
      </button>
    </div>
  );

  if (layout === "unified") {
    const cell = (row.left ?? row.right)!;
    return (
      <div className={cls} data-change={row.change} onMouseDown={() => onSelect(row.change)}>
        <UnifiedCell
          cell={cell}
          left={row.left?.line ?? null}
          right={row.right?.line ?? null}
          kind={row.left ? "del" : "add"}
        />
        {controls}
      </div>
    );
  }

  return (
    <div className={cls} data-change={row.change} onMouseDown={() => onSelect(row.change)}>
      <SideCell cell={row.left} kind="del" />
      <div className="gutter">{controls}</div>
      <SideCell cell={row.right} kind="add" />
    </div>
  );
});
