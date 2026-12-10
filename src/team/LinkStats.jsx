import { useEffect, useMemo, useState } from 'react';

// Content, Links, Stats: how the links page is doing. Views, unique visitors, clicks, click rate,
// a day-by-day chart, clicks per link, and where visitors come from. Days are Lagos days.

const RANGES = [[7, '7 days'], [28, '28 days'], [90, '90 days'], [null, 'All time']];
const VIEWS_C = '#035BE0'; // Electric Blue
const CLICKS_C = '#F75115'; // Orange
const lagosDay = (t = Date.now()) => new Date(t + 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const fmt = (n) => Number(n || 0).toLocaleString('en-GB');
const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toLocaleString('en-GB')}%` : '–');
const dayLabel = (d, long) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' });
let regions;
const countryName = (code) => {
  if (!code) return 'Unknown';
  try { regions ||= new Intl.DisplayNames(['en'], { type: 'region' }); return regions.of(code) || code; } catch { return code; }
};

export default function LinkStats({ api }) {
  const [days, setDays] = useState(28);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let on = true;
    setErr('');
    api.links.stats(days).then((d) => on && setData({ ...d, range: days }))
      .catch((e) => on && setErr(`The stats couldn't load: ${e.message}`));
    return () => { on = false; };
  }, [api, days]);

  // every day in the range, including the quiet ones
  const series = useMemo(() => {
    if (!data) return [];
    const today = lagosDay();
    const first = data.days?.[0]?.day;
    const start = data.range ? addDays(today, -(data.range - 1)) : (first || today);
    const by = Object.fromEntries((data.days || []).map((x) => [x.day, x]));
    const out = [];
    for (let d = start; d <= today; d = addDays(d, 1)) out.push({ day: d, views: by[d]?.views || 0, clicks: by[d]?.clicks || 0 });
    return out;
  }, [data]);

  return (
    <div className="ls">
      <div className="ls-ranges" role="group" aria-label="Period">
        {RANGES.map(([n, label]) => (
          <button key={label} type="button" className={days === n ? 'on' : ''} aria-pressed={days === n} onClick={() => setDays(n)}>{label}</button>
        ))}
      </div>

      {err && <p className="tm-error" role="alert">{err}</p>}
      {!data && !err && <p className="tm-empty">Counting…</p>}
      {data && data.range !== days && !err && <p className="ls-loading" aria-live="polite">Updating…</p>}

      {data && (
        <>
          <dl className="ls-totals">
            <div><dt>Views</dt><dd>{fmt(data.views)}</dd></div>
            <div><dt>Unique visitors</dt><dd>{fmt(data.visitors)}</dd></div>
            <div><dt>Clicks</dt><dd>{fmt(data.clicks)}</dd></div>
            <div><dt>Click rate</dt><dd>{pct(data.clicks, data.views)}</dd><small>Clicks for every 100 views</small></div>
          </dl>

          {!data.views && !data.clicks ? (
            <div className="tm-empty ls-empty">
              <p>No visits in this period yet.</p>
              <p>Views and clicks show here as soon as people open vernacularltd.com/links.</p>
            </div>
          ) : (
            <>
              <section className="ls-sec">
                <h2>Views and clicks per day</h2>
                <DayChart series={series} />
              </section>

              <section className="ls-sec">
                <h2>Clicks by link</h2>
                <Breakdown rows={(data.links || []).map((l) => ({ key: l.id, name: l.title || 'Untitled link', sub: l.url, n: l.clicks }))}
                  total={data.clicks} color={CLICKS_C} unit="clicks" extra={(r) => pct(r.n, data.views)} extraLabel="Click rate" empty="No clicks in this period." />
              </section>

              <div className="ls-trio">
                <section className="ls-sec">
                  <h2>Where visitors came from</h2>
                  <Breakdown rows={(data.sources || []).map((s) => ({ key: s.name, name: s.name, n: s.n }))} total={data.views} color={VIEWS_C} unit="views" />
                </section>
                <section className="ls-sec">
                  <h2>Countries</h2>
                  <Breakdown rows={(data.countries || []).map((s) => ({ key: s.name || '-', name: countryName(s.name), n: s.n }))} total={data.views} color={VIEWS_C} unit="views" />
                </section>
                <section className="ls-sec">
                  <h2>Devices</h2>
                  <Breakdown rows={(data.devices || []).map((s) => ({ key: s.name, name: s.name, n: s.n }))} total={data.views} color={VIEWS_C} unit="views" />
                </section>
              </div>
            </>
          )}

          <p className="ls-tip">
            To tell the apps apart exactly, end each bio link with its own label, for example
            {' '}<code>vernacularltd.com/links?src=ig</code>, <code>?src=tiktok</code> or <code>?src=x</code>.
            Without one, the app's own browser is used to work it out. Visitors are counted once a day; no addresses are kept.
          </p>
        </>
      )}
    </div>
  );
}

