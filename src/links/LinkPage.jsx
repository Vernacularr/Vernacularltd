import './links.css';

// The links page (vernacularltd.com/links), drawn from the content a manager publishes in /team.
// The same component draws the live page and the preview beside the editor.

const ICON = {
  width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
};

// every profile a manager can add, in the order they're offered
export const SOCIALS = {
  instagram: { label: 'Instagram', icon: <><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.3" cy="6.7" r=".6" fill="currentColor" /></> },
  tiktok: { label: 'TikTok', icon: <><path d="M14 3v11.2a3.8 3.8 0 1 1-3.8-3.8" /><path d="M14 3c.4 2.7 2.3 4.6 5 4.9" /></> },
  x: { label: 'X', icon: <><path d="M4 4l16 16" /><path d="M20 4L4 20" /></> },
  youtube: { label: 'YouTube', icon: <><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="M10.5 9.5v5l4-2.5z" fill="currentColor" /></> },
  linkedin: { label: 'LinkedIn', icon: <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M8 10.5V17" /><circle cx="8" cy="7.2" r=".6" fill="currentColor" /><path d="M12 17v-6.5" /><path d="M12 13.2c0-1.6 1.1-2.7 2.5-2.7s2.5 1 2.5 2.7V17" /></> },
  facebook: { label: 'Facebook', icon: <><path d="M14.5 21v-7.5H17l.5-3h-3V8.8c0-.9.3-1.5 1.6-1.5h1.5V4.6A19 19 0 0 0 15.4 4.5c-2.2 0-3.7 1.3-3.7 3.8v2.2H9.3v3h2.4V21" /></> },
  whatsapp: { label: 'WhatsApp', icon: <><path d="M4 20l1.3-3.9A8 8 0 1 1 8 18.8z" /><path d="M9 9.2c.2 2.6 2.5 5 5.4 5.6l1.1-1.3-1.8-.9-.8.8c-1-.4-2-1.4-2.4-2.4l.8-.8-.9-1.8z" /></> },
  website: { label: 'Website', icon: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" /></> },
  email: { label: 'Email', icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6l8.5 7 8.5-7" /></> },
};

// only web addresses, email, phone and pages on the site ever become links
export function safeUrl(u) {
  const s = String(u || '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(s) || /^mailto:[^\s]+$/i.test(s) || /^tel:[+0-9 ()-]+$/i.test(s) || /^\/[^\s]*$/.test(s)) return s;
  return null;
}

// each audience keeps the colour it has across vernacularltd.com: brands orange, agencies cyan, creators purple.
// A link to one of their pages takes that colour; any other link takes the next of the rest.
export const COLOURS = { orange: 'Orange (brands)', cyan: 'Cyan (agencies)', purple: 'Purple (creators)', yellow: 'Yellow', green: 'Green' };
const OTHERS = ['yellow', 'green'];
export function audienceColour(url) {
  const path = String(url || '').replace(/^https?:\/\/(www\.)?vernacularltd\.com/i, '');
  if (/^\/for-brands\b/.test(path)) return 'orange';
  if (/^\/for-agencies\b/.test(path)) return 'cyan';
  if (/^\/for-creators\b/.test(path)) return 'purple';
  return null;
}

export default function LinkPage({ doc, preview = false, onTap }) {
  const d = doc || {};
  const socials = (d.socials || []).filter((s) => SOCIALS[s.kind] && safeUrl(s.url));
  let n = 0;
  const all = d.items || [];
  // what keeps an item off the live page, or '' when it's ready to show
  const ready = (it) => it.type === 'link' && !it.hidden && safeUrl(it.url) && (it.title || '').trim();
  const why = (it, i) => {
    if (it.type === 'heading') {
      if (!(it.title || '').trim()) return 'Type the heading';
      let j = i + 1;
      while (j < all.length && all[j].type !== 'heading') { if (ready(all[j])) return ''; j++; }
      return 'Shows once a finished link sits under it';
    }
    if (it.hidden) return 'Hidden';
    if (!(it.title || '').trim() && !String(it.url || '').trim()) return 'Add the text and where it goes';
    if (!(it.title || '').trim()) return 'Add the text';
    if (!safeUrl(it.url)) return String(it.url || '').trim() ? 'Needs a full address, like https://…' : 'Add where it goes';
    return '';
  };
  // the live page shows only what's ready; the editor's preview also shows the rest, greyed out, with what's missing
  const shown = all.map((it, i) => ({ it, missing: why(it, i) })).filter((x) => preview || !x.missing);

  return (
    <div className={`lk${preview ? ' lk-preview' : ''}`}>
      <div className="lk-steps" aria-hidden="true"><i /><i /><i /><i /></div>
      <div className="lk-in">
        <header className="lk-top">
          <a href="/" className="lk-mark" aria-label="Vernacular, go to the website" tabIndex={preview ? -1 : undefined}><span /></a>
          {d.bio && <p className="lk-bio">{d.bio}</p>}
          {socials.length > 0 && (
            <ul className="lk-socials" aria-label="Vernacular on social media">
              {socials.map((s, i) => (
                <li key={i}>
                  <a href={safeUrl(s.url)} aria-label={SOCIALS[s.kind].label} title={SOCIALS[s.kind].label} rel="noopener" tabIndex={preview ? -1 : undefined} onClick={() => onTap?.(`social:${s.kind}`)}>
                    <svg {...ICON}>{SOCIALS[s.kind].icon}</svg>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </header>

        <nav className="lk-list" aria-label="Links">
          {shown.map(({ it, missing }) => {
            if (it.type === 'heading') {
              return (
                <h2 key={it.id} className={`lk-h${missing ? ' lk-ghost' : ''}`}>
                  {(it.title || '').trim() || 'Heading'}
                  {missing && <small className="lk-why">{missing}</small>}
                </h2>
              );
            }
            const c = (COLOURS[it.colour] && it.colour) || audienceColour(it.url) || (it.featured ? 'orange' : OTHERS[missing ? n % OTHERS.length : n++ % OTHERS.length]);
            const Tag = missing ? 'div' : 'a';
            return (
              <Tag key={it.id} className={`lk-link c-${c}${it.featured ? ' feat' : ''}${missing ? ' lk-ghost' : ''}`}
                {...(missing ? {} : { href: safeUrl(it.url), rel: 'noopener', tabIndex: preview ? -1 : undefined, onClick: () => onTap?.(it.id) })}>
                <span className="lk-t">
                  <b>{(it.title || '').trim() || 'Untitled link'}</b>
                  {it.note && <span>{it.note}</span>}
                  {missing && <small className="lk-why">Not on the page: {missing.charAt(0).toLowerCase() + missing.slice(1)}</small>}
                </span>
                <i className="lk-sq" aria-hidden="true" />
              </Tag>
            );
          })}
          {!shown.length && <p className="lk-empty">{preview ? 'Add a link to see it here.' : 'Links are on their way.'}</p>}
        </nav>

        <footer className="lk-foot"><a href="/" tabIndex={preview ? -1 : undefined}>vernacularltd.com</a></footer>
      </div>
    </div>
  );
}
