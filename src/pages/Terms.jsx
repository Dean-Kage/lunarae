/**
 * Public Terms and Conditions: https://ai.lumora.co.zw/terms
 *
 * DRAFT written on 2026-12-17 from what the platform actually does (same approach as Privacy.jsx).
 * It is NOT legal advice. Before relying on it:
 *   1. Replace every [bracketed] item (registered address, company registration details).
 *   2. Have it reviewed by the owner or a lawyer in Zimbabwe.
 *   3. Set REVIEWED = true below to remove the draft notice.
 * If you change the MEANING of these terms, also change TERMS_VERSION in server/terms/terms.js —
 * everyone will then be asked to agree again the next time they sign in.
 */
const REVIEWED = false
const LAST_UPDATED = '17 December 2026'

const C = { text: '#0F172A', sub: '#475569', muted: '#64748B', line: '#E2E8F0', accent: '#4F46E5', bg: '#F7F8FA' }

function H2({ children }) {
  return <h2 style={{ fontSize: 19, fontWeight: 700, color: C.text, margin: '36px 0 10px', letterSpacing: '-0.01em' }}>{children}</h2>
}
function P({ children }) {
  return <p style={{ fontSize: 15, lineHeight: 1.75, color: C.sub, margin: '0 0 12px' }}>{children}</p>
}
function UL({ items }) {
  return (
    <ul style={{ margin: '0 0 12px', paddingLeft: 22, color: C.sub, fontSize: 15, lineHeight: 1.75 }}>
      {items.map((t, i) => <li key={i} style={{ marginBottom: 6 }}>{t}</li>)}
    </ul>
  )
}
function Fill({ children }) {
  return <mark style={{ background: REVIEWED ? 'transparent' : '#FEF3C7', color: 'inherit', padding: REVIEWED ? 0 : '0 3px', borderRadius: 3 }}>{children}</mark>
}
const A = ({ href, children }) => <a href={href} style={{ color: C.accent }}>{children}</a>

