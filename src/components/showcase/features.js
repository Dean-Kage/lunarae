/* Feature showcase entries for the dashboard ("What's new").
   Newest first. Each entry plays a short silent looping video (public/media/showcase/).
   To add a feature: make a short loop (≤ 12 s, ~720 px wide, no sound, H.264 + faststart),
   put it and a poster jpg in public/media/showcase/, and add an entry here.
   Keep claims to what the feature really does (e.g. translation: "Chinese, Portuguese,
   French, Arabic and more", never "any language"). */
export const FEATURES = [
  {
    key: 'translate-2026-12',
    badge: 'New',
    title: 'Chinese invoice? No worries.',
    text: 'Lunarae translates supplier invoices into English: Chinese, Portuguese, French, Arabic and more. Open an invoice in the BOE workspace and press “Translate to English”.',
    points: ['One click, right next to your invoice', 'Every number is checked against the original'],
    video: '/media/showcase/translate.mp4',
    poster: '/media/showcase/translate-poster.jpg',
    cta: 'Try it now',
    page: 'boe_workspace',
  },
]
