export type Density = "normal" | "compact";

export const DENSITY_STORAGE_KEY = "osthelia-density";
export const SIDEBAR_DENSITY_STORAGE_KEY = "osthelia-sidebar-density";

/** Inline script run before hydration, so the first paint already has the right density. */
export const densityInitScript = `try{var d=document.documentElement.dataset;if(localStorage.getItem("${DENSITY_STORAGE_KEY}")==="compact")d.density="compact";if(localStorage.getItem("${SIDEBAR_DENSITY_STORAGE_KEY}")==="compact")d.sidebarDensity="compact"}catch(e){}`;
