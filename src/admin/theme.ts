export type AdminThemeChoice = 'light' | 'dark';

export const ADMIN_THEME_KEY = 'listo_admin_theme';

export function readAdminTheme(): AdminThemeChoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const v = window.localStorage.getItem(ADMIN_THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function resolveEffectiveAdminTheme(choice: AdminThemeChoice | null = readAdminTheme()): AdminThemeChoice {
  if (choice) return choice;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyAdminTheme(theme: AdminThemeChoice | null): AdminThemeChoice {
  const effective = resolveEffectiveAdminTheme(theme);
  if (typeof document !== 'undefined') {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme;
    } else {
      delete document.documentElement.dataset.theme;
    }
  }
  if (typeof window !== 'undefined' && theme) {
    try {
      window.localStorage.setItem(ADMIN_THEME_KEY, theme);
    } catch {
      /* ignore storage errors */
    }
  }
  return effective;
}

export function toggleAdminTheme(current: AdminThemeChoice): AdminThemeChoice {
  const next: AdminThemeChoice = current === 'dark' ? 'light' : 'dark';
  return applyAdminTheme(next);
}
