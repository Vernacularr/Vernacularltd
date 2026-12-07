import Page from '../components/Page.jsx';
import initSite from '../effects/site.js';
import { CONTACT } from '../components/Footer.jsx';

const UPDATED = '7 December 2026';

// [id, heading, body]. Body is JSX so sections can hold lists and links.
const SECTIONS = [
  ['who', 'Who we are', <>
    <p>Vernacular Limited (“Vernacular”, “we”, “us”) is a brand, marketing and studio company based in Lagos, Nigeria. We run vernacularltd.com and are responsible for the personal information collected through it.</p>
    <p>This policy explains what we collect when you use the site, why, who helps us handle it, and the choices you have. It is written to meet the Nigeria Data Protection Act 2023.</p>
  </>],
  ['collect', 'What we collect', <>
    <p><strong>What you send us through a form.</strong> Our brand, agency, creator and general contact forms ask for things like your name, work email, phone or WhatsApp number, company, role, what you need help with, and how you heard about us. The creator form also asks for your social media handles, main platform, follower count, the kind of content you make and where you are based. We only receive what you type in.</p>
    <p><strong>What you send us by email.</strong> If you write to {CONTACT.email}, we receive your email address and whatever your message contains.</p>
    <p><strong>Basic technical information.</strong> Like most websites, our hosting provider automatically records standard request details such as your IP address, browser type and the pages requested, to keep the site running and secure.</p>
    <p>We don’t ask for sensitive information such as health, religion or financial details. Please don’t include it in a form.</p>
  </>],
  ['use', 'How we use it', <>
    <ul>
      <li>To reply to your enquiry and talk with you about working together.</li>
      <li>To consider creator applications for campaigns that fit your audience and content.</li>
      <li>To keep records of the conversations we have with clients, partners and creators.</li>
      <li>To keep the website secure and working, including filtering out spam.</li>
    </ul>
    <p>We use your information because you chose to send it to us and to take steps you asked for, and because we have a legitimate interest in running our business and our website. We don’t sell your personal information, and we don’t use it for advertising.</p>
  </>],
  ['cookies', 'Cookies and tracking', <>
    <p>The site doesn’t use advertising cookies, analytics or tracking pixels.</p>
    <p>It stores one small note in your browser for the length of your visit so the homepage intro animation doesn’t replay every time you return to the homepage. It holds nothing about you and is cleared when you close the tab.</p>
    <p>The site’s fonts are loaded from Google Fonts, which means your browser connects to Google’s servers and shares your IP address with Google when a page loads.</p>
  </>],
  ['share', 'Who we share it with', <>
    <p>Only with the providers that host our website, store our enquiries and run our email, and only so they can do that for us. We’ll also share information if the law requires it.</p>
  </>],
  ['transfers', 'International transfers', <>
    <p>Some of these providers store or process information outside Nigeria, including in the European Union and the United States. Where that happens, we rely on the providers’ own safeguards and contractual commitments to keep your information protected to the standard Nigerian law requires.</p>
  </>],
  ['keep', 'How long we keep it', <>
    <p>We keep enquiries, our notes on them and the related emails for as long as we need them to respond, to work with you and to keep proper business records. When we no longer need them, we delete them. You can ask us to delete your information sooner at any time.</p>
  </>],
  ['rights', 'Your rights', <>
    <p>You can ask us to:</p>
    <ul>
      <li>tell you what personal information we hold about you and give you a copy,</li>
      <li>correct anything that is wrong or incomplete,</li>
      <li>delete your information,</li>
      <li>stop or limit how we use it, or</li>
      <li>send it to you or another organisation in a usable format.</li>
    </ul>
    <p>Email <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a> and we’ll respond within 30 days. If you’re unhappy with how we’ve handled your information, you can complain to the Nigeria Data Protection Commission at ndpc.gov.ng.</p>
  </>],
  ['security', 'Keeping it safe', <>
    <p>The site is served over an encrypted connection, form submissions are stored and emailed over encrypted connections, and only our team can see them, by signing in with their work accounts. No system is perfectly secure, but we take reasonable steps to protect what you send us.</p>
  </>],
  ['children', 'Children', <>
    <p>This site is for businesses and working creators. It isn’t meant for anyone under 18, and we don’t knowingly collect information from children.</p>
  </>],
  ['changes', 'Changes to this policy', <>
    <p>If we change how we handle personal information, we’ll update this page and the date at the top.</p>
  </>],
  ['contact', 'Contact us', <>
    <p>Questions about this policy or your information: <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>.</p>
    <p>Vernacular Limited, {CONTACT.city}.</p>
  </>],
];

export default function Privacy() {
  return (
    <Page
      path="/privacy"
      title="Privacy Policy · Vernacular"
      description="How Vernacular collects, uses and protects personal information on vernacularltd.com."
      bodyClass="pg"
      init={initSite}
    >
    <main id="main">
      <section className="pg-hero dark lg-hero" aria-labelledby="lg-h">
        <div className="lfield " data-field="" style={{ "--c": "#F7561B" }} aria-hidden="true" />
        <div className="inner">
          <span className="eyebrow mk rv" data-anchor="">LEGAL</span>
          <div className="hero-grid">
            <h1 className="pg-h1 rv" id="lg-h">Privacy Policy</h1>
            <p className="pg-lead rv">What we collect when you use this site or get in touch, what we do with it, and how to reach us about it.</p>
          </div>
        </div>
      </section>
      <section className="cream lg-body">
        <div className="inner lg-grid">
          <nav className="lg-toc" aria-label="On this page">
            <p className="lg-date">Last updated {UPDATED}</p>
            {SECTIONS.map(([id, h]) => <a key={id} href={`#${id}`}>{h}</a>)}
          </nav>
          <div className="lg-text">
            {SECTIONS.map(([id, h, body]) => (
              <section key={id} id={id} aria-labelledby={`${id}-h`}>
                <h2 id={`${id}-h`}>{h}</h2>
                {body}
              </section>
            ))}
          </div>
        </div>
      </section>
    </main>
    </Page>
  );
}
