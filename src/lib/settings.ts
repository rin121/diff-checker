import { useEffect, useState } from "react";
import type { Layout, Precision } from "./types";

export type Theme = "light" | "dark";

export interface Settings {
  /** null follows the operating system. */
  theme: Theme | null;
  layout: Layout;
  precision: Precision;
  hideUnchanged: boolean;
  disableWrap: boolean;
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
}

const KEY = "diff-checker.settings";

const defaults: Settings = {
  theme: null,
  layout: "split",
  precision: "word",
  hideUnchanged: false,
  disableWrap: false,
  ignoreWhitespace: false,
  ignoreCase: false,
};

function load(): Settings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return defaults;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(load);
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);

  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(settings));
  }, [settings]);

  const theme: Theme = settings.theme ?? (systemDark ? "dark" : "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  return { settings, update, theme };
}
