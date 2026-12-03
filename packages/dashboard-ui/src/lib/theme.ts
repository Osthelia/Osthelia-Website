export type Theme = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "osthelia-theme";

/** Inline script run before hydration, so the first paint already has the right theme. */
export const themeInitScript = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="dark"||((!t||t==="system")&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;
