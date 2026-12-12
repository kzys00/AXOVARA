export type ThemeMode = 'auto' | 'light' | 'dark';

/**
 * Check if the given hour is considered nighttime (dark mode).
 * Day: 06:00 - 17:59 (light mode)
 * Night: 18:00 - 05:59 (dark mode)
 */
export function isNightTime(hour: number = new Date().getHours()): boolean {
  return hour < 6 || hour >= 18;
}

/**
 * Determine if dark mode should be enabled based on mode and current time.
 */
export function resolveIsDark(mode: ThemeMode, currentHour: number = new Date().getHours()): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  // 'auto': follows time of day
  return isNightTime(currentHour);
}
