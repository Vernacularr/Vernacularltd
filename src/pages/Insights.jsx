import { useState } from 'react';
import Page from '../components/Page.jsx';
import InsightRows from '../components/InsightRows.jsx';
import initSite from '../effects/site.js';
import { ARTICLES, AUDIENCES, cover, audienceName } from '../insights/index.js';

export default function Insights() {
  const [aud, setAud] = useState('all');
  const featured = ARTICLES[0];
  const shown = aud === 'all' ? ARTICLES : ARTICLES.filter((a) => a.audience === aud);
  const count = (k) => ARTICLES.filter((a) => a.audience === k).length;

  return (
    <Page
      path="/insights"
      title="Insights · Vernacular"
      description="Points of view, playbooks and numbers for brands, agencies and creators."
      bodyClass="pg"
      sheet="insights"
      init={initSite}
    >
    <main id="main" className="ni">
      <section className="pg-hero dark" aria-labelledby="in-h">
        <div className="lfield " data-field="" style={{ '--c': '#F7561B' }} aria-hidden="true" />
        <div className="inner">
          <span className="eyebrow mk rv" data-anchor="">INSIGHTS</span>
          <div className="hero-grid">
            <h1 className="pg-h1 rv" id="in-h">Straight talk on attention that turns into belief.</h1>
            <p className="pg-lead rv">Points of view, playbooks and numbers for brands, agencies and creators.</p>
          </div>
          <div className="ni-asked rv" aria-label="Questions we've answered lately">
            <p>Questions we've answered lately</p>
            {ARTICLES.map((a) => (
              <a key={a.slug} className="ni-qb" data-aud={a.audience} href={`/insights/${a.slug}`}>{a.question}</a>
            ))}
          </div>
        </div>
      </section>

      <section className="dark" style={{ paddingBottom: 'clamp(80px,10vw,130px)' }} aria-label="Articles">
        <div className="inner">
          {featured && <a className="ni-feat rv" data-aud={featured.audience} href={`/insights/${featured.slug}`}>
            <div className="ni-art"><img src={cover(featured)} alt={featured.coverAlt} /></div>
            <div className="ni-feat-txt">
              <span className="ni-tag">{audienceName(featured.audience)}</span>
              <p className="ni-meta"><b>Latest</b>, {featured.kind}, {featured.minutes} min read</p>
              <h2>{featured.headline}</h2>
              <span className="btn btn-line">Read the piece <i aria-hidden="true">→</i></span>
            </div>
          </a>}

          <div className="ni-listhead">
            <h2>Everything we've written</h2>
            <div className="ni-pills" role="group" aria-label="Filter by audience">
              <button type="button" className="ni-pill" aria-pressed={aud === 'all'} onClick={() => setAud('all')}>
                All <small>{ARTICLES.length}</small>
              </button>
              {AUDIENCES.map(([k, label]) => (
                <button key={k} type="button" className="ni-pill" data-aud={k} aria-pressed={aud === k} onClick={() => setAud(k)}>
                  <span className="ni-dot" aria-hidden="true" />{label} <small>{count(k)}</small>
                </button>
              ))}
            </div>
          </div>
          <InsightRows articles={shown} />
          {!shown.length && (
            <div className="ni-empty">
              <span>Nothing for this audience yet.</span>
              <button className="btn btn-line ni-sm" type="button" onClick={() => setAud('all')}>Show all articles</button>
            </div>
          )}
        </div>
      </section>
      <div className="seam" data-to="orange" style={{ background: 'var(--black) var(--tex-dark)' }} aria-hidden="true" />
    </main>
    </Page>
  );
}
