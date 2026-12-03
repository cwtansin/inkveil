export class AppError extends Error {
  constructor(message, status = 400, retryable = false) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

export const now = () => Date.now();
export const id = () => crypto.randomUUID();
export const day = (time = now()) => new Date(time).toISOString().slice(0, 10);
export const parse = (value, fallback = null) => {
  try { return JSON.parse(value) ?? fallback; }
  catch { return fallback; }
};
export const s = (value, max = 500) => String(value ?? '').trim().slice(0, max);
export const truth = (value) => value === true || value === 1 || value === '1' || value === 'on' || value === 'true';
export const clamp = (value, min, max) => {
  const number=Number(value);
  return Number.isFinite(number) ? Math.min(max,Math.max(min,number)) : min;
};
export const list = (value, max = 30) => [...new Set((Array.isArray(value) ? value : String(value ?? '').split(','))
  .map(item => s(item, 90)).filter(Boolean))].slice(0, max);
export const slugify = value => s(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90);
export const hex = buffer => Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2,'0')).join('');
export const unhex = value => Uint8Array.from(value.match(/../g) ?? [], n => parseInt(n, 16));
export const digest = async value => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const slugPath = novel => '/novel/' + encodeURIComponent(novel.slug);
export const chapterPath = (novel, chapter) => slugPath(novel) + '/chapter/' + chapter.ordinal;
export const when = time => time ? new Date(time).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' }) : '';
export function since(time) {
  const mins = Math.max(0, Math.floor((now() - time) / 60000));
  if (mins < 2) return 'Just now';
  if (mins < 60) return mins + ' min ago';
  if (mins < 1440) return Math.floor(mins / 60) + 'h ago';
  if (mins < 10080) return Math.floor(mins / 1440) + 'd ago';
  return when(time);
}
export const LANGUAGES = { en:'English', zh:'Chinese', ja:'Japanese', ko:'Korean', es:'Spanish', fr:'French', de:'German', ru:'Russian', it:'Italian', pt:'Portuguese', ar:'Arabic', hi:'Hindi', vi:'Vietnamese', id:'Indonesian', th:'Thai', tr:'Turkish', uk:'Ukrainian', nl:'Dutch', pl:'Polish', he:'Hebrew', ms:'Malay', sv:'Swedish', fi:'Finnish', da:'Danish', no:'Norwegian', fa:'Persian', und:'Undetermined' };
export const languageName = code => LANGUAGES[code] || code || LANGUAGES.und;
export const shelves = ['Reading','Completed','On Hold','Dropped','Plan to Read'];
export function cleanUrl(value) {
  try {
    const url = new URL(String(value));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
export function imageUrl(value) {
  return /^\/(?:assets\/[a-z0-9.-]+|media\/[a-f0-9-]{36}\.webp)$/i.test(value ?? '') ? value : cleanUrl(value);
}
export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store' } });
}
export function redirect(path, headers = {}) {
  return new Response(null, { status:303, headers:{ Location:path,'Cache-Control':'no-store',...headers } });
}
export function requireValue(value, message) {
  if (!value) throw new AppError(message);
  return value;
}
export function equalSecret(a,b) {
  const x=String(a??''), y=String(b??'');
  let diff=x.length ^ y.length;
  for(let i=0;i<Math.max(x.length,y.length);i++) diff |= (x.charCodeAt(i)||0) ^ (y.charCodeAt(i)||0);
  return diff===0;
}
