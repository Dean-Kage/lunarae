"""Compare every Lunarae tariff table against the parsed SI 203/2022 First Schedule.
usage: python compare_sources.py <si203_lines.json> <repo_root> <out_dir>"""
import json, re, sys, csv
from collections import Counter

si = json.load(open(sys.argv[1], encoding='utf-8'))
ROOT, OUT = sys.argv[2], sys.argv[3]
first = [l for l in si['lines'] if l['schedule'] == 1]
book = {}
for l in first:
    book.setdefault(l['hs_code'], []).append(l)

def book_pct(code):
    ls = book.get(code)
    if not ls:
        return None, 'not_in_book'
    kinds = {l['duty']['kind'] for l in ls}
    vals = {l['duty'].get('pct') for l in ls if l['duty']['kind'] in ('ad_valorem', 'compound', 'alternative')}
    if len(ls) > 1 and len(vals) > 1:
        return None, 'book_duplicate_conflict'
    l = ls[0]
    if l['duty']['kind'] in ('missing', 'unparsed'):
        return None, 'book_rate_unresolved'
    return l, 'ok'

rows, summary = [], {}

def compare(name, entries):
    c = Counter()
    for code, pct, extra in entries:
        l, st = book_pct(code)
        if st != 'ok':
            c[st] += 1
            rows.append([name, code, pct, '', st, extra]); continue
        d = l['duty']
        bp = d.get('pct')
        if bp is None:   # purely specific rate in the book
            c['book_specific_only'] += 1
            rows.append([name, code, pct, d.get('expr'), 'book_specific_only', extra]); continue
        if pct is None:
            c['source_has_no_rate'] += 1; continue
        if abs(float(pct) - bp) < 1e-6:
            c['agree' if d['kind'] == 'ad_valorem' else 'agree_pct_but_book_adds_specific'] += 1
            if d['kind'] != 'ad_valorem':
                rows.append([name, code, pct, d.get('expr'), 'book_adds_specific_or_alternative', extra])
        else:
            c['disagree'] += 1
            rows.append([name, code, pct, d.get('expr'), f"disagree (book p.{l['page']})", extra])
    summary[name] = dict(c)

# 1. knowledge base v2.0 (duty_rate is a fraction)
kb = json.load(open(f'{ROOT}/data/lunarae_knowledge_base.json', encoding='utf-8'))['tariff_records']
compare('knowledge_base', [(r['hs_code'], None if r.get('duty_rate') is None else round(float(r['duty_rate']) * 100, 4), r.get('duty_original')) for r in kb])
# 2. BOE page local table (duty is a fraction)
src = open(f'{ROOT}/src/pages/LunaraeBOE.jsx', encoding='utf-8').read()
loc = [(m.group(1), round(float(m.group(2)) * 100, 4), '') for m in re.finditer(r'"(\d{8})":\s*\{\s*cbca:\s*(?:true|false),\s*licence:\s*(?:true|false),\s*duty:\s*([0-9.]+)', src)]
compare('boe_page_table', loc)
# 3. engine A curated codes (duty in percent)
ea = json.load(open(f'{ROOT}/server/customs-engine/database/tariffCodes.json', encoding='utf-8'))['codes']
def ea_pct(c):
    d = c.get('duty') or c.get('duty_rates') or {}
    v = d.get('general') if isinstance(d, dict) else c.get('duty_rate')
    return None if v is None else float(v)
compare('engine_a_codes', [(c['hs_code'].replace('.', ''), ea_pct(c), '') for c in ea])

kb_codes = {r['hs_code'] for r in kb}
summary['coverage'] = {
    'book_codes': len(book), 'kb_codes': len(kb_codes),
    'in_book_not_kb': len(set(book) - kb_codes), 'in_kb_not_book': len(kb_codes - set(book)),
}
with open(f'{OUT}/source_discrepancies.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.writer(f); w.writerow(['source', 'hs_code', 'source_rate_pct', 'book_rate', 'finding', 'source_note']); w.writerows(rows)
json.dump(summary, open(f'{OUT}/source_comparison.json', 'w'), indent=1)
print(json.dumps(summary, indent=1))
