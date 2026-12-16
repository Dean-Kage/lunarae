"""Build Lunarae's authoritative Zimbabwe tariff dataset from SI 203/2022 + supplied amendments.
usage: python build_tariff_dataset.py <si203_lines.json> <si195_sub.json> <repo_root> <out_json>

Precedence per code:
  1. Rate parsed from the tariff book (page cited; pairing method recorded).
  2. Where the book line could not be resolved: the knowledge base value, flagged
     rate_source='knowledge_base_unverified' and needs_review=true. Never silent.
Amendments are applied as dated records, the previous rate kept in history.
"""
import json, sys, hashlib, datetime, re, os

SI203, SI195, ROOT, OUT = sys.argv[1:5]

def sha256(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()

book = json.load(open(SI203, encoding='utf-8'))['lines']
sub195 = json.load(open(SI195, encoding='utf-8'))
kb = {r['hs_code']: r for r in json.load(open(f'{ROOT}/data/lunarae_knowledge_base.json', encoding='utf-8'))['tariff_records']}

def kb_duty(r):
    if r.get('duty_rate') is None:
        return {'kind': 'missing'}
    return {'kind': 'ad_valorem', 'pct': round(float(r['duty_rate']) * 100, 4), 'excise': False,
            'expr': r.get('duty_original'), 'raw': r.get('duty_original')}

lines = {}
review = []
for l in book:
    if l['schedule'] != 1:
        continue
    code = l['hs_code']
    resolved = l['duty']['kind'] not in ('missing', 'unparsed')
    if code in lines:
        prev = lines[code]
        same = prev['duty'].get('expr') == l['duty'].get('expr')
        if prev['rate_source'] == 'book' and (same or not resolved):
            continue                                   # repeated page in the book copy
        if prev['rate_source'] == 'book' and resolved and not same:
            prev['needs_review'] = True
            prev['review_reason'] = f"book lists two rates ({prev['duty'].get('expr')} / {l['duty'].get('expr')})"
            continue
    method = 'order' if l['rate_aligned'] else ('position' if l.get('rate_paired_by_position') else None)
    entry = {
        'hs_code': code, 'hs_display': l['hs_display'], 'chapter': l['chapter'], 'heading': l['heading'],
        'heading_text': l['heading_text'], 'path': l['path'], 'description': l['description'],
        'full_description': l['full_description'],
        'description_source': 'book' if l['description'] else None,
        'duty': l['duty'], 'rate_source': 'book' if resolved else None,
        'source': {'instrument': 'SI 203 of 2022', 'page': l['page'], 'pairing': method},
        'needs_review': False, 'amendments': [],
    }
    if not resolved:
        k = kb.get(code)
        entry['duty'] = kb_duty(k) if k else {'kind': 'missing'}
        entry['rate_source'] = 'knowledge_base_unverified' if k else None
        entry['needs_review'] = True
        entry['review_reason'] = f"rate not legible in the book extraction (p.{l['page']}); check the printed page"
    if not l['description']:
        k = kb.get(code)
        if k:
            entry['description'] = re.sub(r'\s+', ' ', re.sub(r'Page \d+', '', k['description'])).strip(' -:')
            entry['description_source'] = 'knowledge_base'
    lines[code] = entry

# ── amendments ─────────────────────────────────────────────────────────────
AMEND_195 = {'instrument': 'SI 195 of 2026', 'title': 'Customs and Excise (Tariff) (Amendment) Notice, 2026 (No. 19)',
             'gazette': 'Government Gazette 27 November 2026', 'effective_from': '2026-11-27'}
new_rate = {'kind': 'compound', 'pct': 40.0, 'amount_usd': 2.5, 'per': 'kg', 'excise': False,
            'expr': '40% + US$2.50/Kg', 'raw': '40% + US$2.50/Kg'}
applied = []
for code in sub195:
    code = code.replace('.', '')
    e = lines.get(code)
    if not e:
        review.append({'hs_code': code, 'reason': 'SI 195/2026 substitutes a code not found in SI 203/2022'}); continue
    e['amendments'].append({**AMEND_195, 'previous': e['duty'], 'previous_source': e['source'], 'new': new_rate})
    e['duty'] = new_rate
    e['rate_source'] = 'book'
    e['source'] = {'instrument': 'SI 195 of 2026', 'page': None, 'pairing': 'amendment'}
    if e.get('review_reason', '').startswith('rate not legible'):
        e['needs_review'] = False; e.pop('review_reason', None)
    applied.append(code)

# 2710.12.13 inserted by SI 162/2024; present in this consolidated book copy -> record provenance only
if '27101213' in lines:
    lines['27101213']['amendments'].append({'instrument': 'SI 162 of 2024',
        'title': 'Customs and Excise (Tariff) (Amendment) Notice, 2024 (No. 6)',
        'gazette': 'Government Gazette Extraordinary 27 September 2024', 'effective_from': '2024-09-27',
        'note': 'Line inserted at 0% + Excise; already present in the supplied consolidated tariff book'})

files = {
    'SI 203 of 2022': 'tariff_book.pdf',
    'SI 162 of 2024': 'zw-government-gazette-dated-2024-09-27-no-77.pdf',
    'SI 195 of 2026': 'zw-government-gazette-dated-2026-11-27-no-88.pdf',
}
vals = list(lines.values())
meta = {
    'jurisdiction': 'ZW',
    'title': 'Zimbabwe Customs Tariff (First Schedule), consolidated by Lunarae',
    'generated_at': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
    'as_of': '2026-11-27',
    'instruments': [{'instrument': k, 'file': v, 'sha256': sha256(os.path.join(ROOT, v))} for k, v in files.items()],
    'completeness_notice': ('Contains SI 203 of 2022 as published in the supplied consolidated copy, plus SI 162 of 2024 '
                            'and SI 195 of 2026. Tariff amendment notices not supplied to Lunarae are NOT reflected. '
                            'Lines with needs_review=true must be checked against the printed tariff.'),
    'counts': {
        'lines': len(vals),
        'rate_from_book': sum(1 for v in vals if v['rate_source'] == 'book'),
        'rate_from_kb_unverified': sum(1 for v in vals if v['rate_source'] == 'knowledge_base_unverified'),
        'no_rate': sum(1 for v in vals if v['duty']['kind'] == 'missing'),
        'needs_review': sum(1 for v in vals if v['needs_review']),
        'compound': sum(1 for v in vals if v['duty']['kind'] == 'compound'),
        'alternative': sum(1 for v in vals if v['duty']['kind'] == 'alternative'),
        'specific': sum(1 for v in vals if v['duty']['kind'] == 'specific'),
        'excise_flagged': sum(1 for v in vals if v['duty'].get('excise')),
        'amended_by_si195_2026': len(applied),
    },
    'rate_conventions': {
        'pct': 'percent of customs value (CIF)', 'compound': 'pct of value PLUS amount_usd per unit',
        'alternative': "'X% or US$Y/unit' exactly as printed; the Notice's rule for choosing between them must be confirmed before automatic use",
        'excise': 'line carries Excise duty in addition; the excise rate itself is set elsewhere (not in this schedule)',
    },
}
json.dump({'meta': meta, 'lines': lines}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(json.dumps(meta['counts'], indent=1)); print('review extra:', review)

# ── recover lines that pdfplumber cannot see (separate text layer) from the pdftotext layout ──
if len(sys.argv) > 5:
    _src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'align_tariff.py'), encoding='utf-8').read()
    _ns = {'re': re, 'json': json}
    exec(_src[_src.index('def clean'):_src.index('lines, review = [], []')], _ns)
    parse_rate = _ns['parse_rate']
    txt = open(sys.argv[5], encoding='utf-8', errors='replace').read()
    first = txt[:txt.find('SECOND SCHEDULE')]
    tl = first.split('\n')
    page = 0; recovered = []
    for i, ln in enumerate(tl):
        m = re.search(r'Page (\d+)\s*$', ln.strip())
        if m:
            page = int(m.group(1)); continue
        for cm in re.finditer(r'(?<![\d.])(\d{4}\.\d{2}\.\d{2})(?![\d.])', ln):
            code = cm.group(1).replace('.', '')
            if code in lines or not re.match(r'^\s{0,20}\d{4}\.\d{2}\.\d{2}', ln):
                continue
            rest = ln[cm.end():]
            desc = re.split(r'\s{2,}', rest.strip())[0] if rest.strip() else ''
            rate_txt = ' '.join(re.findall(r'(\d+(?:\.\d+)?\s?%|Free|US\$\s?[\d.,]+/\s?\w+|\+|Excise|\bor\b)', rest))
            d = parse_rate(rate_txt) if rate_txt else {'kind': 'missing'}
            if d['kind'] in ('ad_valorem', 'compound', 'alternative', 'specific'):
                # General and MFN are printed side by side; parse_rate sees both, keep the first value
                toks = rate_txt.split()
                half = len(toks) // 2
                if len(toks) % 2 == 0 and toks[:half] == toks[half:]:
                    d = parse_rate(' '.join(toks[:half]))
            k = kb.get(code)
            entry = {'hs_code': code, 'hs_display': cm.group(1), 'chapter': code[:2], 'heading': f'{code[:2]}.{code[2:4]}',
                     'heading_text': None, 'path': [], 'description': desc.strip(' -:') or None, 'full_description': None,
                     'description_source': 'book' if desc else None, 'duty': d, 'rate_source': 'book',
                     'source': {'instrument': 'SI 203 of 2022', 'page': page, 'pairing': 'layout_line'},
                     'needs_review': False, 'amendments': []}
            agrees = k and d.get('pct') is not None and k.get('duty_rate') is not None and abs(float(k['duty_rate']) * 100 - d['pct']) < 1e-6
            if d['kind'] in ('missing', 'unparsed') or not agrees:
                entry['needs_review'] = True
                entry['review_reason'] = f"recovered from layout text p.{page}; rate {'unreadable' if d['kind'] in ('missing','unparsed') else 'differs from knowledge base'}"
                if d['kind'] in ('missing', 'unparsed') and k:
                    entry['duty'] = kb_duty(k); entry['rate_source'] = 'knowledge_base_unverified'
            lines[code] = entry; recovered.append(code)
    # re-apply SI 195 to recovered codes
    for code in sub195:
        code = code.replace('.', '')
        e = lines.get(code)
        if e and code in recovered:
            e['amendments'].append({**AMEND_195, 'previous': e['duty'], 'previous_source': e['source'], 'new': new_rate})
            e['duty'] = new_rate; e['rate_source'] = 'book'; e['needs_review'] = False; e.pop('review_reason', None)
            e['source'] = {'instrument': 'SI 195 of 2026', 'page': None, 'pairing': 'amendment'}
    vals = list(lines.values())
    meta['counts'].update({
        'lines': len(vals), 'recovered_from_layout': len(recovered),
        'rate_from_book': sum(1 for v in vals if v['rate_source'] == 'book'),
        'rate_from_kb_unverified': sum(1 for v in vals if v['rate_source'] == 'knowledge_base_unverified'),
        'no_rate': sum(1 for v in vals if v['duty']['kind'] == 'missing'),
        'needs_review': sum(1 for v in vals if v['needs_review']),
        'amended_by_si195_2026': sum(1 for v in vals if any(a['instrument'] == 'SI 195 of 2026' for a in v['amendments'])),
    })
    json.dump({'meta': meta, 'lines': dict(sorted(lines.items()))}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('after recovery:', json.dumps(meta['counts'], indent=1))
