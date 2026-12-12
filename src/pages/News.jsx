import { useState } from 'react';
import Page from '../components/Page.jsx';
import initSite from '../effects/site.js';
import { NEWS } from '../news/index.js';
import { TYPES, TYPE_PLURAL, PRESS, longDate, dayOf, monthYear } from '../news/render.js';

// copy buttons ([data-copy] = text to copy, or "url" for this page) with a short confirmation
export function initNews() {
  initSite();
  const toast = document.querySelector('.ni-toast');
  let tt = 0;
  const say = (m) => { if (!toast) return; toast.textContent = m; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 2200); };
  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => {
    const text = b.dataset.copy === 'url' ? `https://www.vernacularltd.com${window.location.pathname}` : b.dataset.copy;
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => say(b.dataset.msg || 'Copied'), () => say('Copy is blocked here. Select the text instead.'));
    else say('Copy is blocked here. Select the text instead.');
  }));
}

// the list, grouped by year
export function NewsRows({ items }) {
  let year = '';
  return items.map((s) => {
    const y = s.date.slice(0, 4);
    const head = y !== year ? <p key={`y${y}`} className="ni-yr" aria-hidden="true">{(year = y)}</p> : null;
    return [head,
      <a key={s.slug} className="ni-n" data-type={s.type} href={`/news/${s.slug}`}>
        <time dateTime={s.date}><b>{dayOf(s.date)}</b><span>{monthYear(s.date)}</span></time>
        <span className="ni-tag">{TYPES[s.type]}</span>
        <h3>{s.headline}</h3>
        <p>{s.summary}</p>
        <span className="ni-arr" aria-hidden="true">→</span>
      </a>];
  });
}

export default function News() {
  const [type, setType] = useState('all');
  const lead = NEWS[0];
  const types = Object.keys(TYPES).filter((k) => NEWS.some((s) => s.type === k));
  const shown = type === 'all' ? NEWS : NEWS.filter((s) => s.type === type);
  const art = lead?.cover;

  return (
    <Page
      path="/news"
      title="News · Vernacular"
      description="Announcements from Vernacular: the launches we've led, the work we've signed and the results it delivered."
      bodyClass="pg"
      sheet="insights"
      init={initNews}
    >
      <main id="main" className="ni">
        <section className="pg-hero dark" aria-labelledby="nw-h">
          <div className="lfield " data-field="" style={{ '--c': '#FFC21C' }} aria-hidden="true" />
          <div className="inner">
            <span className="eyebrow mk rv" data-anchor="">NEWS</span>
            <div className="hero-grid">
              <h1 className="pg-h1 rv" id="nw-h">What we're launching, winning and building.</h1>
              <p className="pg-lead rv">Announcements from Vernacular, the launches we've led, the work we've signed and the results it delivered.</p>
            </div>
          </div>
        </section>

        <section className="dark" style={{ paddingBottom: 'clamp(80px,10vw,130px)' }} aria-label="All news">
          <div className="inner">
            {lead && (
              <a className="ni-lead rv" data-type={lead.type} href={`/news/${lead.slug}`}>
                <div className="ni-lead-txt">
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="ni-tag">{TYPES[lead.type]}</span>
                    <span className="ni-meta"><time dateTime={lead.date}>{longDate(lead.date)}</time>, latest</span>
                  </div>
                  <h2>{lead.headline}</h2>
                  <p>{lead.summary}</p>
                  <span className="btn btn-line">Read the story <i aria-hidden="true">→</i></span>
                </div>
                <div className="ni-art"><img src={art.src} width={art.w} height={art.h} alt={art.alt} fetchPriority="high" /></div>
              </a>
            )}

            <div className="ni-wrap">
              <div>
                <div className="ni-listhead" style={{ marginTop: 0, marginBottom: 12 }}>
                  <h2>All news</h2>
                  {types.length > 1 && (
                    <div className="ni-pills" role="group" aria-label="Filter by type">
                      <button type="button" className="ni-pill" aria-pressed={type === 'all'} onClick={() => setType('all')}>All <small>{NEWS.length}</small></button>
                      {types.map((k) => (
                        <button key={k} type="button" className="ni-pill" data-type={k} aria-pressed={type === k} onClick={() => setType(k)}>
                          <span className="ni-dot" aria-hidden="true" />{TYPE_PLURAL[k]} <small>{NEWS.filter((s) => s.type === k).length}</small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {NEWS.length ? <div><NewsRows items={shown} /></div> : <div className="ni-empty"><span>No news yet. Check back soon.</span></div>}
              </div>

              <aside className="ni-side" aria-label="For press">
                <div className="ni-box">
                  <h3>Writing about us?</h3>
                  <p>Our short description, ready to paste.</p>
                  <div className="ni-kit">
                    <button type="button" data-copy={PRESS.boilerplate} data-msg="Description copied"><span>About Vernacular</span><span>Copy</span></button>
                  </div>
                </div>
                <div className="ni-box">
                  <h3>Media contact</h3>
                  <p>For interviews, quotes and pictures:<br /><a href={`mailto:${PRESS.email}`}>{PRESS.email}</a></p>
                  <button className="btn btn-cream" type="button" data-copy={PRESS.email} data-msg="Email address copied">Copy email address</button>
                </div>
              </aside>
            </div>
          </div>
        </section>
        <div className="seam" data-to="orange" style={{ background: 'var(--black) var(--tex-dark)' }} aria-hidden="true" />
      </main>
      <div className="ni-toast" role="status" aria-live="polite" />
    </Page>
  );
}
