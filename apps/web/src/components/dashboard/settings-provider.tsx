"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DENSITY_STORAGE_KEY, SIDEBAR_DENSITY_STORAGE_KEY, type Density } from "@osthelia/dashboard-ui/lib/density";

/** "auto" follows the browser, any other value is an IANA time zone. */
export type TimeZoneSetting = "auto" | (string & {});

const TIMEZONE_STORAGE_KEY = "osthelia-timezone";

type SettingsContextValue = {
  density: Density;
  setDensity: (density: Density) => void;
  sidebarDensity: Density;
  setSidebarDensity: (density: Density) => void;
  timeZoneSetting: TimeZoneSetting;
  setTimeZoneSetting: (timeZone: TimeZoneSetting) => void;
  /** The IANA zone actually used, `auto` resolved. */
  timeZone: string;
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

function isValidTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function DashboardSettingsProvider({ children }: { children: React.ReactNode }) {
  // Read after mount, so the server and first client render agree.
  const [density, setDensityState] = useState<Density>("normal");
  const [sidebarDensity, setSidebarDensityState] = useState<Density>("normal");
  const [timeZoneSetting, setTimeZoneState] = useState<TimeZoneSetting>("auto");
  const [browserZone, setBrowserZone] = useState("UTC");

  useEffect(() => {
    setDensityState(localStorage.getItem(DENSITY_STORAGE_KEY) === "compact" ? "compact" : "normal");
    setSidebarDensityState(localStorage.getItem(SIDEBAR_DENSITY_STORAGE_KEY) === "compact" ? "compact" : "normal");
    const storedZone = localStorage.getItem(TIMEZONE_STORAGE_KEY);
    if (storedZone && isValidTimeZone(storedZone)) setTimeZoneState(storedZone);
    setBrowserZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  // The init script already set the attribute before paint, so it is only touched on user change and on unmount.
  useEffect(
    () => () => {
      delete document.documentElement.dataset.density;
      delete document.documentElement.dataset.sidebarDensity;
    },
    [],
  );

  const setDensity = useCallback((next: Density) => {
    localStorage.setItem(DENSITY_STORAGE_KEY, next);
    if (next === "compact") document.documentElement.dataset.density = "compact";
    else delete document.documentElement.dataset.density;
    setDensityState(next);
  }, []);

  const setSidebarDensity = useCallback((next: Density) => {
    localStorage.setItem(SIDEBAR_DENSITY_STORAGE_KEY, next);
    if (next === "compact") document.documentElement.dataset.sidebarDensity = "compact";
    else delete document.documentElement.dataset.sidebarDensity;
    setSidebarDensityState(next);
  }, []);

  const setTimeZoneSetting = useCallback((next: TimeZoneSetting) => {
    localStorage.setItem(TIMEZONE_STORAGE_KEY, next);
    setTimeZoneState(next);
  }, []);

  const value = useMemo(
    () => ({
      density,
      setDensity,
      sidebarDensity,
      setSidebarDensity,
      timeZoneSetting,
      setTimeZoneSetting,
      timeZone: timeZoneSetting === "auto" ? browserZone : timeZoneSetting,
    }),
    [density, setDensity, sidebarDensity, setSidebarDensity, timeZoneSetting, setTimeZoneSetting, browserZone],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useDashboardSettings() {
  const context = useContext(SettingsContext);
  if (!context) throw new Error("useDashboardSettings must be used within DashboardSettingsProvider");
  return context;
}
