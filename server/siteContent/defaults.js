'use strict'
/**
 * Default public-site content. Used when nothing has been saved yet, and as the
 * fallback if the site_content table is unavailable. Only verified claims.
 * Plan PRICES are never stored here: they come from config/plans.js (what is charged).
 */
const SECTION_KEYS = ['trust_strip', 'features', 'workflow', 'feature_grid', 'stats', 'compliance', 'coverage', 'testimonials', 'pricing', 'final_cta']

const DEFAULTS = {
  announcement: { enabled: false, text: '', link_url: '', link_label: '' },
  hero: {
    // 2026-11-21 landing redesign. Counts verified against data/lunarae_knowledge_base.json
    // (6,731 tariff_records, 97 distinct chapters, 1,545 CBCA-flagged, 637 import-licence, 595 excise).
    eyebrow: 'Zimbabwe customs intelligence',
    title_lines: ['Customs clearing.'],
    title_highlight: 'Made intelligent.',
    subtitle: 'Lunarae AI brings Zimbabwean customs intelligence, tariff classification and Bill of Entry preparation into one intelligent platform.',
    badges: ['5 free Bills of Entry a month', 'No credit card required', 'ASYCUDA World XML export'],
    stats: [
      { value: 6731, suffix: '', label: 'Tariff lines' },
      { value: 97, suffix: '', label: 'Tariff chapters' },
      { value: 1411, suffix: '', label: 'CBCA-flagged lines' },
      { value: 637, suffix: '', label: 'Licence-controlled lines' },
    ],
  },
  stats: {
    heading: 'Every chapter of the Tariff Book.',
    items: [
      { value: 6731, suffix: '', label: 'Tariff lines', desc: 'Across all 97 chapters of the Zimbabwe Customs Tariff' },
      { value: 1411, suffix: '', label: 'Lines with CBCA conditions', desc: 'Always, or above USD 1,000 — SI 35/2024' },
      { value: 637, suffix: '', label: 'Lines needing an import licence', desc: 'With the issuing authority, e.g. MCAZ' },
      { value: 595, suffix: '', label: 'Lines carrying excise', desc: 'Excise flagged per tariff line' },
    ],
  },
  sections: Object.fromEntries(SECTION_KEYS.map(k => [k, true])),
  testimonials: [],   // each: { quote, name, role, company, verified, permission, published }
  pricing: {
    heading: 'Simple. Transparent. No surprises.',
    subheading: 'Start free. Scale as your business grows. No contracts.',
    plans: {
      free:         { visible: true, highlight: false, desc: 'For individual clearing agents getting started.',
                      features: ['5 BOEs per month', 'Up to 5 users', 'AI HS classification', 'ASYCUDA XML export', 'CBCA compliance flags'], cta: 'Start Free' },
      starter:      { visible: true, highlight: false, desc: 'For active clearing agents.',
                      features: ['50 BOEs per month', 'Up to 10 users', 'Everything in Free', 'Import Cost Simulator', 'Email support'], cta: 'Choose Starter' },
      professional: { visible: true, highlight: true, desc: 'For busy agents and small agencies.',
                      features: ['Unlimited BOEs', 'Up to 25 users', 'Everything in Starter', 'BOE history & audit trail', 'Priority support'], cta: 'Choose Professional' },
      enterprise:   { visible: true, highlight: false, desc: 'For clearing houses and freight forwarders.',
                      features: ['Unlimited BOEs', 'Unlimited users', 'Team role management', 'Dedicated onboarding', 'Priority support'], cta: 'Choose Enterprise' },
    },
    custom: {
      visible: true, name: 'Enterprise Custom', price_label: 'Custom',
      desc: 'Tailored terms for large organisations and integrations.',
      features: ['Everything in Enterprise', 'Custom integrations (ERP / TMS)', 'Service-level agreement', 'Volume pricing'],
      cta: 'Contact Sales', contact_url: 'https://wa.me/263785236363',
    },
  },
  contact: { whatsapp: '+263 78 523 6363', email: '', website: 'ai.lumora.co.zw' },
}

module.exports = { DEFAULTS, SECTION_KEYS, EDITABLE: Object.keys(DEFAULTS) }
