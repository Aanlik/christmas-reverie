import type { HolidayMode, Locale } from '../app/types.ts';

/**
 * Suggests New Year mode during Dec 29 through Jan 5 without forcing a switch.
 */
export function shouldSuggestNewYear(date: Date = new Date()): boolean {
  const month = date.getMonth() + 1; // 1-12
  const day = date.getDate();
  return (month === 12 && day >= 29) || (month === 1 && day <= 5);
}

export function getHolidayDefaultTitle(mode: HolidayMode, locale: Locale): string {
  if (mode === 'newyear') {
    return locale === 'zh-CN' ? '跨年星愿 · 岁末长明' : 'New Year Reverie';
  }
  return locale === 'zh-CN' ? '星愿奇境' : 'Christmas Reverie';
}

export function getHolidayDefaultGreeting(mode: HolidayMode, locale: Locale): string {
  if (mode === 'newyear') {
    return locale === 'zh-CN'
      ? '跨年星愿 · 愿新岁万事顺意，星光常明'
      : 'Happy New Year · May the Coming Year Shine Bright';
  }
  return locale === 'zh-CN'
    ? '星愿奇境 · 愿冬日温柔常伴你左右'
    : 'Christmas Reverie · May Winter Starlight Keep You Warm';
}
