export type Side = "left" | "right";
export type Precision = "word" | "char";
export type Layout = "split" | "unified";
export type Direction = "leftToRight" | "rightToLeft";
export type Eol = "lf" | "crlf" | "cr";
export type Encoding = "utf8" | "utf8Bom" | "utf16Le" | "utf16Be";

export interface DiffOptions {
  precision: Precision;
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
}

export interface Segment {
  text: string;
  changed: boolean;
}

export interface Block {
  kind: "equal" | "change";
  leftStart: number;
  leftLen: number;
  rightStart: number;
  rightLen: number;
  leftInline?: (Segment[] | null)[];
  rightInline?: (Segment[] | null)[];
}

export interface DiffResult {
  blocks: Block[];
  stats: { added: number; removed: number; changes: number };
}

export interface Doc {
  text: string;
  name: string | null;
  path: string | null;
  eol: Eol;
  encoding: Encoding;
  /** True when the text differs from what was loaded or last saved. */
  dirty: boolean;
}

export const emptyDoc = (text = ""): Doc => ({
  text,
  name: null,
  path: null,
  eol: "lf",
  encoding: "utf8",
  dirty: false,
});
