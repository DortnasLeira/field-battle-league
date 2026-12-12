import { useEffect, useState } from "react";

const footballPixels = [
  "-----ooo-----",
  "---oo...oo---",
  "--o.......o--",
  "-o##.###.##o-",
  "-o#..###..#o-",
  "o.....#.....o",
  "o.#.......#.o",
  "o.##.....##.o",
  "o.##.....##.o",
  "-o#..###..#o-",
  "--o..###..o--",
  "---oo...oo---",
  "-----ooo-----",
];

export const themeKey = "peladapro:tema";
export const initialThemeScript = `try {
  const saved = localStorage.getItem("${themeKey}");
  document.documentElement.dataset.theme = saved === "claro" || saved === "escuro" ? saved :
    (matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro");
} catch {}`;

export function ThemeSwitch() {
  const [ready, setReady] = useState(false);
  const [dark, setDark] = useState(true);
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      let value: string | null = null;
      try { value = localStorage.getItem(themeKey); } catch {}
      const next = value === "escuro" || (value !== "claro" && query.matches);
      document.documentElement.dataset.theme = next ? "escuro" : "claro";
      setDark(next);
    };
    sync();
    setReady(true);
    query.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => {
      query.removeEventListener("change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  function toggle() {
    const value = dark ? "claro" : "escuro";
    document.documentElement.dataset.theme = value;
    try { localStorage.setItem(themeKey, value); } catch {}
    setDark(!dark);
  }
  return <button type="button" role="switch" disabled={!ready} aria-label="Tema escuro" aria-checked={dark}
    title={dark ? "Ativar tema claro" : "Ativar tema escuro"} onClick={toggle}
    className="theme-toggle ml-auto shrink-0 xl:ml-0">
    <span className="theme-toggle-track" aria-hidden="true">
      <span className="theme-toggle-thumb">
        <svg className="theme-toggle-ball" viewBox="0 0 13 13" shapeRendering="crispEdges" focusable="false">
          {footballPixels.flatMap((row, y) =>
            Array.from(row, (pixel, x) => pixel === "-"
              ? null
              : <rect key={y * 13 + x} x={x} y={y} width="1" height="1"
                  className={pixel === "#" ? "theme-ball-panel" : pixel === "o" ? "theme-ball-edge" : "theme-ball-base"} />),
          )}
        </svg>
      </span>
    </span>
  </button>;
}
