import { useParams } from 'react-router-dom';
import Page from '../components/Page.jsx';
import InsightRows from '../components/InsightRows.jsx';
import initSite from '../effects/site.js';
import Insights from './Insights.jsx';
import { ARTICLES, cover } from '../insights/index.js';

const SITE = 'https://www.vernacularltd.com';

// Copy-link button, the "In this piece" list that follows your place, and the reading bar.
function initArticle() {
  initSite();
  const toast = document.querySelector('.ni-toast');
  let tt = 0;
  const say = (m) => { toast.textContent = m; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 2200); };
  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => {
    const url = SITE + window.location.pathname;
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => say('Link copied'), () => say('Copy is blocked here. Select the address instead.'));
    else say('Copy is blocked here. Select the address instead.');
  }));
  const toc = document.querySelector('.ni-toc');
  const body = document.querySelector('.ni-body');
  if (!toc || !body) return;
  const links = [...toc.querySelectorAll('a')];
  const secs = links.map((a) => document.querySelector(a.getAttribute('href')));
  const prog = toc.querySelector('.ni-prog i');
  links.forEach((a, i) => a.addEventListener('click', (e) => { e.preventDefault(); secs[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  let raf = 0;
  const spy = () => {
    raf = 0;
    const mid = window.innerHeight * 0.3;
    let on = -1;
    secs.forEach((s, i) => { if (s && s.getBoundingClientRect().top <= mid) on = i; });
    links.forEach((a, i) => a.classList.toggle('on', i === on));
    const b = body.getBoundingClientRect();
    prog?.style.setProperty('--p', Math.min(1, Math.max(0, (window.innerHeight * 0.5 - b.top) / b.height)).toFixed(3));
  };
  window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(spy); }, { passive: true });
  spy();
}

export default function Article() {
  const { slug } = useParams();
  const a = ARTICLES.find((x) => x.slug === slug);
  if (!a) return <Insights />;
  const url = `${SITE}/insights/${a.slug}`;
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Article', headline: a.headline, description: a.description, datePublished: a.date, dateModified: a.date, image: SITE + cover(a),
        author: { '@type': 'Person', name: a.author.name, jobTitle: a.author.role, worksFor: { '@id': `${SITE}/#org` } },
        publisher: { '@id': `${SITE}/#org` }, mainEntityOfPage: url },
      { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'Vernacular', url: SITE },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Insights', item: `${SITE}/insights` },
        { '@type': 'ListItem', position: 2, name: a.headline, item: url },
      ] },
    ],
  };
  const others = ARTICLES.filter((x) => x.slug !== a.slug);

  return (
    <Page path="/insights" title={a.title} description={a.description} bodyClass="pg" sheet="insights" init={initArticle}>
      <main id="main" className="ni">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
        <article dangerouslySetInnerHTML={{ __html: a.html }} />
        {others.length > 0 && (
          <section className="dark" style={{ paddingBlock: 'clamp(72px,9vw,120px)' }} aria-labelledby="ar-more">
            <div className="inner">
              <h2 className="ni-sec-h" id="ar-more" style={{ marginBottom: 28 }}>Keep reading</h2>
              <InsightRows articles={others} />
            </div>
          </section>
        )}
        <div className="seam" data-to="orange" style={{ background: 'var(--black) var(--tex-dark)' }} aria-hidden="true" />
      </main>
      <div className="ni-toast" role="status" aria-live="polite" />
    </Page>
  );
}
