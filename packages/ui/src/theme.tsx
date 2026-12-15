import { Moon, Sun } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "./primitives.js";

/** Modos de tema soportados por {@link ThemeProvider}. */
export type Theme = "light" | "dark" | "system";

interface ThemeContextValue {
  readonly theme: Theme;
  readonly resolvedTheme: "light" | "dark";
  readonly setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const storageKey = "lobbycontrol-theme";

function systemTheme(): "light" | "dark" {
  try {
    if (typeof window !== "undefined" && typeof window.matchMedia !== "undefined") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
  } catch {
    // Ignora entornos sin soporte de media queries.
  }
  return "light";
}

function readStoredTheme(): Theme {
  try {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem(storageKey) : null;
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
  } catch {
    return "system";
  }
}

/**
 * Proveedor global de tema claro/oscuro sincronizado con `prefers-color-scheme`, `localStorage` y clase `.dark`.
 *
 * @example
 * ```tsx
 * <ThemeProvider>
 *   <ThemeToggle />
 * </ThemeProvider>
 * ```
 */
export function ThemeProvider({ children }: { readonly children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);
  const [system, setSystem] = useState<"light" | "dark">(systemTheme);
  const resolvedTheme = theme === "system" ? system : theme;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    let query: MediaQueryList;
    try {
      query = window.matchMedia("(prefers-color-scheme: dark)");
    } catch {
      return;
    }
    const update = () => setSystem(query.matches ? "dark" : "light");
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
    }
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(storageKey, theme);
      }
    } catch {
      // Ignora bloqueos de almacenamiento local en sesiones restringidas.
    }
  }, [resolvedTheme, theme]);

  const value = useMemo(() => ({ theme, resolvedTheme, setTheme }), [resolvedTheme, theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Versión opcional de {@link useTheme} que devuelve `null` si no existe un {@link ThemeProvider} montado. */
export function useOptionalTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}

/**
 * Hook que expone el tema configurado, el tema efectivo resuelto y su mutador.
 *
 * @throws Si se invoca fuera de un {@link ThemeProvider}.
 * @example
 * ```tsx
 * const { resolvedTheme, setTheme } = useTheme();
 * ```
 */
export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme debe usarse dentro de ThemeProvider.");
  return value;
}

/**
 * Botón de alternancia rápida entre tema claro y oscuro según el estado efectivo actual.
 *
 * @example
 * ```tsx
 * <ThemeToggle />
 * ```
 */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const next = resolvedTheme === "dark" ? "light" : "dark";
  return (
    <Button
      aria-label={`Activar tema ${next === "dark" ? "oscuro" : "claro"}`}
      onClick={() => setTheme(next)}
      size="icon"
      variant="ghost"
    >
      {resolvedTheme === "dark" ? (
        <Sun aria-hidden="true" className="size-5" />
      ) : (
        <Moon aria-hidden="true" className="size-5" />
      )}
    </Button>
  );
}
