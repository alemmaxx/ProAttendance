// ProAttendance — jadual caruman berkanun Malaysia (KWSP, PERKESO, SIP, SKBBK)
// Dikemas kini Nov 2026. Kaedah ikut jadual rasmi:
//  • KWSP (Jadual Ketiga): gaji ≤ RM5,000 julat RM20, RM5,000–RM20,000 julat RM100;
//    caruman = kadar × had atas julat, dibundarkan NAIK ke ringgit. > RM20,000: kadar × gaji (bundar naik).
//    Contoh rasmi: RM6,250 → majikan RM756, pekerja RM693.
//  • PERKESO / SIP / SKBBK: julat RM100 (julat kecil di bawah RM300), siling RM6,000;
//    caruman = kadar × titik tengah julat, dibundarkan ke 5 sen terdekat.
//    Contoh rasmi: RM2,900.01–3,000 → majikan 51.65, pekerja 14.75, SKBBK 22.15, Kategori 2 majikan 36.90.

import { L } from './ui.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const to5sen = (x) => Math.round(x * 20 + 1e-7) / 20;
const ceilRM = (x) => Math.ceil(x - 1e-7);

// Umur pada akhir bulan gaji
export function ageAt(dob, period) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m] = String(period || '').split('-').map(Number);
  if (!y) return null;
  const [by, bm] = dob.split('-').map(Number);
  return y - by - (m < bm ? 1 : 0);
}

// Kadar boleh diubah oleh finance (Tetapan Kewangan) bila kerajaan menukar kadar
export const STAT_RATES = {
  epfEe: 11, epfErLow: 13, epfErHigh: 12, epfErLimit: 5000, epfFgnEe: 2, epfFgnEr: 2, epf60Ee: 0, epf60Er: 4,
  socsoEe: 0.5, socsoEr: 1.75, socsoEr2: 1.25, socsoCeil: 6000, eisEe: 0.2, eisEr: 0.2, skbbk: ''
};
const RT = (r) => ({ ...STAT_RATES, ...(r || {}) });
const pct = (v) => Number(v || 0) / 100;

// ---------- KWSP ----------
function epfBand(w) {
  if (w <= 10) return 0;
  if (w <= 5000) return Math.ceil(w / 20) * 20;
  if (w <= 20000) return Math.ceil(w / 100) * 100;
  return w;
}
export function epf(wage, { nationality = 'citizen', age = null, rates = null } = {}) {
  const R = RT(rates);
  const w = Math.max(0, Number(wage) || 0);
  if (w <= 10) return { ee: 0, er: 0, note: '' };
  if (nationality === 'foreign') return { ee: ceilRM(w * pct(R.epfFgnEe)), er: ceilRM(w * pct(R.epfFgnEr)), note: L(`Asing ${R.epfFgnEe}% + ${R.epfFgnEr}%`, `Foreign ${R.epfFgnEe}% + ${R.epfFgnEr}%`) };
  const U = epfBand(w), over60 = age != null && age >= 60, low = w <= Number(R.epfErLimit || 5000);
  let eeR, erR, note;
  if (!over60) { eeR = pct(R.epfEe); erR = pct(low ? R.epfErLow : R.epfErHigh); note = ''; }
  else if (nationality === 'pr') { eeR = pct(R.epfEe) / 2; erR = pct(low ? R.epfErLow : R.epfErHigh) / 2; note = L('PR ≥60', 'PR ≥60'); }
  else { eeR = pct(R.epf60Ee); erR = pct(R.epf60Er); note = L('≥60 tahun', 'age ≥60'); }
  return { ee: eeR ? ceilRM(U * eeR) : 0, er: ceilRM(U * erR), note };
}

// ---------- PERKESO / SIP / SKBBK (titik tengah julat) ----------
const LOW = [[0, 30], [30, 50], [50, 70], [70, 100], [100, 140], [140, 200], [200, 300]];
export const SOCSO_CEIL = 6000;
function midpoint(wage, ceil = SOCSO_CEIL) {
  const w = Math.min(Math.max(0, Number(wage) || 0), Number(ceil) || SOCSO_CEIL);
  if (w <= 0) return 0;
  const lo = LOW.find(([a, b]) => w > a && w <= b);
  if (lo) return (lo[0] + lo[1]) / 2;
  const hi = Math.ceil(w / 100) * 100;
  return hi - 50;
}
export const skbbkRate = (period) => (period >= '2031-06' ? 0.0125 : period >= '2028-06' ? 0.01 : period >= '2026-06' ? 0.0075 : 0);

export function socso(wage, { nationality = 'citizen', age = null, cat2 = false, skbbk = true, period = '', rates = null } = {}) {
  const R = RT(rates);
  const mp = midpoint(wage, R.socsoCeil);
  if (!mp) return { ee: 0, er: 0, skbbk: 0, cat: 0 };
  const second = cat2 || (age != null && age >= 60);
  const er = to5sen(mp * pct(second ? R.socsoEr2 : R.socsoEr));
  const ee = second ? 0 : to5sen(mp * pct(R.socsoEe));
  const skR = R.skbbk !== '' && R.skbbk != null ? pct(R.skbbk) : skbbkRate(period || '9999');
  const sk = (nationality === 'foreign' || skbbk !== false) ? to5sen(mp * skR) : 0;
  return { ee: r2(ee), er: r2(er), skbbk: r2(sk), cat: second ? 2 : 1 };
}
export function eis(wage, { nationality = 'citizen', age = null, rates = null } = {}) {
  const R = RT(rates);
  if (nationality === 'foreign' || (age != null && age >= 60)) return { ee: 0, er: 0 };
  const mp = midpoint(wage, R.socsoCeil);
  return { ee: r2(to5sen(mp * pct(R.eisEe))), er: r2(to5sen(mp * pct(R.eisEr))) };
}
