// Vernacular Workspace Integrations Hub (Google Workspace + Workflow & Team Apps).
// Live subscribeable .ics calendar feed works immediately out of the box; Google OAuth activates
// automatically when GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET are set on Vercel.
import { useEffect, useState } from 'react';
import { Icon, cx, useStore } from './kit.jsx';

const WEBHOOK_EVENTS = [
  ['task.created', 'Task created'],
  ['task.completed', 'Task completed'],
  ['holler.scheduled', 'Holler scheduled'],
  ['goal.checkin', 'Goal check-in posted'],
];

export default function IntegrationsHub() {
  const s = useStore();
  const [googleAuth, setGoogleAuth] = useState({ checked: false, configured: false, url: '' });
  const [zapUrl, setZapUrl] = useState('');
  const [zapEvents, setZapEvents] = useState(['task.created', 'holler.scheduled']);
  const [slackUrl, setSlackUrl] = useState('');
  const [busy, setBusy] = useState('');
  const [openCfg, setOpenCfg] = useState(null); // null | 'zapier' | 'slack' | 'meeting_notes'

  useEffect(() => {
    s.loadIntegrations();
    s.api.googleAuthUrl?.().then((res) => {
      setGoogleAuth({ checked: true, configured: !!res?.configured, url: res?.url || '' });
    }).catch(() => setGoogleAuth({ checked: true, configured: false, url: '' }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = s.integrations?.mine || [];
  const ws = s.integrations?.workspace || [];
  const byMine = (p) => mine.find((i) => i.provider === p) || null;
  const byWs = (p) => ws.find((i) => i.provider === p) || null;

  const gcal = byMine('google_calendar');
  const zap = byWs('zapier');
  const slack = byWs('slack');
  const notes = byWs('meeting_notes');

  useEffect(() => {
    if (zap?.config?.url) setZapUrl(zap.config.url);
    if (Array.isArray(zap?.config?.events)) setZapEvents(zap.config.events);
    if (slack?.config?.url) setSlackUrl(slack.config.url);
  }, [zap?.updated_at, slack?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const token = s.integrations?.ical_token || '';
  const feedBase = typeof window !== 'undefined' ? window.location.origin : 'https://www.vernacularltd.com';
  const icsUrl = token ? `${feedBase}/api/workspace?action=ics&token=${token}` : '';

  const toggleGcalPref = async (key) => {
    const cur = gcal?.config || {};
    setBusy(`gcal:${key}`);
    await s.saveIntegration('google_calendar', { ...cur, [key]: !cur[key] }, gcal?.account_label || 'Google Calendar', gcal?.status || 'connected', false);
    setBusy('');
    s.say('Calendar sync preference saved');
  };

  const connectGoogle = () => {
    if (googleAuth.configured && googleAuth.url) {
      window.location.href = googleAuth.url;
    } else {
      s.say('Direct Google sign-in is not set up yet. Your calendar feed works now.');
    }
  };

  const saveWebhook = async (provider, url, events = [], label = '') => {
    const clean = url.trim();
    if (!/^https:\/\//i.test(clean)) { s.say('Paste a valid https:// webhook URL'); return; }
    setBusy(`save:${provider}`);
    const out = await s.saveIntegration(provider, { url: clean, ...(events.length ? { events } : {}) }, label, 'connected', true);
    setBusy('');
    if (out) { s.say(`${label || provider} connected`); setOpenCfg(null); }
  };

  const testWebhook = async (provider, url) => {
    if (!/^https:\/\//i.test((url || '').trim())) { s.say('Enter a valid https:// URL first'); return; }
    setBusy(`test:${provider}`);
    const res = await s.api.webhookTest?.(url.trim(), `${provider}.test`).catch(() => ({ ok: false }));
    setBusy('');
    s.say(res?.ok ? 'Test event delivered cleanly' : `Webhook test failed${res?.status ? ` (${res.status})` : ''}`);
  };

  const toggleEvent = (id) => setZapEvents((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const gcalConnected = gcal?.status === 'connected';
  const syncHollers = gcal?.config?.sync_hollers !== false;
  const syncTasks = gcal?.config?.sync_tasks !== false;

  return (
    <div className="vt-screen">
      <div className="vt-canvas vgl-canvas">
        <div className="vgl-wrap">
          <section className="vint-hero">
            <span className="vhq-kicker">Connected Studio</span>
            <h2>Integrations</h2>
            <p>Connect Google Workspace and your everyday tools so Hollers, deadlines, documents, and notifications flow together automatically.</p>
          </section>

          {/* ── 1. GOOGLE WORKSPACE ── */}
          <section className="vgl-sec">
            <header className="vgl-sec-h">
              <div>
                <h3>Google Workspace</h3>
                <p>Calendar sync for scheduled Hollers &amp; tasks, live Drive/Docs previews, and smart email delivery.</p>
              </div>
            </header>

            <div className="vint-grid">
              {/* Google Calendar */}
              <article className="vint-card is-featured">
                <div className="vint-card-top">
                  <span className="vint-ic is-orange"><Icon n="calendar" /></span>
                  <div className="vint-card-t">
                    <strong>Google Calendar</strong>
                    <small>Sync scheduled Hollers &amp; task deadlines</small>
                  </div>
                  <span className={cx('vint-badge', gcalConnected ? 'on' : '')}>
                    {gcalConnected ? 'Connected' : 'Ready'}
                  </span>
                </div>

                <p className="vint-desc">
                  Subscribe once using your private live calendar link — works immediately in <b>Google Calendar</b>, <b>Apple Calendar</b>, and <b>Outlook</b> with zero extra login.
                </p>

                {icsUrl && (
                  <div className="vhl-link-box">
                    <span className="trunc num">{icsUrl}</span>
                    <button
                      type="button"
                      className="btn dark"
                      onClick={() => navigator.clipboard?.writeText(icsUrl).then(() => s.say('Live calendar URL copied'))}
                    >
                      <Icon n="link" /><span>Copy URL</span>
                    </button>
                  </div>
                )}

                <div className="vint-toggles">
                  <label className="vint-tog">
                    <span>Auto-sync scheduled Hollers</span>
                    <button type="button" role="switch" aria-checked={syncHollers} disabled={busy === 'gcal:sync_hollers'} className={cx('vt-sw', syncHollers && 'on')} onClick={() => toggleGcalPref('sync_hollers')}>
                      <i />
                    </button>
                  </label>
                  <label className="vint-tog">
                    <span>Auto-sync tasks with due dates</span>
                    <button type="button" role="switch" aria-checked={syncTasks} disabled={busy === 'gcal:sync_tasks'} className={cx('vt-sw', syncTasks && 'on')} onClick={() => toggleGcalPref('sync_tasks')}>
                      <i />
                    </button>
                  </label>
                </div>

                <div className="vint-card-foot">
                  {googleAuth.configured && (
                    <button type="button" className="btn orange" onClick={connectGoogle}>
                      <Icon n="calendar" />
                      <span>{gcalConnected ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}</span>
                    </button>
                  )}
                  {!googleAuth.configured && googleAuth.checked && !s.admin && (
                    <small className="vint-hint">Use your calendar feed for now. Direct Google sign-in is not set up yet.</small>
                  )}
                  {!googleAuth.configured && googleAuth.checked && s.admin && (
                    <small className="vint-hint">Optional: add <code>GOOGLE_CLIENT_ID</code> &amp; <code>GOOGLE_CLIENT_SECRET</code> on Vercel for 2-way write sync.</small>
                  )}
                </div>
              </article>

              {/* Google Drive & Docs */}
              <article className="vint-card">
                <div className="vint-card-top">
                  <span className="vint-ic"><Icon n="google-drive-logo" /></span>
                  <div className="vint-card-t">
                    <strong>Google Drive &amp; Docs</strong>
                    <small>Sheets, Slides, Docs &amp; Drive folders</small>
                  </div>
                  <span className="vint-badge on">Active</span>
                </div>
                <p className="vint-desc">
                  Paste any Google Docs, Sheets, Slides, or Drive link into Chat or Project Docs to auto-fetch the file name and open a live inline preview inside Workspace.
                </p>
                <div className="vint-card-foot">
                  <span className="vint-meta">Built in · Automatic title &amp; preview fetch</span>
                </div>
              </article>

              {/* Gmail & Smart Notifications */}
              <article className="vint-card">
                <div className="vint-card-top">
                  <span className="vint-ic"><Icon n="bell" /></span>
                  <div className="vint-card-t">
                    <strong>Gmail &amp; Smart Notifications</strong>
                    <small>3-tier delivery via Resend</small>
                  </div>
                  <span className="vint-badge on">Active</span>
                </div>
                <ul className="vint-tiers">
                  <li><strong>Instant:</strong> In-app banner + sound for every chat, tag, and Holler.</li>
                  <li><strong>5 minutes:</strong> Unseen <code>@tag</code> alerts escalate to your email.</li>
                  <li><strong>2 hours (5+ msgs):</strong> Busy group catch-up digest if you haven’t visited.</li>
                </ul>
              </article>
            </div>
          </section>

          {/* ── 2. WORKFLOW & TEAM APPS ── */}
          <section className="vgl-sec">
            <header className="vgl-sec-h">
              <div>
                <h3>Workflow &amp; Team Apps</h3>
                <p>Connect external automations, messaging bridges, meeting note-takers, and creative tools.</p>
              </div>
            </header>

            <div className="vint-grid">
              {/* Zapier / Make Webhooks */}
              <article className="vint-card">
                <div className="vint-card-top">
                  <span className="vint-ic"><Icon n="plugs" /></span>
                  <div className="vint-card-t">
                    <strong>Zapier / Make Webhooks</strong>
                    <small>Connect 6,000+ apps on Workspace events</small>
                  </div>
                  <span className={cx('vint-badge', zap?.status === 'connected' && 'on')}>
                    {zap?.status === 'connected' ? 'Connected' : s.admin ? 'Configure' : 'Admin only'}
                  </span>
                </div>
                <p className="vint-desc">Send real-time JSON payloads when tasks are created, completed, Hollers are scheduled, or goals receive check-ins.</p>
                {openCfg === 'zapier' && s.admin ? (
                  <div className="vint-cfg">
                    <input className="inp" placeholder="https://hooks.zapier.com/hooks/catch/..." value={zapUrl} onChange={(e) => setZapUrl(e.target.value)} />
                    <div className="vgl-seg-pills">
                      {WEBHOOK_EVENTS.map(([id, lab]) => (
                        <button key={id} type="button" className={cx('vt-tag-tog', zapEvents.includes(id) && 'on')} onClick={() => toggleEvent(id)}>
                          {lab}
                        </button>
                      ))}
                    </div>
                    <div className="vint-cfg-acts">
                      <button type="button" className="btn" disabled={busy === 'test:zapier'} onClick={() => testWebhook('zapier', zapUrl)}>Send test</button>
                      <button type="button" className="btn dark" disabled={busy === 'save:zapier'} onClick={() => saveWebhook('zapier', zapUrl, zapEvents, 'Zapier / Make')}>Save webhook</button>
                    </div>
                  </div>
                ) : s.admin ? (
                  <div className="vint-card-foot">
                    <button type="button" className="btn" onClick={() => setOpenCfg('zapier')}>{zap?.status === 'connected' ? 'Edit webhook' : 'Connect webhook'}</button>
                    {zap?.status === 'connected' && (
                      <button type="button" className="vt-ctl" onClick={() => s.disconnectIntegration('zapier', true)}>Disconnect</button>
                    )}
                  </div>
                ) : null}
              </article>

              {/* Slack / Discord Bridge */}
              <article className="vint-card">
                <div className="vint-card-top">
                  <span className="vint-ic"><Icon n="chat-teardrop-text" /></span>
                  <div className="vint-card-t">
                    <strong>Slack / Discord Bridge</strong>
                    <small>Mirror key alerts into external channels</small>
                  </div>
                  <span className={cx('vint-badge', slack?.status === 'connected' && 'on')}>
                    {slack?.status === 'connected' ? 'Connected' : s.admin ? 'Configure' : 'Admin only'}
                  </span>
                </div>
                <p className="vint-desc">Paste a Slack or Discord incoming webhook URL to mirror urgent announcements, new projects, and scheduled Hollers.</p>
                {openCfg === 'slack' && s.admin ? (
                  <div className="vint-cfg">
                    <input className="inp" placeholder="https://hooks.slack.com/services/..." value={slackUrl} onChange={(e) => setSlackUrl(e.target.value)} />
                    <div className="vint-cfg-acts">
                      <button type="button" className="btn" disabled={busy === 'test:slack'} onClick={() => testWebhook('slack', slackUrl)}>Send test</button>
                      <button type="button" className="btn dark" disabled={busy === 'save:slack'} onClick={() => saveWebhook('slack', slackUrl, [], 'Slack / Discord')}>Save webhook</button>
                    </div>
                  </div>
                ) : s.admin ? (
                  <div className="vint-card-foot">
                    <button type="button" className="btn" onClick={() => setOpenCfg('slack')}>{slack?.status === 'connected' ? 'Edit bridge' : 'Connect bridge'}</button>
                    {slack?.status === 'connected' && (
                      <button type="button" className="vt-ctl" onClick={() => s.disconnectIntegration('slack', true)}>Disconnect</button>
                    )}
                  </div>
                ) : null}
              </article>

              {/* Meeting Notes Apps */}
              <article className="vint-card">
                <div className="vint-card-top">
                  <span className="vint-ic"><Icon n="microphone" /></span>
                  <div className="vint-card-t">
                    <strong>Meeting Notes Bots</strong>
                    <small>Fireflies, Otter, Fathom &amp; Granola</small>
                  </div>
                  <span className={cx('vint-badge', notes?.status === 'connected' && 'on')}>
                    {notes?.status === 'connected' ? 'Enabled' : 'Ready'}
                  </span>
                </div>
                <p className="vint-desc">Share any scheduled Holler link with your preferred meeting-notes app so transcripts and action items flow straight back into Meeting Notes.</p>
                {s.admin && (
                  <div className="vint-card-foot">
                    <button
                      type="button"
                      className="btn"
                      onClick={async () => {
                        if (notes?.status === 'connected') {
                          await s.disconnectIntegration('meeting_notes', true);
                          s.say('Meeting notes helper paused');
                        } else {
                          await s.saveIntegration('meeting_notes', { allow_external_links: true }, 'Meeting Notes', 'connected', true);
                          s.say('Meeting notes links enabled');
                        }
                      }}
                    >
                      {notes?.status === 'connected' ? 'Pause' : 'Enable for Hollers'}
                    </button>
                  </div>
                )}
              </article>

              {/* Figma & Loom */}
              <article className="vint-card">
                <div className="vint-card-top">
                  <span className="vint-ic"><Icon n="image" /></span>
                  <div className="vint-card-t">
                    <strong>Figma, Loom &amp; Web Embeds</strong>
                    <small>Rich design &amp; video previews</small>
                  </div>
                  <span className="vint-badge on">Active</span>
                </div>
                <p className="vint-desc">Drop Figma files, Loom walkthroughs, or YouTube references into any chat or Project Doc for instant inline cards and titles.</p>
                <div className="vint-card-foot">
                  <span className="vint-meta">Built in · Zero setup needed</span>
                </div>
              </article>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