// a list of names with a count, a share and a thin bar; the biggest first
function Breakdown({ rows, total, color, unit, extra, extraLabel, empty = 'Nothing in this period.' }) {
  if (!rows.length) return <p className="ls-none">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.n), 1);
  return (
    <table className="ls-table">
      <thead>
        <tr><th scope="col">Name</th><th scope="col" className="num">{unit === 'clicks' ? 'Clicks' : 'Views'}</th><th scope="col" className="num">Share</th>{extra && <th scope="col" className="num">{extraLabel}</th>}</tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td>
              <span className="ls-name">{r.name}</span>
              {r.sub && <span className="ls-sub">{r.sub.replace(/^https?:\/\/(www\.)?/, '')}</span>}
              <span className="ls-bar" aria-hidden="true"><i style={{ width: `${(r.n / max) * 100}%`, background: color }} /></span>
            </td>
            <td className="num">{fmt(r.n)}</td>
            <td className="num">{pct(r.n, total)}</td>
            {extra && <td className="num">{extra(r)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// views (blue) and clicks (orange) on one count axis, with a crosshair and tooltip
function DayChart({ series }) {
  const [hover, setHover] = useState(null);
  const W = 800, H = 220, L = 40, R = 64, T = 12, B = 28;
  const n = series.length;
  const top = Math.max(4, ...series.map((d) => Math.max(d.views, d.clicks)));
  const step = niceStep(top);
  const yMax = Math.ceil(top / step) * step;
  const x = (i) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v) => T + (H - T - B) * (1 - v / yMax);
  const path = (k) => series.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join('');
  const ticks = [];
  for (let v = 0; v <= yMax; v += step) ticks.push(v);
  const every = Math.max(1, Math.ceil(n / 7));
  const last = series[n - 1];
  const onMove = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = n <= 1 ? 0 : Math.round(((px - L) / (W - L - R)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const h = hover != null ? series[hover] : null;
  // end labels sit apart even when the two lines finish close together
  let vy = y(last.views), cy = y(last.clicks);
  if (Math.abs(vy - cy) < 14) { if (vy <= cy) { vy -= 7; cy += 7; } else { vy += 7; cy -= 7; } }

  return (
    <div className="ls-chart">
      <div className="ls-legend">
        <span><i style={{ background: VIEWS_C }} />Views</span>
        <span><i style={{ background: CLICKS_C }} />Clicks</span>
      </div>
      <div className="ls-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Views and clicks per day, ${dayLabel(series[0].day)} to ${dayLabel(last.day)}`}
          onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v ? 'ls-grid' : 'ls-base'} />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" className="ls-axis">{fmt(v)}</text>
            </g>
          ))}
          {series.map((d, i) => (i % every === 0 || i === n - 1) && (
            <text key={d.day} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="ls-axis">{dayLabel(d.day)}</text>
          ))}
          {h && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="ls-cross" />}
          <path d={path('views')} fill="none" stroke={VIEWS_C} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <path d={path('clicks')} fill="none" stroke={CLICKS_C} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {n <= 1 && <><circle cx={x(0)} cy={y(last.views)} r="4" fill={VIEWS_C} /><circle cx={x(0)} cy={y(last.clicks)} r="4" fill={CLICKS_C} /></>}
          {h && <><circle cx={x(hover)} cy={y(h.views)} r="4.5" fill={VIEWS_C} stroke="#fff" strokeWidth="2" /><circle cx={x(hover)} cy={y(h.clicks)} r="4.5" fill={CLICKS_C} stroke="#fff" strokeWidth="2" /></>}
          <text x={W - R + 8} y={vy + 4} className="ls-end">{fmt(last.views)} views</text>
          <text x={W - R + 8} y={cy + 4} className="ls-end">{fmt(last.clicks)} clicks</text>
        </svg>
        {h && (
          <div className="ls-tipbox" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > n / 2 ? 'calc(-100% - 12px)' : '12px'})` }} role="status">
            <b>{dayLabel(h.day, true)}</b>
            <span><i style={{ background: VIEWS_C }} />{fmt(h.views)} views</span>
            <span><i style={{ background: CLICKS_C }} />{fmt(h.clicks)} clicks</span>
          </div>
        )}
      </div>
      <details className="ls-asTable">
        <summary>Show as a table</summary>
        <table className="ls-table">
          <thead><tr><th scope="col">Day</th><th scope="col" className="num">Views</th><th scope="col" className="num">Clicks</th></tr></thead>
          <tbody>{[...series].reverse().map((d) => <tr key={d.day}><td>{dayLabel(d.day, true)}</td><td className="num">{fmt(d.views)}</td><td className="num">{fmt(d.clicks)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

function niceStep(max) {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) || p * 10;
}
