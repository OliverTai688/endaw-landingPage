/** 畫面上的時間一律照台灣時間，跟看的人的電腦、伺服器在哪個時區無關。 */
const TAIPEI = 'Asia/Taipei';

/** 例：2027/1/1 14:30:15 */
export function formatTaipeiTime(value: string | Date): string {
  return new Date(value).toLocaleString('zh-TW', { timeZone: TAIPEI, hourCycle: 'h23' });
}

/** 台灣的今天，給 <input type="date"> 用：2027-01-01 */
export function todayInTaipei(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TAIPEI }).format(now);
}
