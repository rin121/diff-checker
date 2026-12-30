import { invoke } from "@tauri-apps/api/core";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Block, DiffOptions, DiffResult, Direction, Doc, Encoding, Eol } from "./types";

export const normalizeEol = (text: string) => (text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text);

export const detectEol = (text: string): Eol => {
  const i = text.search(/[\r\n]/);
  if (i < 0 || text[i] === "\n") return "lf";
  return text[i + 1] === "\n" ? "crlf" : "cr";
};

export const computeDiff = (left: string, right: string, options: DiffOptions) =>
  invoke<DiffResult>("compute_diff", { left, right, options });

export const applyMerge = (left: string, right: string, b: Block, direction: Direction) =>
  invoke<{ left: string; right: string }>("apply_merge", {
    left,
    right,
    request: {
      leftStart: b.leftStart,
      leftLen: b.leftLen,
      rightStart: b.rightStart,
      rightLen: b.rightLen,
      direction,
    },
  });

export async function readDoc(path: string): Promise<Doc> {
  const f = await invoke<{ name: string; content: string; eol: Eol; encoding: Encoding }>("read_text_file", {
    path,
  });
  return { text: f.content, name: f.name, path, eol: f.eol, encoding: f.encoding, dirty: false };
}

export async function pickFile(): Promise<string | null> {
  return open({ multiple: false, directory: false });
}

export async function saveDoc(doc: Doc, fallbackName: string): Promise<{ name: string; path: string } | null> {
  const path = await save({ defaultPath: doc.path ?? fallbackName });
  if (!path) return null;
  const name = await invoke<string>("write_text_file", {
    path,
    content: doc.text,
    eol: doc.eol,
    encoding: doc.encoding,
  });
  return { name, path };
}

export async function readClipboard(): Promise<string> {
  try {
    return (await readText()) ?? "";
  } catch {
    return "";
  }
}

export const writeClipboard = (text: string) => writeText(text);

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
