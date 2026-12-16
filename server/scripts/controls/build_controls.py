"""
Build data/controls/zw_controls.json — import controls taken from the Statutory Instruments
supplied by the owner (repo root). Every entry carries instrument, section/schedule, PDF page
and effective date. Nothing here is inferred beyond what the instrument prints; where a rule
cannot be tied to tariff codes it is kept as a described rule with line_mapped = false.

Run from repo root:  python server/scripts/controls/build_controls.py
"""
import hashlib, json, re, sys, datetime
from pathlib import Path
import pdfplumber

ROOT = Path(__file__).resolve().parents[3]
TARIFF = json.loads((ROOT / 'data/tariff/zw_tariff.json').read_text(encoding='utf-8'))['lines']
OUT = ROOT / 'data/controls/zw_controls.json'

SI59 = 'SI 2026-059 Control of Goods (Import and Export) (Commerce) (Amendment) Regulations, 2026.pdf'

def sha(name):
    return hashlib.sha256((ROOT / name).read_bytes()).hexdigest()

def norm(printed):
    return re.sub(r'[^0-9]', '', printed)

def resolve(digits):
    """Tariff lines covered by a printed code: exact 8-digit line, else every line under the prefix."""
    if len(digits) == 8:
        return [digits] if digits in TARIFF else []
    return sorted(k for k in TARIFF if k.startswith(digits))

# ── SI 59/2026: code column of the First Schedule Part I table and the Second Schedule ──
CODE = re.compile(r'^\d{2}[.:]?\d{2}([.:]?\d{2}([.:]?\d{2})?)?$')
def code_column(pdf_path, pages):
    out = []
    with pdfplumber.open(pdf_path) as pdf:
        for pno in pages:
            for w in pdf.pages[pno - 1].extract_words():
                # the code column sits right of x≈290; the running header "2026" sits above top 100
                if w['x0'] >= 285 and w['top'] > 100 and CODE.match(w['text']):
                    out.append((pno, w['text']))
    return out

licence_entries, seen = [], set()
for page, printed in code_column(ROOT / SI59, range(4, 14)):
    digits = norm(printed)
    if digits in seen:
        continue
    seen.add(digits)
    e = {'printed': printed, 'match': digits, 'page': page}
    if digits == '9403':                     # printed "94.03 (excluding 9403.40.00)"
        e['exclude'] = ['94034000']
        e['printed'] = '94.03 (excluding 9403.40.00)'
    lines = [c for c in resolve(digits) if c not in e.get('exclude', [])]
    e['lines'] = len(lines)
    if not lines and len(digits) == 8 and digits.endswith('00') and resolve(digits[:6]):
        # e.g. 7310.21.00 printed; the supplied tariff splits 7310.21 into .10/.90 → whole subheading
        e['match'] = digits[:6]
        e['lines'] = len(resolve(digits[:6]))
        e['status'] = 'subheading_split_in_tariff'
        e['note'] = f'{printed} is split in SI 203/2022 into {", ".join(resolve(digits[:6]))}; applied to the whole subheading'
    elif digits[:4] in ('3004', '2918'):
        # Medicines listed by product; the 8-digit split they use is not in the tariff supplied
        e['status'] = 'medicine_by_name'
        e['match'] = digits[:6]
        e['lines'] = len(resolve(digits[:6]))
        e['note'] = (f'Medicine row: the SI lists named products (e.g. paracetamol, amoxicillin) against {printed}'
                     + ('' if lines else ', a code not in SI 203/2022 as supplied')
                     + f'. Applied only to lines under {digits[:4]}.{digits[4:6]} whose description names a listed medicine')
    elif not lines:
        e['status'] = 'not_in_tariff'
        e['note'] = 'Printed code does not exist in SI 203/2022 as supplied; not applied to any line'
    elif printed.count('.') + printed.count(':') < (2 if len(digits) == 8 else 0) or ':' in printed:
        e['status'] = 'printed_irregularly'
        e['note'] = f'Printed as "{printed}" in the SI; read as {digits[:4]}.{digits[4:6]}.{digits[6:]}'
    else:
        e['status'] = 'ok'
    licence_entries.append(e)

