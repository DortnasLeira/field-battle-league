import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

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
    className="stadium-switch ml-auto shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring xl:ml-0">
    <span className="stadium-sky" aria-hidden="true"><Sun size={12}/><Moon size={11}/><span className="stadium-ball">⚽</span></span>
  </button>;
}
