import { useEffect, lazy, Suspense } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { showFullSite } from './config.js';
import { WIPPage } from './components/WIPpage.jsx';
import { coverThen } from './lib/transition.js';
import Home from './pages/Home.jsx';
import About from './pages/About.jsx';
import WhatWeDo from './pages/WhatWeDo.jsx';
import Work from './pages/Work.jsx';
import Contact from './pages/Contact.jsx';
import ForBrands from './pages/ForBrands.jsx';
import ForAgencies from './pages/ForAgencies.jsx';
import ForCreators from './pages/ForCreators.jsx';
import FormPage, { FormPreview, formSlug } from './pages/FormPage.jsx';
import CaseRevoo from './pages/CaseRevoo.jsx';
import CaseIndrive from './pages/CaseIndrive.jsx';
import CaseGoogle from './pages/CaseGoogle.jsx';
import CaseAdidas from './pages/CaseAdidas.jsx';
import Privacy from './pages/Privacy.jsx';
import Insights from './pages/Insights.jsx';
import News from './pages/News.jsx';
import NewsItem from './pages/NewsItem.jsx';
import Article from './pages/Article.jsx';
import Preview from './pages/Preview.jsx';
import Links from './pages/Links.jsx';

// The team dashboard loads separately, so visitors never download it.
const Team = lazy(() => import('./team/Team.jsx').catch((err) => {
  try {
    if (!sessionStorage.getItem('v-chunk-reload')) {
      sessionStorage.setItem('v-chunk-reload', '1');
      window.location.reload();
      return new Promise(() => {});
    }
  } catch { /* ignore */ }
  throw err;
}));

// The private page for campaign form answers, also loaded only when opened.
const ResponsesPage = lazy(() => import('./team/ResponsesPage.jsx'));

// Any click on an internal link (href starting with "/") plays the page-change animation,
// then moves to the new page without a full reload.
function useInternalLinks() {
  const navigate = useNavigate();
  useEffect(() => {
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href') || '';
      if (!href.startsWith('/')) return;
      const [to, hash] = href.split('#');
      e.preventDefault();
      if (to === window.location.pathname) {
        const el = hash && document.getElementById(hash);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      coverThen(() => navigate(href), hash);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [navigate]);
}

export default function App() {
  const location = useLocation();
  useInternalLinks();
  if (location.pathname === '/team') return <Suspense fallback={<div style={{ minHeight: '100dvh', background: '#171715' }} />}><Team /></Suspense>;
  if (location.pathname.replace(/\/$/, '') === '/responses') return <Suspense fallback={<div style={{ minHeight: '100dvh', background: '#171715' }} />}><ResponsesPage /></Suspense>;
  // the page in the social bios: always on, even while the rest of the site shows the holding page
  if (location.pathname.replace(/\/$/, '') === '/links') return <Links />;
  // the preview the form editor in /team shows in a frame
  if (location.pathname === '/forms/preview') return <FormPreview />;
  // campaign forms (like /13th-month) are always on too: they're shared in bios and messages
  const slug = formSlug(location.pathname);
  if (!showFullSite && slug) return <FormPage key={slug} slug={slug} fallback={<WIPPage />} />;
  if (!showFullSite && !location.pathname.startsWith('/insights/preview/')) return <WIPPage />;
  return (
    <>
      {/* page-change animation: the orange staircase */}
      <div className="pt" id="pt" aria-hidden="true">
        <span className="tk"><i /><i /><i /><i /></span>
      </div>
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="/what-we-do" element={<WhatWeDo />} />
        <Route path="/work" element={<Work />} />
        <Route path="/work/revoo" element={<CaseRevoo />} />
        <Route path="/work/indrive" element={<CaseIndrive />} />
        <Route path="/work/google" element={<CaseGoogle />} />
        <Route path="/work/adidas" element={<CaseAdidas />} />
        <Route path="/insights" element={<Insights />} />
        <Route path="/insights/preview/:token" element={<Preview />} />
        <Route path="/insights/:slug" element={<Article />} />
        <Route path="/news" element={<News />} />
        <Route path="/news/:slug" element={<NewsItem />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/for-brands" element={<ForBrands />} />
        <Route path="/for-agencies" element={<ForAgencies />} />
        <Route path="/for-creators" element={<ForCreators />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="*" element={slug ? <FormPage key={slug} slug={slug} fallback={<Home />} /> : <Home />} />
      </Routes>
    </>
  );
}