vehicle_codes = []
for page, printed in code_column(ROOT / SI59, [14]):
    d = norm(printed)
    vehicle_codes.append({'printed': printed, 'match': d, 'page': page, 'lines': len(resolve(d)),
                          **({'note': f'Printed as "{printed}"'} if ':' in printed else {})})

instruments = [
    {'instrument': 'SI 59 of 2026', 'title': 'Control of Goods (Import and Export) (Commerce) (Amendment) Regulations, 2026 (No. 15)',
     'gazetted': '2026-03-25', 'effective_from': '2026-03-25', 'effective_basis': 'no commencement date printed; date of publication used',
     'file': SI59, 'used_for': ['import licence list (First Schedule Part I)', 'export licence list (Part II)', 'second-hand vehicle age ban (s7A, Second Schedule)', 'second-hand clothing (s7B)', 'licence fees (s5B)', 'licence exemptions (Third Schedule Part II)']},
    {'instrument': 'SI 192 of 2026', 'title': 'Control of Goods (Import and Export) (Commerce) (Amendment) Regulations, 2026 (No. 16)',
     'gazetted': '2026-11-27', 'effective_from': '2026-11-27', 'effective_basis': 'no commencement date printed; date of publication used',
     'file': 'zw-government-gazette-dated-2026-11-27-no-88.pdf', 'used_for': ['licence application fees (s5B as amended)']},
    {'instrument': 'SI 84 of 2026', 'title': 'Customs and Excise (Surtax Tariff) (Amendment) Notice, 2026 (No. 7)',
     'gazetted': '2026-05-11', 'effective_from': '2026-05-11', 'effective_basis': 'no commencement date printed; date of publication used',
     'file': 'SI 2026-084 Customs and Excise (Surtax Tariff) (Amendment) Notice, 2026.pdf', 'used_for': ['surtax deletions']},
    {'instrument': 'SI 237 of 2025', 'title': 'Customs and Excise (Suspension) (Amendment) Regulations, 2025 (No. 284)',
     'gazetted': '2025-12-31', 'effective_from': '2026-01-01', 'effective_basis': 'section 2',
     'file': 'SI 2025-237 Customs and Excise (Suspension) Regulations, 2025 (No. 284).pdf', 'used_for': ['duty suspensions 9K, 9JJ, 9RR, 9SS, 9TT, 9UU (9HH replaced by SI 74/2026)']},
    {'instrument': 'SI 74 of 2026', 'title': 'Customs and Excise (Suspension) (Amendment) Regulations, 2026 (No. 286)',
     'gazetted': '2026-04-13', 'effective_from': '2026-01-01', 'effective_basis': 'section 2',
     'file': 'customs-and-excise-suspension-amendment-regulations-2026-no-286.pdf', 'used_for': ['duty suspension 9HH (public service buses)']},
    {'instrument': 'SI 72 of 2026', 'title': 'Customs and Excise (Printing and Packaging) (Suspension) (Amendment) Regulations, 2026 (No. 1)',
     'gazetted': '2026-04-13', 'effective_from': '2026-01-01', 'effective_basis': 'section 2',
     'file': 'customs-and-excise-suspension-amendment-regulations-2026-no-286.pdf', 'used_for': ['printing and packaging suspension: codes added/removed (principal SI 31/2026 not supplied)']},
    {'instrument': 'SI 73 of 2026', 'title': 'Customs and Excise (Furniture Manufacturer) (Amendment) Regulations, 2026 (No. 1)',
     'gazetted': '2026-04-13', 'effective_from': '2026-04-13', 'effective_basis': 'no commencement date printed; date of publication used',
     'file': 'customs-and-excise-suspension-amendment-regulations-2026-no-286.pdf', 'used_for': ['furniture manufacturer suspension: codes added (principal SI 244/2025 not supplied)']},
    {'instrument': 'SI 161 of 2024', 'title': 'Customs and Excise (Designation of Foreign Currency Dutiable Goods) (Amendment) Notice, 2024 (No. 6)',
     'gazetted': '2024-09-27', 'effective_from': '2024-09-27', 'effective_basis': 'no commencement date printed; date of publication used',
     'file': 'zw-government-gazette-dated-2024-09-27-no-77.pdf', 'used_for': ['duty payable in foreign currency: 2710.12.13 (principal SI 252A/2018 not supplied)']},
]
for i in instruments:
    i['sha256'] = sha(i['file'])

