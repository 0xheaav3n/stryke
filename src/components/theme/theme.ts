/** Thème choisi : « auto » suit le réglage du téléphone. Lu avant le premier rendu (pas d'éclair blanc ou noir). */
export type ThemeChoice = "auto" | "light" | "dark";
export const THEME_KEY = "stryke-theme";
export const THEME_GATE = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t);}catch(e){}})();`;
