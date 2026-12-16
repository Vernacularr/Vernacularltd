import { useState } from 'react';
import Links from './Links.jsx';
import Forms from './Forms.jsx';

// Content, Links: the links page from the social bios, and campaign forms like /13th-month.
export default function LinksArea({ api, menuButton }) {
  const [part, setPart] = useState(() => (new URLSearchParams(window.location.search).get('part') === 'forms' ? 'forms' : 'page'));
  const pick = (p) => {
    setPart(p);
    const u = new URL(window.location.href);
    if (p === 'forms') u.searchParams.set('part', 'forms'); else u.searchParams.delete('part');
    u.searchParams.delete('form'); u.searchParams.delete('tab');
    window.history.replaceState(null, '', u);
  };
  const switcher = (
    <div className="lk-part" role="tablist" aria-label="What to edit">
      <button type="button" role="tab" aria-selected={part === 'page'} className={part === 'page' ? 'on' : ''} onClick={() => pick('page')}>Link page</button>
      <button type="button" role="tab" aria-selected={part === 'forms'} className={part === 'forms' ? 'on' : ''} onClick={() => pick('forms')}>Forms</button>
    </div>
  );
  return part === 'forms'
    ? <Forms api={api} menuButton={menuButton} switcher={switcher} />
    : <Links api={api} menuButton={menuButton} switcher={switcher} />;
}