not_used = [
    {'file': 'SI 2024-006 Control of Goods (Open General Import Licence) (Amendment) Notice, 2024 (No. 14).pdf', 'reason': 'Repealed by SI 59 of 2026, Fourth Schedule item 10'},
    {'file': 'zim204965.pdf', 'reason': 'SI 137 of 2007 (Agriculture) only empowers the Minister to make orders for listed goods; no orders were supplied, so no licence requirement can be attached to a line'},
    {'file': 'SI 2025-024 Customs and Excise (General) (Amendment) Regulations, 2025 (No. 124).pdf', 'reason': 'Interest on late duty (10% for foreign-currency amounts; Bank Policy Rate + 5% for local currency). Not a line-level control; recorded under other_rules'},
    {'file': 'zw-act-si-2026-130-publication-document.pdf', 'reason': 'SI 130 of 2026 amends clearing-agent licensing requirements; not a goods control'},
    {'file': 'zim241776.pdf', 'reason': 'SI 154 of 2001 Customs and Excise (General) Regulations (consolidated to 2009); procedural, no goods list used'},
    {'file': 'zm-act-si-2018-66-publication-document.pdf', 'reason': 'Zambian instrument (Customs and Excise (General) (Amendment) Regulations, 2018 of Zambia); not Zimbabwe law'},
]

