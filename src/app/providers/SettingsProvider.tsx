import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { desktop } from "@/services/tauri";
import {
  loadSettings,
  saveSettings,
  type ThemeMode,
  type ToolPrefs,
} from "@/services/settings";

export type { ThemeMode };

type ToolSection = keyof ToolPrefs;

interface Settings {
  theme: ThemeMode;
  exportPath: string;
  tool: ToolPrefs;
}

interface SettingsContextValue extends Settings {
  isDark: boolean;
  setTheme: (theme: ThemeMode) => void;
  chooseExportPath: () => Promise<string | null>;
  setToolPrefs: <Section extends ToolSection>(
    section: Section,
    values: Partial<NonNullable<ToolPrefs[Section]>>,
  ) => void;
}

const defaults: Settings = {
  theme: "system",
  exportPath: "",
  tool: {},
};

// Keep the persisted key stable so the product rename preserves cached preferences.
const CACHE_KEY = "toolbox.settings";
const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      return {
        ...defaults,
        ...JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}"),
      };
    } catch {
      return defaults;
    }
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  // Edits made before native settings finish loading must win over stored values.
  const pendingEditsRef = useRef<{
    theme?: ThemeMode;
    exportPath?: string;
    tool: ToolPrefs;
  }>({ tool: {} });
  const loadedRef = useRef(false);

  const [systemDark, setSystemDark] = useState(
    () => matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const isDark =
    settings.theme === "dark" || (settings.theme === "system" && systemDark);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const listener = () => setSystemDark(media.matches);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", isDark ? "#17161a" : "#f4f3f0");
  }, [isDark]);

  useEffect(() => {
    let active = true;
    void loadSettings().then((stored) => {
      if (!active) return;
      const pending = pendingEditsRef.current;
      pendingEditsRef.current = { tool: {} };
      loadedRef.current = true;
      if (stored.theme || stored.exportPath || stored.tool) {
        setSettings((current) => {
          const tool: ToolPrefs = { ...current.tool, ...stored.tool };
          for (const section of Object.keys(pending.tool) as ToolSection[]) {
            Object.assign(tool, {
              [section]: { ...tool[section], ...pending.tool[section] },
            });
          }
          return {
            ...current,
            ...stored,
            ...(pending.theme !== undefined && { theme: pending.theme }),
            ...(pending.exportPath !== undefined && {
              exportPath: pending.exportPath,
            }),
            tool,
          };
        });
      }
      setSettingsLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
    } catch {
      // The native store remains the source of truth when the cache is unavailable.
    }
    void saveSettings(settings);
  }, [settings, settingsLoaded]);

  const value = useMemo<SettingsContextValue>(
    () => ({
      ...settings,
      isDark,
      setTheme: (theme) => {
        if (!loadedRef.current) pendingEditsRef.current.theme = theme;
        setSettings((current) => ({ ...current, theme }));
      },
      chooseExportPath: async () => {
        const exportPath = await desktop.pickFolder();
        if (exportPath) {
          if (!loadedRef.current)
            pendingEditsRef.current.exportPath = exportPath;
          setSettings((current) => ({ ...current, exportPath }));
        }
        return exportPath;
      },
      setToolPrefs: (section, values) => {
        if (!loadedRef.current) {
          const pending = pendingEditsRef.current.tool;
          Object.assign(pending, {
            [section]: { ...pending[section], ...values },
          });
        }
        setSettings((current) => ({
          ...current,
          tool: {
            ...current.tool,
            [section]: { ...current.tool[section], ...values },
          },
        }));
      },
    }),
    [settings, isDark],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const value = useContext(SettingsContext);
  if (!value) {
    throw new Error("useSettings must be used inside SettingsProvider");
  }
  return value;
}
