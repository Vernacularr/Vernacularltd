import { useEffect, useLayoutEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArticleView, initArticle } from './Article.jsx';
import { NewsView } from './NewsItem.jsx';
import { renderArticle, summaryOf } from '../insights/render.js';
import { renderNews, newsSummary } from '../news/render.js';
import { isNews, nounOf, pathOf } from '../posts.js';
import { supabaseUrl, supabaseAnonKey } from '../config.js';

const STATUS = { draft: 'a draft', review: 'waiting for review', changes: 'being changed', approved: 'approved, not published yet' };

// The private preview of an article or news story: /insights/preview/<link>. Anyone with the link can read the
// latest draft, exactly as it will look live. Search engines are told not to list it.
// Inside the editor (/insights/preview/live in a frame) it shows whatever the editor sends it, as you type.
export default function Preview() {
  const { token } = useParams();
  const live = token === 'live' && window.parent !== window;
  const [item, setItem] = useState(null); // { slug, doc, status, live }
  const [err, setErr] = useState('');

  useEffect(() => {
    let m = document.querySelector('meta[name="robots"]');
    if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m); }
    m.content = 'noindex, nofollow';
    return () => m.remove();
  }, []);

  useEffect(() => {
    if (live) {
      const on = (e) => {
        if (e.origin !== window.location.origin || e.data?.type !== 'vn-preview') return;
        setItem({ slug: e.data.slug, doc: e.data.doc });
      };
      window.addEventListener('message', on);
      window.parent.postMessage({ type: 'vn-preview-ready' }, window.location.origin);
      return () => window.removeEventListener('message', on);
    }
    if (!/^[0-9a-f-]{36}$/i.test(token || '')) { setErr('This preview link is not complete. Copy it again from the dashboard.'); return undefined; }
    fetch(`${supabaseUrl}/rest/v1/rpc/article_preview`, {
      method: 'POST', headers: { apikey: supabaseAnonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((rows) => (rows[0] ? setItem(rows[0]) : setErr('This preview link no longer works. It may have been deleted.')))
      .catch(() => setErr("The preview couldn't load. Check your connection and refresh."));
    return undefined;
  }, [token, live]);

  // drafts change under the reader, so show everything at once rather than revealing it on scroll
  useLayoutEffect(() => { document.querySelectorAll('.rv').forEach((el) => el.classList.add('in')); });

  if (!item) {
    return (
      <main className="ni-preview-wait" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#171715', color: '#F2EEE3', font: '500 18px Outfit, sans-serif', padding: 24, textAlign: 'center' }}>
        {err || (live ? 'Start writing to see the preview.' : 'Loading the preview…')}
      </main>
    );
  }

  const banner = live ? null : (
    <div className="ni-preview-bar" role="note">
      <b>Preview</b>
      <span>{item.live ? `This is the latest draft. The live ${nounOf(item.doc)} is at ${pathOf(item.doc)}/${item.slug}.` : 'Only people with this link can see it.'} It's {item.live && item.status === 'approved' ? 'approved' : STATUS[item.status] || 'a draft'}.</span>
    </div>
  );
  if (isNews(item.doc)) {
    const s = newsSummary(item.doc, item.slug);
    return <NewsView s={{ ...s, seoTitle: `Preview: ${s.seoTitle}` }} html={renderNews(item.doc, item.slug)} banner={banner} />;
  }
  const a = { ...summaryOf(item.doc, item.slug), html: renderArticle(item.doc, item.slug) };
  a.title = `Preview: ${a.title}`;
  return <ArticleView a={a} banner={banner} init={initArticle} />;
}