data = {
    'meta': {
        'generated': datetime.date.today().isoformat(),
        'instruments': instruments,
        'not_used': not_used,
        'completeness_notice': ('Controls are limited to the instruments listed. Principal instruments that were amended but not supplied '
                                '(Commerce Regulations 1974 sections 4-5, SI 257/2003 Suspension Regulations, SI 112/2012 Surtax Tariff, '
                                'SI 31/2026, SI 244/2025, SI 252A/2018) and any later amendments are not reflected. Permits from other '
                                'authorities (e.g. Medicines Control Authority, Agriculture, Environment) are not covered by this file.'),
    },
    'import_licence': {
        'instrument': 'SI 59 of 2026', 'schedule': 'First Schedule, Part I', 'effective_from': '2026-03-25',
        'authority': 'Ministry of Industry and Commerce',
        'replaces': 'the whole First Schedule of the Commerce Regulations (RGN 766/1974), so earlier licence lists no longer apply from this date',
        'entries': licence_entries,
        'described_items': [
            {'item': 'Goods referred to in the proviso to section 4 or section 5 of the principal regulations', 'line_mapped': False,
             'note': 'Principal regulations not supplied'},
            {'item': 'School uniforms, including socks', 'line_mapped': False, 'keywords': ['school uniform', 'school socks', 'school shirt', 'school tunic', 'school blazer']},
            {'item': 'Furniture and steel kitchen units', 'line_mapped': False, 'keywords': ['furniture', 'kitchen unit', 'kitchen cabinet']},
        ],
        'listed_medicines': {
            'note': 'Products named in the SI 59/2026 table (pages 5, 11-13). Matched on the goods description for lines under the 2918/3004 subheadings printed against them.',
            'keywords': ['antacid', 'aspirin', 'caffeine', 'cotrimoxazole', 'co-trimoxazole', 'sulfamethoxazole', 'sulphamethoxazole',
                         'trimethoprim', 'erythromycin', 'frusemide', 'furosemide', 'ibuprofen', 'metformin', 'metronidazole',
                         'paracetamol', 'codeine', 'amoxicillin', 'amoxycillin', 'cloxacillin', 'dextrose', "darrow", 'maintelyte',
                         "ringer", 'normal saline', 'sodium chloride infusion', 'sodium chloride iv'],
            'exclusions_printed': ['aspirin 100mg tablets and sustained release', 'metformin sustained release',
                                   'antacids with alginic acid or sustained release'],
        },
        'fees': [
            {'import_usd': 100, 'export_usd': 50, 'from': '2026-03-25', 'instrument': 'SI 59 of 2026 s5B'},
            {'import_usd': 50, 'export_usd': 20, 'from': '2026-11-27', 'instrument': 'SI 192 of 2026'},
        ],
        'exemptions': {
            'instrument': 'SI 59 of 2026, Third Schedule Part II',
            'personal_monthly': ['cooking oil 4 L', 'sugar 4 kg', 'cereals 2 kg', 'jam 2 kg', 'peanut butter 2 kg', 'margarine 2 kg',
                                 'laundry bar soap 1 box of 24', 'washing powder 4 kg', '1 blanket', '4 pieces of cotton woven fabric',
                                 'body creams or petroleum jellies 1 case of 6'],
            'personal_goods_of': ['deceased estates', 'diplomats based abroad', 'returning residents with immigrant status',
                                  'returning residents abroad continuously for at least six months'],
        },
    },
    'export_licence': {
        'instrument': 'SI 59 of 2026', 'schedule': 'First Schedule, Part II', 'effective_from': '2026-03-25',
        'items': [
            {'item': 'Fertiliser', 'match_prefixes': ['31']},
            {'item': 'Raw and refined sugar', 'match_prefixes': ['1701']},
            {'item': 'Second hand industrial equipment', 'line_mapped': False},
        ],
    },
    'prohibitions': [
        {'id': 'used_vehicle_age', 'instrument': 'SI 59 of 2026', 'section': '7A', 'schedule': 'Second Schedule', 'effective_from': '2026-03-25',
         'codes': vehicle_codes, 'max_age_years': 10,
         'rule': 'Second-hand vehicles aged ten years and above from the date of manufacture shall not be imported; no import licence may be issued.',
         'consequence': 'Must be re-exported at the owner\'s expense; if not re-exported within 60 days the vehicle is deemed forfeited to the State.',
         'exceptions': ['deceased estates (inherited vehicles)', 'immigrants (SI 257/2003 s9 / SI 154/2001 s105(1))',
                        'diplomats returning from postings', 'vintage vehicles (Vehicle Registration and Licensing Act)']},
        {'id': 'second_hand_clothing', 'instrument': 'SI 59 of 2026', 'section': '7B(1)', 'effective_from': '2026-03-25',
         'match_prefixes': ['6309'], 'keywords': ['second hand cloth', 'second-hand cloth', 'used cloth', 'worn cloth', 'mabhero', 'bales of clothes'],
         'rule': 'Importation of second-hand clothing is prohibited, except under a valid permit for charitable purposes only.'},
        {'id': 'second_hand_undergarments', 'instrument': 'SI 59 of 2026', 'section': '7B(2)', 'effective_from': '2026-03-25', 'absolute': True,
         'keywords': ['underwear', 'undergarment', 'underpant', 'panties', 'brassiere', 'bra ', 'boxer'],
         'requires_second_hand': True,
         'rule': 'Importation of second-hand undergarments is prohibited under all circumstances.'},
    ],
    'suspensions': [
        {'id': '9HH', 'instrument': 'SI 74 of 2026 (replacing SI 237 of 2025 s4)', 'effective_from': '2026-01-01',
         'title': 'Public service buses imported by approved importers',
         'rates': {'87021011': 10, '87029011': 10, '87024000': 0},
         'condition': 'New buses imported by a bus operator registered under Part III of the Road Motor Transportation Act, recommended by the Secretary for Transport, with written authority naming make/model/engine/chassis, tax clearance and income-tax compliance; signed declaration on the bill of entry; no disposal within 5 years.'},
        {'id': '9RR', 'instrument': 'SI 237 of 2025', 'effective_from': '2026-01-01',
         'title': 'SKD passenger motor vehicle kits imported by approved operators',
         'rates': {c: 0 for c in ['87021011', '87021020', '87022000', '87023000', '87024000', '87034000', '87035000', '87036000']},
         'condition': 'Only semi-knocked-down kits for assembly by an operator registered with ZIMRA (Form MVAS 1, bond Form 150); not built-up bodies.'},
        {'id': '9UU', 'instrument': 'SI 237 of 2025', 'effective_from': '2026-01-01', 'line_mapped': False,
         'title': 'Parts and accessories of public transport passenger vehicles (heading 87.02)',
         'condition': 'ZIMRA certificate that the parts are for repairing or refurbishing a public transport vehicle of 10+ seats.'},
        {'id': '9SS', 'instrument': 'SI 237 of 2025', 'effective_from': '2026-01-01', 'line_mapped': False,
         'title': 'Goods for the mining industry',
         'condition': 'Flotation oils, and chemicals (other than spirits, fuel oils, lubricants, lead nitrate) for ore concentration/refining or assay, imported by a person in the mining industry; declaration and stock book.'},
        {'id': '9TT', 'instrument': 'SI 237 of 2025', 'effective_from': '2026-01-01', 'line_mapped': False,
         'title': 'Materials for preparing and packaging fresh produce for export',
         'condition': 'Materials approved by the Commissioner, imported by an approved person or organisation.'},
        {'id': '9K', 'instrument': 'SI 237 of 2025', 'effective_from': '2026-01-01', 'effective_to': '2027-12-31', 'line_mapped': False,
         'title': 'Specified motor vehicles imported by safari operators', 'condition': 'Conditions in SI 257/2003 s9K (not supplied).'},
        {'id': '9JJ', 'instrument': 'SI 237 of 2025', 'effective_from': '2026-01-01', 'effective_to': '2027-12-31', 'line_mapped': False,
         'title': 'Specified buses imported by tour operators', 'condition': 'Conditions in SI 257/2003 s9JJ (not supplied).'},
        {'id': 'printing_packaging', 'instrument': 'SI 72 of 2026 (amending SI 31 of 2026)', 'effective_from': '2026-01-01',
         'title': 'Printing and packaging industry suspension', 'codes_added': ['39199010'], 'codes_removed': ['48091920'],
         'condition': 'Principal SI 31/2026 not supplied: only the codes added or removed by SI 72/2026 are known.'},
        {'id': 'furniture_manufacturer', 'instrument': 'SI 73 of 2026 (amending SI 244 of 2025)', 'effective_from': '2026-04-13',
         'title': 'Furniture manufacturer suspension', 'codes_added': ['94019100', '94019900'],
         'condition': 'Approved furniture manufacturers listed in the Third Schedule of SI 244/2025 (not supplied).'},
    ],
    'surtax_deletions': {
        'instrument': 'SI 84 of 2026', 'effective_from': '2026-05-11', 'schedule': 'Second Schedule of SI 112 of 2012',
        'codes': ['72111900', '72142000', '72143000', '72149900', '72161000', '72162100', '72162200'],
    },
    'foreign_currency_duty': [
        {'code': '27101213', 'instrument': 'SI 161 of 2024', 'effective_from': '2024-09-27', 'note': 'Duty on this code is payable in foreign currency'},
    ],
    'other_rules': [
        {'instrument': 'SI 24 of 2025', 'effective_from': '2025-03-19', 'rule': 'Interest on late duty (ss125, 202 of the Act): 10% per annum on foreign-currency amounts; Bank Policy Rate + 5% on local-currency amounts.'},
    ],
}

# Unknown suspension codes are kept but reported
for s in data['suspensions']:
    for c in list(s.get('rates', {})) + s.get('codes_added', []):
        if c not in TARIFF:
            s.setdefault('codes_not_in_tariff', []).append(c)

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding='utf-8')
st = {}
for e in licence_entries:
    st[e['status']] = st.get(e['status'], 0) + 1
covered = set()
for e in licence_entries:
    if e['status'] in ('ok', 'printed_irregularly', 'subheading_split_in_tariff'):
        covered.update(c for c in resolve(e['match']) if c not in e.get('exclude', []))
print('licence entries', len(licence_entries), st, 'tariff lines covered', len(covered))
print('irregular/unresolved:', [(e['printed'], e['status'], e['lines']) for e in licence_entries if e['status'] != 'ok'])
print('vehicle codes', [(v['printed'], v['lines']) for v in vehicle_codes])
print('suspension codes not in tariff', {s['id']: s.get('codes_not_in_tariff') for s in data['suspensions'] if s.get('codes_not_in_tariff')})
