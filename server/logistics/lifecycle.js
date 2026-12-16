'use strict'
/**
 * Shipment lifecycle. Notifications are generated only from these recorded
 * events — never invented. `essential` events are still sent to customers who
 * chose "essential only"; customers who opted out (STOP) receive nothing.
 */
const EVENTS = Object.freeze({
  registered:               { label: 'Shipment registered',                    essential: false },
  documents_received:       { label: 'Shipment documents received',            essential: false },
  boe_prepared:             { label: 'Bill of Entry prepared',                 essential: false },
  dispatched:               { label: 'Shipment dispatched',                    essential: false },
  in_transit:               { label: 'In transit',                             essential: false },
  approaching_border:       { label: 'Approaching the border',                 essential: false },
  arrived_at_border:        { label: 'Arrived at the border',                  essential: false },
  customs_processing:       { label: 'Customs processing started',             essential: false },
  documents_required:       { label: 'Customs documentation required',         essential: true  },
  customs_cleared:          { label: 'Customs clearance completed',            essential: true  },
  charges_awaiting_payment: { label: 'Duties or charges awaiting payment',     essential: true  },
  released:                 { label: 'Shipment released',                      essential: true  },
  out_for_delivery:         { label: 'Out for delivery',                       essential: false },
  delivered:                { label: 'Delivered',                              essential: true  },
})

const TRANSPORT_MODES = ['road', 'air', 'sea', 'rail']
const ZW_BORDER_POSTS = ['Beitbridge', 'Chirundu', 'Plumtree', 'Forbes–Mutare', 'Victoria Falls', 'Harare Airport',
                         'Kazungula', 'Nyamapanda', 'Kariba', 'Bulawayo Airport']

const isEventType = t => Object.prototype.hasOwnProperty.call(EVENTS, t)
const labelOf = t => (isEventType(t) ? EVENTS[t].label : t)

module.exports = { EVENTS, TRANSPORT_MODES, ZW_BORDER_POSTS, isEventType, labelOf }
