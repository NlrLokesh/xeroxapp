import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { AppSettings, DEFAULT_APP_SETTINGS } from '../types';

interface SettingsContextType {
  settings: AppSettings;
  updateSettings: (updates: Partial<AppSettings>) => void;
  updateNestedSettings: <K extends keyof AppSettings>(
    category: K,
    updates: Partial<AppSettings[K]>
  ) => void;
  resetSettings: () => void;
  resetCategory: <K extends keyof AppSettings>(category: K) => void;
  enableAll: <K extends keyof AppSettings>(category: K) => void;
  disableAll: <K extends keyof AppSettings>(category: K) => void;
}

const SettingsContext = createContext<SettingsContextType | null>(null);

const SETTINGS_KEY = 'xerox-editor-settings';

function loadSettings(): AppSettings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      return deepMerge(DEFAULT_APP_SETTINGS, parsed);
    }
  } catch {
    // ignore
  }
  return DEFAULT_APP_SETTINGS;
}

function deepMerge<T extends object>(defaults: T, overrides: Partial<T>): T {
  const result = { ...defaults };
  for (const key in overrides) {
    const k = key as keyof T;
    if (overrides[k] !== undefined) {
      if (typeof defaults[k] === 'object' && defaults[k] !== null && !Array.isArray(defaults[k])) {
        result[k] = deepMerge(defaults[k] as object, overrides[k] as object) as T[keyof T];
      } else {
        result[k] = overrides[k] as T[keyof T];
      }
    }
  }
  return result;
}

function setBooleans<T extends object>(obj: T, value: boolean): T {
  const result = { ...obj };
  for (const key in result) {
    if (typeof result[key] === 'boolean') {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  // Apply theme + system listener
  useEffect(() => {
    const { theme } = settings.appearance;
    const root = document.documentElement;
    const apply = (isDark: boolean) => {
      if (isDark) {
        root.classList.add('dark');
        root.classList.remove('light');
      } else {
        root.classList.add('light');
        root.classList.remove('dark');
      }
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', isDark ? '#0a0f1e' : '#f1f5f9');
      }
    };

    if (theme === 'dark') {
      apply(true);
    } else if (theme === 'light') {
      apply(false);
    } else {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      apply(mq.matches);
      const handler = (e: MediaQueryListEvent) => apply(e.matches);
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [settings.appearance.theme]);

  // Apply density class
  useEffect(() => {
    const root = document.documentElement;
    if (settings.appearance.density === 'compact') {
      root.classList.add('compact');
    } else {
      root.classList.remove('compact');
    }
  }, [settings.appearance.density]);

  const updateSettings = (updates: Partial<AppSettings>) => {
    setSettings(prev => deepMerge(prev, updates));
  };

  const updateNestedSettings = <K extends keyof AppSettings>(
    category: K,
    updates: Partial<AppSettings[K]>
  ) => {
    setSettings(prev => ({
      ...prev,
      [category]: { ...(prev[category] as object), ...updates },
    }));
  };

  const resetSettings = () => {
    setSettings(DEFAULT_APP_SETTINGS);
  };

  const resetCategory = <K extends keyof AppSettings>(category: K) => {
    setSettings(prev => ({
      ...prev,
      [category]: DEFAULT_APP_SETTINGS[category],
    }));
  };

  const enableAll = <K extends keyof AppSettings>(category: K) => {
    setSettings(prev => ({
      ...prev,
      [category]: setBooleans(prev[category] as object, true),
    }));
  };

  const disableAll = <K extends keyof AppSettings>(category: K) => {
    setSettings(prev => ({
      ...prev,
      [category]: setBooleans(prev[category] as object, false),
    }));
  };

  return (
    <SettingsContext.Provider value={{
      settings,
      updateSettings,
      updateNestedSettings,
      resetSettings,
      resetCategory,
      enableAll,
      disableAll,
    }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
