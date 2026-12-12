import { useParams } from 'react-router-dom';
import Page from '../components/Page.jsx';
import News, { NewsRows, initNews } from './News.jsx';
import { NEWS } from '../news/index.js';
import { renderNews } from '../news/render.js';

export default function NewsItem() {
  const { slug } = useParams();
  const i = NEWS.findIndex((s) => s.slug === slug);
  if (i < 0) return <News />;
  const s = NEWS[i];
  return <NewsView s={s} html={renderNews(s.doc, s.slug, { prev: NEWS[i + 1] || null })} others={NEWS.filter((x) => x.slug !== s.slug)} />;
}

// the story page; the private preview (pages/Preview.jsx) uses it too, with a note on top
export function NewsView({ s, html, others = [], banner = null }) {
  return (
    <Page path="/news" title={`${s.seoTitle} · Vernacular`} description={s.description} bodyClass="pg" sheet="insights" init={initNews}>
      <main id="main" className="ni">
        {banner}
        <article dangerouslySetInnerHTML={{ __html: html }} />
        {others.length > 0 && (
          <section className="dark" style={{ paddingBlock: 'clamp(72px,9vw,120px)' }} aria-labelledby="mn-h">
            <div className="inner">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 20, flexWrap: 'wrap', marginBottom: 28 }}>
                <h2 className="ni-sec-h" id="mn-h">More news</h2>
                <a className="btn btn-line" href="/news">All news <i aria-hidden="true">→</i></a>
              </div>
              <div><NewsRows items={others.slice(0, 3)} /></div>
            </div>
          </section>
        )}
        <div className="seam" data-to="orange" style={{ background: 'var(--black) var(--tex-dark)' }} aria-hidden="true" />
      </main>
      <div className="ni-toast" role="status" aria-live="polite" />
    </Page>
  );
}
