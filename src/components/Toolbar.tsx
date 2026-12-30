import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Columns2,
  FoldVertical,
  LoaderCircle,
  Pencil,
  Redo2,
  Rows3,
  SlidersHorizontal,
  Undo2,
  WrapText,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Settings } from "../lib/settings";
import type { DiffResult } from "../lib/types";
import { IconButton, Segmented, Toggle } from "./ui";

interface Props {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  stats: DiffResult["stats"];
  current: number;
  total: number;
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onStep: (delta: 1 | -1) => void;
  onUndo: () => void;
  onRedo: () => void;
  onEdit: () => void;
  onSwap: () => void;
}

function IgnoreMenu({ settings, update }: Pick<Props, "settings" | "update">) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = Number(settings.ignoreWhitespace) + Number(settings.ignoreCase);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={ref}>
      <button
        type="button"
        className={`toggle ${active ? "on" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <SlidersHorizontal size={15} />
        <span>Ignore</span>
        {active > 0 && <span className="badge">{active}</span>}
      </button>
      {open && (
        <div className="menu">
          <Toggle
            label="Ignore whitespace"
            checked={settings.ignoreWhitespace}
            onChange={(v) => update({ ignoreWhitespace: v })}
          />
          <Toggle label="Ignore case" checked={settings.ignoreCase} onChange={(v) => update({ ignoreCase: v })} />
        </div>
      )}
    </div>
  );
}

export function Toolbar(p: Props) {
  const { settings: s, update } = p;
  return (
    <div className="toolbar">
      <div className="group">
        <button type="button" className="btn" onClick={p.onEdit}>
          <Pencil size={15} /> Edit input
        </button>
        <IconButton label="Swap sides" onClick={p.onSwap} disabled={p.busy}>
          <ArrowLeftRight size={16} />
        </IconButton>
        <IconButton label="Undo (Ctrl+Z)" onClick={p.onUndo} disabled={!p.canUndo || p.busy}>
          <Undo2 size={16} />
        </IconButton>
        <IconButton label="Redo (Ctrl+Y)" onClick={p.onRedo} disabled={!p.canRedo || p.busy}>
          <Redo2 size={16} />
        </IconButton>
      </div>

      <div className="group stats" aria-live="polite">
        {p.busy && <LoaderCircle size={15} className="spin" />}
        <span className="stat del" title="Removed lines">
          −{p.stats.removed.toLocaleString()}
        </span>
        <span className="stat add" title="Added lines">
          +{p.stats.added.toLocaleString()}
        </span>
      </div>

      <div className="nav group">
        <IconButton label="Previous change (Shift+F7)" onClick={() => p.onStep(-1)} disabled={!p.total}>
          <ArrowUp size={16} />
        </IconButton>
        <span className="counter" data-testid="counter">
          {p.total ? `${p.current + 1} / ${p.total.toLocaleString()}` : "0 / 0"}
        </span>
        <IconButton label="Next change (F7)" onClick={() => p.onStep(1)} disabled={!p.total}>
          <ArrowDown size={16} />
        </IconButton>
      </div>

      <div className="spacer" />

      <div className="group">
        <Toggle
          label="Hide unchanged lines"
          icon={<FoldVertical size={15} />}
          checked={s.hideUnchanged}
          onChange={(v) => update({ hideUnchanged: v })}
        />
        <Toggle
          label="Disable line wrap"
          icon={<WrapText size={15} />}
          checked={s.disableWrap}
          onChange={(v) => update({ disableWrap: v })}
        />
        <IgnoreMenu settings={s} update={update} />
        <Segmented
          label="Diff precision"
          value={s.precision}
          onChange={(precision) => update({ precision })}
          options={[
            { value: "word", label: "Word" },
            { value: "char", label: "Char" },
          ]}
        />
        <Segmented
          label="Layout"
          value={s.layout}
          onChange={(layout) => update({ layout })}
          options={[
            { value: "split", label: "Split", icon: <Columns2 size={14} /> },
            { value: "unified", label: "Unified", icon: <Rows3 size={14} /> },
          ]}
        />
      </div>
    </div>
  );
}
