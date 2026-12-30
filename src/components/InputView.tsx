import { ArrowLeftRight, ClipboardPaste, FolderOpen, GitCompareArrows, LoaderCircle, Sparkles, Trash2 } from "lucide-react";
import { useMemo } from "react";
import type { Doc, Side } from "../lib/types";
import { Editor } from "./Editor";
import { IconButton } from "./ui";

interface Props {
  docs: Record<Side, Doc>;
  busy: boolean;
  dropTarget: Side | null;
  onChange: (side: Side, text: string) => void;
  onOpen: (side: Side) => void;
  onPaste: (side: Side) => void;
  onClear: (side: Side) => void;
  onSwap: () => void;
  onSample: () => void;
  onCompare: () => void;
}

export const sideTitle = (side: Side) => (side === "left" ? "Original text" : "Changed text");

function countLines(text: string) {
  if (!text) return 0;
  let n = 1;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) n++;
  return n;
}

function Pane({ side, doc, props }: { side: Side; doc: Doc; props: Props }) {
  const lines = useMemo(() => countLines(doc.text), [doc.text]);
  const title = sideTitle(side);
  return (
    <section className={`pane ${side} ${props.dropTarget === side ? "dropping" : ""}`} data-side={side}>
      <header className="pane-head">
        <span className={`dot ${side}`} />
        <h2>{title}</h2>
        {doc.name && (
          <span className="file-chip" title={doc.path ?? doc.name}>
            {doc.name}
          </span>
        )}
        <div className="spacer" />
        <IconButton label="Open file" onClick={() => props.onOpen(side)}>
          <FolderOpen size={16} />
        </IconButton>
        <IconButton label="Paste from clipboard" onClick={() => props.onPaste(side)}>
          <ClipboardPaste size={16} />
        </IconButton>
        <IconButton label="Clear" onClick={() => props.onClear(side)} disabled={!doc.text && !doc.name}>
          <Trash2 size={16} />
        </IconButton>
      </header>
      <Editor value={doc.text} onChange={(t) => props.onChange(side, t)} label={title} hint="Paste text or drop a file here…" />
      <footer className="pane-foot">
        <span>
          {lines.toLocaleString()} {lines === 1 ? "line" : "lines"}
        </span>
        <span>{doc.text.length.toLocaleString()} chars</span>
        {doc.name && <span>{doc.eol.toUpperCase()}</span>}
      </footer>
      {props.dropTarget === side && <div className="drop-hint">Drop file to open</div>}
    </section>
  );
}

export function InputView(props: Props) {
  const { docs, busy } = props;
  const empty = !docs.left.text && !docs.right.text;
  return (
    <main className="input-view">
      <div className="hero">
        <div>
          <h1>Compare two texts</h1>
          <p>Paste text or drop files on either side. Everything stays on your computer.</p>
        </div>
        <button type="button" className="btn ghost" onClick={props.onSample}>
          <Sparkles size={16} /> Try sample
        </button>
      </div>
      <div className="panes">
        <Pane side="left" doc={docs.left} props={props} />
        <Pane side="right" doc={docs.right} props={props} />
        <IconButton className="swap-fab" label="Swap sides" onClick={props.onSwap} disabled={empty}>
          <ArrowLeftRight size={16} />
        </IconButton>
      </div>
      <div className="actions">
        <button type="button" className="btn primary large" onClick={props.onCompare} disabled={empty || busy}>
          {busy ? <LoaderCircle size={18} className="spin" /> : <GitCompareArrows size={18} />}
          Find difference
          <kbd>Ctrl ↵</kbd>
        </button>
      </div>
    </main>
  );
}
