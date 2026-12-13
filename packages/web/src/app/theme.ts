export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";
const key = "muster.theme";
const darkScheme = "(prefers-color-scheme: dark)";

/** Light is the default; dark and "match the system" are explicit choices remembered in this browser. */
export const readThemePreference = (): ThemePreference => {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === "dark" || stored === "system" ? stored : "light";
  } catch {
    return "light";
  }
};

export const resolveTheme = (preference: ThemePreference): Theme =>
  preference === "system" ? window.matchMedia(darkScheme).matches ? "dark" : "light" : preference;

export const readTheme = (): Theme => resolveTheme(readThemePreference());

export const applyTheme = (theme: Theme) => {
  if (theme === "dark") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
};

export const writeThemePreference = (preference: ThemePreference): ThemePreference => {
  applyTheme(resolveTheme(preference));
  try {
    if (preference === "light") window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, preference);
  } catch { /* The choice still applies for this page. */ }
  return preference;
};

/** Follows the operating system's scheme while the preference is "system"; returns the unsubscribe. */
export const followSystemTheme = (onChange: (theme: Theme) => void) => {
  const query = window.matchMedia(darkScheme);
  const change = () => onChange(query.matches ? "dark" : "light");
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
