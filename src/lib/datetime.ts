/** 畫面上的時間一律照台灣時間，跟看的人的電腦、伺服器在哪個時區無關。 */
const TAIPEI = 'Asia/Taipei';

/** 例：2027/1/1 14:30:15 */
export function formatTaipeiTime(value: string | Date): string {
  return new Date(value).toLocaleString('zh-TW', { timeZone: TAIPEI, hourCycle: 'h23' });
}

/** 例：2027/1/1 */
export function formatTaipeiDate(value: string | Date): string {
  return new Date(value).toLocaleDateString('zh-TW', { timeZone: TAIPEI });
}

/** 台灣的今天，給 <input type="date"> 用：2027-01-01 */
export function todayInTaipei(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TAIPEI }).format(now);
}

/** 存的時刻 → <input type="datetime-local"> 裡的台灣時間：2027-03-06T14:00 */
export function toTaipeiInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? '' : new Date(time + 8 * 3600_000).toISOString().slice(0, 16);
}

/** 上面那一格填的台灣時間 → 要存的時刻 */
export function fromTaipeiInput(value: string): string | null {
  return value ? new Date(`${value}+08:00`).toISOString() : null;
}
