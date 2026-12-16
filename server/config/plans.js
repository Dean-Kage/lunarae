'use strict'
/**
 * Single source of truth for subscription plans (owner-confirmed 2026-11-21).
 * Used by: routes/payments.js (amount charged), routes/subscription.js (plans
 * API / usage), middleware/subscription.js (limits). Changing a price here
 * changes what new invoices charge — existing invoices keep their stored amount.
 *
 * boes_per_month / max_users: null = unlimited.
 */
const PLANS = Object.freeze({
  free:         Object.freeze({ label: 'Free',         price: 0,     boes_per_month: 5,    max_users: 5    }),
  starter:      Object.freeze({ label: 'Starter',      price: 49.99, boes_per_month: 50,   max_users: 10   }),
  professional: Object.freeze({ label: 'Professional', price: 149,   boes_per_month: null, max_users: 25   }),
  enterprise:   Object.freeze({ label: 'Enterprise',   price: 499,   boes_per_month: null, max_users: null }),
})

const priceOf = plan => (PLANS[plan] ? PLANS[plan].price : undefined)

module.exports = { PLANS, priceOf }
