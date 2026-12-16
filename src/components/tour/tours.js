/* Guided tours: what the on-screen guide says, page by page.
   Written for first-time users who are not customs or computer experts:
   short sentences, everyday words, one action per step.

   A step's `target` is a CSS selector (or a list: the first one visible on screen is used).
   If nothing is visible (e.g. a sidebar hidden on a phone) the step shows in the middle
   of the screen instead, so the words must still make sense without the highlight.
   `next` on the last step offers to walk the user to another page and continue there. */

export const TOURS = {
  dashboard: {
    path: '/dashboard',
    title: 'Getting around',
    steps: [
      {
        title: 'Welcome to Lunarae 👋',
        text: 'This quick guide shows you around in about one minute. You can stop at any time and see it again later.',
      },
      {
        target: ['[data-tour="new-boe"]', '[data-tour="quick-actions"]'],
        title: 'Start here',
        text: 'To make a new Bill of Entry (the customs form for ZIMRA), click “New BOE”. You will do this for every shipment.',
      },
      {
        target: '[data-tour="quick-actions"]',
        title: 'Shortcuts',
        text: 'These boxes are shortcuts to the things people use most. Click any box to open it.',
      },
      {
        target: ['[data-tour="nav-history"]', '[data-tour="menu-button"]'],
        title: 'Find your old work',
        text: 'Every Bill of Entry you make is kept under “History” in the menu. Nothing is lost when you close the page.',
      },
      {
        target: ['[data-tour="nav-shipments"]', '[data-tour="menu-button"]'],
        title: 'Your shipments',
        text: 'Keep each shipment and its documents together under “Shipments”. This is optional.',
      },
      {
        target: '[data-tour="help-button"]',
        title: 'Need help again?',
        text: 'Click this “?” button on any page and this guide will show you how that page works.',
      },
      {
        title: 'Ready for your first Bill of Entry?',
        text: 'Let’s go to the Bill of Entry page. The guide will show you each step there too.',
        next: { label: 'Yes, show me', to: '/boe', tour: 'boe' },
      },
    ],
  },

  boe: {
    path: '/boe',
    title: 'Making a Bill of Entry',
    steps: [
      {
        title: 'Making a Bill of Entry',
        text: 'There are 3 simple steps: 1) add the invoice, 2) check the shipment details, 3) click Generate. Lunarae does the hard work.',
      },
      {
        target: ['.dz', '.mob-params-btn'],
        title: 'Step 1 — Add the invoice',
        text: 'Drag your invoice file onto this box, or click the box to pick the file from your computer. PDF, Excel, Word or even a photo of the invoice all work. On a phone, tap “⚙ Parameters” to find this box.',
      },
      {
        target: ['.tdoc', '.mob-params-btn'],
        title: 'No file? Paste it',
        text: 'If you only have the invoice as text (for example in an email), copy it and paste it in this box instead.',
      },
      {
        target: ['aside.sdbk select', '.mob-params-btn'],
        title: 'Step 2 — Check the details',
        text: 'Check how the goods arrive (road, air…), the border post, and the country where the goods were made. Lunarae fills in what it can read from the invoice — you just check it. On a phone, tap “⚙ Parameters” to see these.',
      },
      {
        target: ['aside.sdbk button.lb.lp', '.mob-params-btn'],
        title: 'Step 3 — Click Generate',
        text: 'When your invoice is in, click “Generate BOE Analysis”. Lunarae finds the right tariff code for each item and works out the duty and VAT.',
      },
      {
        target: 'main button.tab:last-of-type',
        title: 'See your results',
        text: 'Your Bill of Entry appears here. Lines marked in orange or red need you to look at them before you send anything to ZIMRA.',
      },
      {
        title: 'Download for ZIMRA',
        text: 'When everything is checked, click “ASYCUDA XML” at the top to download the file you load into ZIMRA’s ASYCUDA system. That’s it!',
      },
    ],
  },

  workspace: {
    path: '/boe/workspace',
    title: 'The BOE workspace',
    steps: [
      {
        title: 'The BOE workspace',
        text: 'This page takes you through a Bill of Entry one step at a time. Follow the numbered steps from left to right.',
      },
      {
        target: '.bw-stepper',
        title: 'Your 5 steps',
        text: 'These are the 5 steps. A green tick means the step is done. Orange means something needs your attention. Click a step to open it.',
      },
      {
        target: '.bw-drop',
        title: 'Add the invoice',
        text: 'Drag your invoice file here, or click to choose it. PDF, Excel, Word or a photo all work.',
      },
      {
        target: ['.bw-ai', '.bw-msum'],
        title: 'What to do next',
        text: 'This box always tells you the next thing to do. If you are not sure, click its button.',
      },
      {
        target: ['.bw-side .bw-card.bw-pad', '.bw-msum'],
        title: 'The money',
        text: 'Duty, VAT and the total to pay show here once Lunarae has worked them out. Nothing is guessed — the boxes stay grey until then.',
      },
    ],
  },
}

/** Which tour belongs to a page (exact path match). */
export function tourForPath(pathname) {
  const p = String(pathname || '').replace(/\/+$/, '') || '/'
  return Object.keys(TOURS).find(k => TOURS[k].path === p) || null
}
