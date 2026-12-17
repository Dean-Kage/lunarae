/**
 * Public privacy policy: https://ai.lumora.co.zw/privacy
 *
 * DRAFT prepared from what the platform actually collects and shares (checked against the
 * code on 2026-11-25). It is NOT legal advice. Before publishing:
 *   1. Replace every [bracketed] item (address, hosting provider, retention periods). Operator: Lunarae Group (owner, 2026-11-25).
 *   2. Have it reviewed by the owner or a lawyer familiar with Zimbabwe's
 *      Cyber and Data Protection Act [Chapter 12:07].
 *   3. Set REVIEWED = true below to remove the draft notice.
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
/** Text the owner must confirm before publishing (shown highlighted while in draft). */
function Fill({ children }) {
  return <mark style={{ background: REVIEWED ? 'transparent' : '#FEF3C7', color: 'inherit', padding: REVIEWED ? 0 : '0 3px', borderRadius: 3 }}>{children}</mark>
}

export default function Privacy({ onNavigate }) {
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
            ← Back to site
          </button>
        </div>
      </header>

      <main style={{ maxWidth: 820, margin: '0 auto', padding: '40px 20px 80px' }}>
        {!REVIEWED && (
          <div role="note" style={{ background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E', borderRadius: 12, padding: '12px 16px', fontSize: 13.5, lineHeight: 1.6, marginBottom: 28 }}>
            <strong>Draft for review.</strong> Highlighted items still need to be confirmed by Lunarae Group before this policy is final.
          </div>
        )}

        <h1 style={{ fontSize: 34, fontWeight: 800, color: C.text, margin: '0 0 6px', letterSpacing: '-0.02em' }}>Privacy Policy</h1>
        <p style={{ fontSize: 14, color: C.muted, margin: '0 0 8px' }}>Last updated: {LAST_UPDATED}</p>

        <P>
          This policy explains what personal information Lunarae AI collects, how we use it, who we share it with and the
          choices you have. Lunarae AI is a customs intelligence platform for clearing agents, operated by{' '}
          Lunarae Group (“we”, “us”) at{' '}
          <strong>ai.lumora.co.zw</strong>.
        </P>

        <H2>1. Information we collect</H2>
        <P><strong>Account information.</strong> Your name, email address, phone number (optional), company name, role and a
          securely hashed password. If you sign in with Google, we receive your name, email address, profile picture and
          Google account identifier from Google.</P>
        <P><strong>Documents and customs data you provide.</strong> Supplier invoices and other documents you upload (PDF,
          Word, spreadsheets, images or text), the line items, values, HS codes, importer and exporter details extracted from
          them, and the Bills of Entry, worksheets and ASYCUDA files you create.</P>
        <P><strong>Shipment and customer contact information.</strong> If your company uses shipment tracking and WhatsApp
          notifications, the shipment details you record and your customers’ names and WhatsApp numbers, whether they agreed
          to receive updates, and the messages exchanged with them through the platform.</P>
        <P><strong>Payment information.</strong> Subscription payments are processed by Paynow. We receive and keep the
          payment reference, amount, plan and status. We do not receive or store your card number or mobile-money PIN.</P>
        <P><strong>Technical and security information.</strong> Records of activity in your company account (for example
          sign-ins, invitations and documents created), together with the IP address and browser type used, so that account
          owners can review activity and we can keep the service secure.</P>

        <H2>2. How we use your information</H2>
        <UL items={[
          'To provide the service: classify goods, check compliance requirements, calculate duties and prepare Bills of Entry and ASYCUDA files.',
          'To manage your account and your company’s team, including sending invitations and password-reset codes by email.',
          'To send shipment updates to your customers on WhatsApp, only after the customer has agreed to receive them.',
          'To process subscription payments and enforce plan limits.',
          'To keep the platform secure, prevent misuse and investigate problems.',
          'To meet our legal obligations.',
        ]} />
        <P>We do not sell your personal information, and we do not use it for advertising.</P>

        <H2>3. Who we share information with</H2>
        <P>We share information only with service providers that help us run the platform, and only as much as they need:</P>
        <UL items={[
          <>
            <strong>AI processing (OpenRouter and the AI model providers it routes to).</strong> To read invoices and suggest
            HS codes, the text of documents you upload and product descriptions are sent to an AI service. Do not upload
            information you are not permitted to share for this purpose.
          </>,
          <>
            <strong>Web search (through OpenRouter and its search provider).</strong> When you press “Look up online” on a
            supplier, the supplier’s name, country and address are sent to a web search service to find public information
            about that business. Nothing else from your account is included.
          </>,
          <><strong>Meta (WhatsApp Business Platform)</strong>: customer phone numbers and message content, to deliver WhatsApp messages.</>,
          <><strong>Google</strong>: when you choose “Sign in with Google”.</>,
          <><strong>Paynow</strong>: to process payments.</>,
          <><strong>Our hosting and email providers</strong> (<Fill>[hosting provider name]</Fill>): to store data and send emails.</>,
          'Public authorities, where the law requires us to.',
        ]} />
        <P>Some of these providers process information outside Zimbabwe. We use reputable providers and share only what is
          needed for the service.</P>

        <H2>4. Cookies and local storage</H2>
        <P>We use one essential cookie, <code>lunarae_token</code>, to keep you signed in. It cannot be read by scripts on the
          page. Your browser also stores small preferences (such as whether the sidebar is collapsed) and a copy of the app
          so it loads quickly. We do not use advertising or third-party analytics cookies.</P>

        <H2>5. How long we keep information</H2>
        <P>We keep account and company information while your account is active. Customs documents, Bills of Entry and
          payment records are kept for <Fill>[retention period, e.g. the period required by customs and tax law]</Fill>.
          Activity and security records are kept for <Fill>[period]</Fill>. When information is no longer needed, we delete or
          anonymise it.</P>

        <H2>6. How we protect information</H2>
        <UL items={[
          'All connections to the platform are encrypted (HTTPS).',
          'Passwords are stored only as secure hashes; we cannot read them.',
          'WhatsApp and integration credentials are encrypted before they are stored.',
          'Each company can see only its own data, and access within a company depends on the user’s role.',
          'Account activity is logged so owners can review it.',
        ]} />

        <H2>7. Your rights</H2>
        <P>Subject to the law, including Zimbabwe’s Cyber and Data Protection Act <Fill>[Chapter 12:07]</Fill>, you may ask
          us to give you a copy of your personal information, correct it, delete it, or stop or limit how we use it. Company
          owners can update team members and company details in the platform. For anything else, contact us using the
          details below; we may need to confirm your identity first.</P>
        <P>If you are not satisfied with our response, you may complain to the data protection authority,{' '}
          <Fill>[Postal and Telecommunications Regulatory Authority of Zimbabwe (POTRAZ)]</Fill>.</P>
        <P><strong>If you receive WhatsApp updates</strong> from a company using Lunarae AI, reply <strong>STOP</strong> at any
          time to stop receiving them. That company is responsible for having your agreement to message you.</P>

        <H2>8. Children</H2>
        <P>Lunarae AI is a business service and is not intended for anyone under 18.</P>

        <H2>9. Changes to this policy</H2>
        <P>We may update this policy. We will change the date at the top and, for significant changes, tell account owners
          by email or in the platform.</P>

        <H2>10. Contact us</H2>
        <P>
          Lunarae Group<br />
          <Fill>[Registered address]</Fill><br />
          Email: <a href="mailto:ai@lumora.co.zw" style={{ color: C.accent }}>ai@lumora.co.zw</a><br />
          WhatsApp: <a href="https://wa.me/263785236363" style={{ color: C.accent }}>+263 78 523 6363</a>
        </P>
      </main>
    </div>
  )
}
