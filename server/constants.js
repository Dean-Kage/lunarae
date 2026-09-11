'use strict';

/**
 * Zimbabwe standard VAT rate for customs calculations.
 * Expressed as a percentage (e.g. 15.5 = 15.5%).
 * All calculation paths that need a VAT fallback must reference this constant.
 */
const ZW_VAT_RATE = 15.5;

/**
 * Zimbabwe standard VAT rate as a decimal (for use where /100 is not done externally).
 */
const ZW_VAT_RATE_DECIMAL = ZW_VAT_RATE / 100;

module.exports = { ZW_VAT_RATE, ZW_VAT_RATE_DECIMAL };
