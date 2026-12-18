export type Theme = 'system' | 'light' | 'dark';
export function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  localStorage.setItem('theme', t);
}
export const currentTheme = (): Theme => (localStorage.getItem('theme') as Theme) || 'system';
