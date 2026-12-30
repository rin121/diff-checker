import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { GitCompareArrows, Moon, Sun } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DiffView, useMaxCols, type ScrollRequest } from "./components/DiffView";
import { InputView } from "./components/InputView";
import { Toolbar } from "./components/Toolbar";
import { IconButton } from "./components/ui";
import {
  applyMerge,
  computeDiff,
  detectEol,
  errorText,
  normalizeEol,
  pickFile,
  readClipboard,
  readDoc,
  saveDoc,
  writeClipboard,
} from "./lib/backend";
import { buildRows, nearestChange, splitLines, stepChange } from "./lib/collapse";
import { sampleLeft, sampleRight } from "./lib/sample";
import { useSettings } from "./lib/settings";
import { emptyDoc, type DiffOptions, type DiffResult, type Direction, type Doc, type Side } from "./lib/types";

type Docs = Record<Side, Doc>;

interface Comparison {
  docs: Docs;
  left: string[];
  right: string[];
  result: DiffResult;
  options: DiffOptions;
}

interface Toast {
  id: number;
  text: string;
  error: boolean;
}

const HISTORY_LIMIT = 100;

export default function App() {
  const { settings, update, theme } = useSettings();
  const [docs, setDocs] = useState<Docs>({ left: emptyDoc(), right: emptyDoc() });
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [history, setHistory] = useState<{ past: Docs[]; future: Docs[] }>({ past: [], future: [] });
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState(-1);
  const [scroll, setScroll] = useState<ScrollRequest | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [dropTarget, setDropTarget] = useState<Side | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const lock = useRef(false);
  const seq = useRef(0);

  const { precision, ignoreWhitespace, ignoreCase, layout, hideUnchanged } = settings;
  const options = useMemo<DiffOptions>(
    () => ({ precision, ignoreWhitespace, ignoreCase }),
    [precision, ignoreWhitespace, ignoreCase],
  );

  const notify = useCallback((text: string, error = false) => setToast({ id: ++seq.current, text, error }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.error ? 5000 : 2200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    getCurrentWindow()
      .setTheme(settings.theme)
      .catch(() => {});
  }, [settings.theme]);

  const data = useMemo(
    () => (cmp ? buildRows(cmp.result.blocks, cmp.left, cmp.right, { layout, collapse: hideUnchanged, expanded }) : null),
    [cmp, layout, hideUnchanged, expanded],
  );
  const maxCols = useMaxCols(cmp?.left ?? NONE, cmp?.right ?? NONE);

  const jump = useCallback((change: number) => {
    setCurrent(change);
    if (change >= 0) setScroll({ change, id: ++seq.current });
  }, []);

  /** Runs one backend operation at a time. */
  const exclusive = useCallback(
    async (fn: () => Promise<void>) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        await fn();
      } catch (e) {
        notify(errorText(e), true);
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [notify],
  );

  /** Computes a diff and shows it. `anchor` keeps focus near a line instead of jumping to the top. */
  const show = useCallback(
    async (next: Docs, opts: DiffOptions, anchor: number | null) => {
      const result = await computeDiff(next.left.text, next.right.text, opts);
      setDocs(next);
      setCmp({ docs: next, left: splitLines(next.left.text), right: splitLines(next.right.text), result, options: opts });
      const { changes } = buildRows(result.blocks, [], [], { layout: "split", collapse: false });
      if (anchor === null) {
        setExpanded(new Set());
        jump(changes.length ? 0 : -1);
      } else {
        setCurrent(nearestChange(changes, anchor));
      }
    },
    [jump],
  );

  const compare = useCallback(
    () =>
      exclusive(async () => {
        if (!docs.left.text && !docs.right.text) return;
        await show(docs, options, null);
        setHistory({ past: [], future: [] });
      }),
    [docs, options, exclusive, show],
  );

  const anchorLine = () => data?.changes[current]?.block.leftStart ?? 0;

  // Recompute when comparison options change while viewing a result.
  useEffect(() => {
    if (!cmp || busy) return;
    const o = cmp.options;
    if (o.precision === precision && o.ignoreWhitespace === ignoreWhitespace && o.ignoreCase === ignoreCase) return;
    const anchor = anchorLine();
    exclusive(async () => {
      try {
        await show(cmp.docs, options, anchor);
      } catch (e) {
        update(o);
        throw e;
      }
    });
    // Only option changes should trigger a recompute.
  }, [cmp, busy, options]);

  // Keep the selected change in view when the layout changes.
  const viewKey = `${layout}:${hideUnchanged}`;
  const lastView = useRef(viewKey);
  useEffect(() => {
    if (lastView.current === viewKey) return;
    lastView.current = viewKey;
    setExpanded(new Set());
    if (current >= 0) jump(current);
  }, [viewKey, current, jump]);

  const commit = async (before: Docs, next: Docs, anchor: number | null) => {
    await show(next, options, anchor);
    setHistory((h) => ({ past: [...h.past.slice(-HISTORY_LIMIT + 1), before], future: [] }));
  };

  const state = useRef({ cmp, data, commit, options });
  state.current = { cmp, data, commit, options };

  const merge = useCallback(
    (change: number, direction: Direction) =>
      exclusive(async () => {
        const { cmp, data, commit } = state.current;
        const block = data?.changes[change]?.block;
        if (!cmp || !block) return;
        const { left, right } = cmp.docs;
        const merged = await applyMerge(left.text, right.text, block, direction);
        await commit(
          cmp.docs,
          {
            left: direction === "rightToLeft" ? { ...left, text: merged.left, dirty: true } : left,
            right: direction === "leftToRight" ? { ...right, text: merged.right, dirty: true } : right,
          },
          block.leftStart,
        );
      }),
    [exclusive],
  );

  const swap = () => {
    if (!cmp) return setDocs({ left: docs.right, right: docs.left });
    exclusive(() => commit(cmp.docs, { left: cmp.docs.right, right: cmp.docs.left }, null));
  };

  const travel = (dir: "undo" | "redo") => {
    if (!cmp) return;
    const from = dir === "undo" ? history.past : history.future;
    const target = from[from.length - 1];
    if (!target) return;
    const rest = from.slice(0, -1);
    exclusive(async () => {
      await show(target, options, anchorLine());
      setHistory(
        dir === "undo"
          ? { past: rest, future: [...history.future, cmp.docs] }
          : { past: [...history.past, cmp.docs], future: rest },
      );
    });
  };

  const step = (delta: 1 | -1) => {
    if (data?.changes.length) jump(stepChange(current, data.changes.length, delta));
  };

  const loadFile = useCallback(
    async (side: Side, path: string) => {
      try {
        const doc = await readDoc(path);
        setDocs((d) => ({ ...d, [side]: doc }));
      } catch (e) {
        notify(`Could not open file: ${errorText(e)}`, true);
      }
    },
    [notify],
  );

  const openFile = async (side: Side) => {
    const path = await pickFile();
    if (path) await loadFile(side, path);
  };

  const paste = async (side: Side) => {
    const raw = await readClipboard();
    if (!raw) return notify("Clipboard is empty");
    setDocs((d) => ({ ...d, [side]: { ...emptyDoc(normalizeEol(raw)), eol: detectEol(raw) } }));
  };

  const copy = async (side: Side) => {
    try {
      await writeClipboard(docs[side].text);
      notify("Copied to clipboard");
    } catch (e) {
      notify(`Could not copy: ${errorText(e)}`, true);
    }
  };

  const save = async (side: Side) => {
    try {
      const doc = docs[side];
      const saved = await saveDoc(doc, side === "left" ? "original.txt" : "changed.txt");
      if (!saved) return;
      const next = { ...docs, [side]: { ...doc, ...saved, dirty: false } };
      setDocs(next);
      setCmp((c) => c && { ...c, docs: next });
      notify(`Saved ${saved.name}`);
    } catch (e) {
      notify(`Could not save: ${errorText(e)}`, true);
    }
  };

  const onInput = !cmp;
  useEffect(() => {
    if (!onInput) return;
    const sideAt = (x: number): Side => (x / window.devicePixelRatio < window.innerWidth / 2 ? "left" : "right");
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    getCurrentWebview()
      .onDragDropEvent(({ payload }) => {
        if (payload.type === "enter" || payload.type === "over") setDropTarget(sideAt(payload.position.x));
        else {
          setDropTarget(null);
          if (payload.type === "drop" && payload.paths.length) {
            if (payload.paths.length >= 2) {
              loadFile("left", payload.paths[0]);
              loadFile("right", payload.paths[1]);
            } else loadFile(sideAt(payload.position.x), payload.paths[0]);
          }
        }
      })
      .then((fn) => (cancelled ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
      setDropTarget(null);
    };
  }, [onInput, loadFile]);

  const onKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (!cmp) {
      if (mod && e.key === "Enter") {
        e.preventDefault();
        compare();
      }
      return;
    }
    let handled = true;
    if (e.key === "F7") step(e.shiftKey ? -1 : 1);
    else if (e.altKey && e.key === "ArrowDown") step(1);
    else if (e.altKey && e.key === "ArrowUp") step(-1);
    else if (mod && key === "z") travel(e.shiftKey ? "redo" : "undo");
    else if (mod && key === "y") travel("redo");
    else handled = false;
    if (handled) e.preventDefault();
  };
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  const expand = useCallback((id: string) => setExpanded((s) => new Set(s).add(id)), []);

  return (
    <div className="app">
      <header className="appbar">
        <span className="logo">
          <GitCompareArrows size={17} />
        </span>
        <span className="brand">Diff Checker</span>
        <div className="spacer" />
        <IconButton
          label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          onClick={() => update({ theme: theme === "dark" ? "light" : "dark" })}
        >
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </IconButton>
      </header>

      {cmp && data ? (
        <main className="result-view">
          <Toolbar
            settings={settings}
            update={update}
            stats={cmp.result.stats}
            current={current}
            total={data.changes.length}
            busy={busy}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            onStep={step}
            onUndo={() => travel("undo")}
            onRedo={() => travel("redo")}
            onEdit={() => {
              if (lock.current) return;
              setCmp(null);
              setScroll(null);
            }}
            onSwap={swap}
          />
          <DiffView
            data={data}
            docs={cmp.docs}
            maxCols={maxCols}
            maxLine={Math.max(cmp.left.length, cmp.right.length)}
            layout={layout}
            wrap={!settings.disableWrap}
            current={current}
            scroll={scroll}
            ignored={cmp.docs.left.text !== cmp.docs.right.text}
            onSelect={setCurrent}
            onJump={jump}
            onMerge={merge}
            onExpand={expand}
            onCopy={copy}
            onSave={save}
          />
        </main>
      ) : (
        <InputView
          docs={docs}
          busy={busy}
          dropTarget={dropTarget}
          onChange={(side, text) => setDocs((d) => ({ ...d, [side]: { ...d[side], text } }))}
          onOpen={openFile}
          onPaste={paste}
          onClear={(side) => setDocs((d) => ({ ...d, [side]: emptyDoc() }))}
          onSwap={swap}
          onSample={() => setDocs({ left: emptyDoc(sampleLeft), right: emptyDoc(sampleRight) })}
          onCompare={compare}
        />
      )}

      {toast && (
        <div key={toast.id} className={`toast ${toast.error ? "error" : ""}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}

const NONE: string[] = [];
