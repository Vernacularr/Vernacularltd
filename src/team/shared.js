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

export const fmtDate = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// a plain date (YYYY-MM-DD) shown as "8 Dec 2026", without shifting across time zones
export const fmtDay = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
export const addDays = (day, n) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export const who = (email) => (email ? email.split('@')[0].replace(/^./, (c) => c.toUpperCase()) : '');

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
