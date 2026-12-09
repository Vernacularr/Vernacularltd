import { useState } from 'react';
import { cover, audienceName, fmtShort } from '../insights/index.js';

// The Insights list: a title per row; with a mouse, the row under the pointer opens to show
// the summary and picture. On touch screens every row shows its summary.
export default function InsightRows({ articles }) {
  const [open, setOpen] = useState(null);
  return (
    <div className="ni-rows" onMouseLeave={() => setOpen(null)}>
      {articles.map((a) => (
        <a key={a.slug} className={`ni-row${open === a.slug ? ' open' : ''}`} data-aud={a.audience} href={`/insights/${a.slug}`}
          onMouseEnter={() => setOpen(a.slug)} onFocus={() => setOpen(a.slug)}>
          <h3>{a.headline}</h3>
          <div className="ni-pop">
            <p className="ni-meta"><b>{a.kind}</b>, {a.minutes} min read</p>
            <p>{a.description}</p>
          </div>
          <div className="ni-info">
            <span className="ni-tag">{audienceName(a.audience)}</span>
            <span className="ni-meta"><time dateTime={a.date}>{fmtShort(a.date)}</time></span>
            <span className="ni-read-go">Read the piece <i aria-hidden="true">→</i></span>
          </div>
          <div className="ni-art" aria-hidden="true"><img src={cover(a)} alt="" loading="lazy" /></div>
        </a>
      ))}
    </div>
  );
}