export default function Terms({ onNavigate }) {
  const go = dest => (onNavigate ? onNavigate(dest) : (window.location.href = '/'))
  return (
    <div style={{ background: C.bg, minHeight: '100vh', fontFamily: "'Plus Jakarta Sans Variable','Inter',-apple-system,sans-serif" }}>
      <header style={{ background: '#fff', borderBottom: `1px solid ${C.line}` }}>
        <div style={{ maxWidth: 820, margin: '0 auto', padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button onClick={() => go('home')} style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
            <img src="/media/landing/lunarae-mark-64.png" alt="" width="28" height="28" />
            <span style={{ fontSize: 16, fontWeight: 700, color: C.text }}>Lunarae AI</span>
          </button>
          <button onClick={() => go('home')} style={{ background: 'none', border: `1px solid ${C.line}`, borderRadius: 9, padding: '7px 14px', fontSize: 13, fontWeight: 600, color: C.sub, cursor: 'pointer', fontFamily: 'inherit' }}>
            ← Back
          </button>
        </div>
      </header>

      <main style={{ maxWidth: 820, margin: '0 auto', padding: '40px 20px 80px' }}>
        {!REVIEWED && (
          <div role="note" style={{ background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E', borderRadius: 12, padding: '12px 16px', fontSize: 13.5, lineHeight: 1.6, marginBottom: 28 }}>
            <strong>Draft for review.</strong> Highlighted items still need to be confirmed by Lunarae Group before these terms are final.
          </div>
        )}

        <h1 style={{ fontSize: 34, fontWeight: 800, color: C.text, margin: '0 0 6px', letterSpacing: '-0.02em' }}>Terms and Conditions</h1>
        <p style={{ fontSize: 14, color: C.muted, margin: '0 0 8px' }}>Last updated: {LAST_UPDATED}</p>

        <P>
          These terms apply when you create an account on, or use, Lunarae AI at ai.lumora.co.zw (“Lunarae”, “the service”),
          operated by Lunarae Group (“we”, “us”). By ticking “I agree” you accept these terms on behalf of yourself and the
          business you register. If you do not agree, please do not use the service.
        </P>

        <H2>1. What Lunarae does</H2>
        <P>
          Lunarae is a tool that helps clearing agents, importers and transporters prepare customs work: it reads invoices,
          translates them, suggests tariff (HS) codes, works out duty and taxes, and prepares Bills of Entry and ASYCUDA files.
        </P>

        <H2>2. You stay responsible for your declarations</H2>
        <P>Lunarae gives suggestions and calculations; it does not replace a licensed clearing agent’s judgement. In particular:</P>
        <UL items={[
          'Tariff codes, duty, VAT, surtax and other figures are worked out from the tariff data and rules held in the system and may be incomplete, out of date or wrong for your goods.',
          'Translations are made by machine and may contain mistakes. Always check product descriptions, quantities and values against the original document.',
          'Lunarae is not connected to, approved by or acting for ZIMRA or any other authority, and does not guarantee that a declaration will be accepted.',
          'Before you submit anything to ZIMRA or another authority, you must check it. You are responsible for the declarations you make and for any duties, penalties or delays that follow.',
        ]} />

        <H2>3. Your account</H2>
        <UL items={[
          'Give true and current details when you register, and keep your password private.',
          'You are responsible for what happens under your account and for the team members you invite. Tell us straight away if you think someone else has used it.',
          'You must be at least 18 years old and allowed to act for the business you register.',
        ]} />

        <H2>4. Plans and payments</H2>
        <UL items={[
          'Some features have limits that depend on your plan. Prices and limits are shown in the app before you pay.',
          'Payments are handled by Paynow (for example EcoCash). A plan runs for the period shown when you buy it.',
          'Free gifts or trials (such as 30 days of Starter) end on the date shown; your account then returns to the Free plan unless you choose to pay.',
          <>Refunds: <Fill>[refund policy — e.g. contact us within 7 days if you were charged in error]</Fill>.</>,
        ]} />

        <H2>5. Your documents and data</H2>
        <P>
          The invoices, documents and information you upload remain yours. You allow us to store and process them only to run
          the service for you, including sending text to our AI providers when you use features such as translation or
          classification. You confirm you have the right to upload them. How we handle personal information is explained in
          our <A href="/privacy">Privacy Policy</A>.
        </P>
        <P>
          To improve suggestions, we may keep a record of which tariff code was finally used for a product description,
          without the importer, exporter, values or Bill of Entry numbers. We do not sell your documents.
        </P>

        <H2>6. Acceptable use</H2>
        <P>You agree not to:</P>
        <UL items={[
          'use Lunarae to prepare false or misleading declarations, or to avoid duties or controls unlawfully;',
          'try to access other people’s accounts or data, or to break, overload or copy the service;',
          'upload anything you do not have the right to share, or anything harmful (such as viruses).',
        ]} />
        <P>We may suspend or close an account that breaks these rules.</P>

        <H2>7. Emails and messages</H2>
        <P>
          We send emails your account needs (such as password resets and invitations). We may also send occasional news about
          new features; every such email has an unsubscribe link.
        </P>

        <H2>8. Availability and changes</H2>
        <P>
          We work to keep Lunarae available and accurate, but we cannot promise it will always be available or free of errors.
          We may change, add or remove features. Keep your own copies of documents you need.
        </P>

        <H2>9. Limitation of liability</H2>
        <P>
          As far as the law allows, Lunarae is provided “as is”, and we are not liable for indirect losses, lost profits, or
          duties, penalties, storage charges or delays arising from declarations you make. Our total liability to you for any
          claim is limited to the amount you paid us in the <Fill>[3]</Fill> months before the claim. Nothing in these terms
          limits rights you have under law that cannot be excluded.
        </P>

        <H2>10. Ending your account</H2>
        <P>
          You can stop using Lunarae at any time and ask us to close your account. We may close accounts that break these terms
          or have not been used for a long time, after giving notice where we reasonably can.
        </P>

        <H2>11. Changes to these terms</H2>
        <P>
          If we change these terms in a way that matters, we will ask you to agree to the new version the next time you sign in.
          The date at the top shows when they were last updated.
        </P>

        <H2>12. Law</H2>
        <P>These terms are governed by the laws of Zimbabwe, and the courts of Zimbabwe have jurisdiction over any dispute.</P>

        <H2>13. Contact us</H2>
        <P>
          Lunarae Group<br />
          <Fill>[Registered address]</Fill><br />
          Email: <A href="mailto:ai@lumora.co.zw">ai@lumora.co.zw</A>
        </P>
      </main>
    </div>
  )
}
