// Small helpers shared by the dashboard's views.
import { useEffect, useState } from 'react';

export const CURRENCIES = { NGN: '₦', USD: '$', GBP: '£', EUR: '€' };
export const num = (s) => { const n = parseFloat(String(s ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
export const fmtNum = (n) => Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n, cur = 'NGN') => (CURRENCIES[cur] || '') + fmtNum(n);

// what a number box keeps as you type, so letters never get in
// amounts: digits, commas and one decimal point with up to 2 places ("350,000.50")
export const onlyAmount = (v) => {
  const [whole, ...rest] = String(v ?? '').replace(/[^\d.,]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').replace(/,/g, '').slice(0, 2)}` : whole;
};
// amounts with thousands commas as you type: "1500000" shows as "1,500,000"
export const withCommas = (v) => {
  const [whole, dec] = onlyAmount(v).replace(/,/g, '').split(/(?=\.)/);
  return (whole ? Number(whole).toLocaleString('en-NG') : '') + (dec ?? '');
};
// bank and account names: no digits
export const noDigits = (v) => String(v ?? '').replace(/\d+/g, '');
// account numbers: digits only
export const onlyDigits = (v) => String(v ?? '').replace(/\D+/g, '');

export const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
// a plain date (YYYY-MM-DD) shown as "8 Dec 2026", without shifting across time zones
export const fmtDay = (d) => {
  if (!d) return '';
  const dt = new Date(d + 'T12:00:00');
  return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
export const addDays = (day, n) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export function ago(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const s = (Date.now() - t) / 1000;
  if (s < 0) return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export const who = (email) => (email ? email.split('@')[0].replace(/^./, (c) => c.toUpperCase()) : '');
// Grapheme-safe initial (never splits emoji surrogate pairs into "")
export const initialOf = (text) => {
  const s = String(text || '').trim();
  if (!s) return '?';
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const first = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)][0]?.segment;
    return first ? first.toLocaleUpperCase() : '?';
  }
  return Array.from(s)[0]?.toLocaleUpperCase() || '?';
};
// a WhatsApp chat with this number (Nigerian numbers can start with 0), or '' if there isn't one
export const waLink = (phone) => {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  return d ? `https://wa.me/${d.startsWith('+') ? d.slice(1) : d.startsWith('0') ? `234${d.slice(1)}` : d}` : '';
};
export const badgeCount = (n) => (n > 99 ? '99+' : String(n));

// the open item, kept in ?id= so it can be linked from an email or shared
export function useUrlId() {
  const [id, setId] = useState(() => new URLSearchParams(window.location.search).get('id'));
  useEffect(() => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set('id', id); else u.searchParams.delete('id');
    window.history.replaceState(null, '', u);
  }, [id]);
  return [id, setId];
}

// a cell that starts like a formula would run when the file is opened in Excel, so it is marked as text
export const csvSafe = (v) => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
