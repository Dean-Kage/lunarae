"""Align parsed SI 203/2022 heading blocks into tariff lines and parse rates.
usage: python align_tariff.py <blocks.json> <out_dir>"""
import json, re, sys
from collections import Counter

blocks = json.load(open(sys.argv[1], encoding='utf-8'))
OUT = sys.argv[2]

def clean(t):
    t = re.sub(r'\s+', ' ', t or '').strip()
    return re.sub(r'\s*:\s*$', '', t).strip()

ATOM = re.compile(r"(\d+(?:\.\d+)?\s?%|\bFree\b|(?:US)?\$\s?\d[\d,]*(?:\.\d+)?\s?/\s?(?:1000\s?cigarettes|1000|kg|l|litre|m2|m3|u|pr|pair|t|tonne)\b|\bExcise\b|\+|\bor\b)", re.I)
def rate_tokens(raw):
    """Keep only rate atoms and connectors, in order; drop header fragments and overflowing description words."""
    toks = [m.group(0) for m in ATOM.finditer(raw or '')]
    out = []
    for tk in toks:
        if tk in ('+', 'or') and (not out or out[-1] in ('+', 'or')):
            continue
        out.append(tk)
    while out and out[-1] in ('+', 'or'):
        out.pop()
    return out

def parse_rate(raw):
    """Typed duty rate. Never guesses: anything not matched is kind='unparsed' and keeps its raw text."""
    if raw is None:
        return {'kind': 'missing'}
    toks = rate_tokens(raw)
    expr = ' '.join(toks)
    out = {'raw': re.sub(r'\s+', ' ', raw).strip(), 'expr': expr, 'excise': any(t.lower() == 'excise' for t in toks)}
    core = [t for t in toks if t.lower() != 'excise']
    while core and core[-1] in ('+', 'or'):
        core.pop()
    def pct(t):
        m = re.fullmatch(r'(\d+(?:\.\d+)?)\s?%', t); return float(m.group(1)) if m else (0.0 if t.lower() == 'free' else None)
    def spec(t):
        m = re.fullmatch(r'(?:US)?\$\s?(\d[\d,]*(?:\.\d+)?)\s?/\s?(.+)', t, re.I)
        if not m: return None
        amt = m.group(1).replace(',', '.') if re.fullmatch(r'\d+,\d{2}', m.group(1)) else m.group(1).replace(',', '')
        per = re.sub(r'\s+', ' ', m.group(2).lower()).replace('litre', 'l').replace('pair', 'pr').replace('tonne', 't')
        return float(amt), per
    if len(core) == 1 and pct(core[0]) is not None:
        return {**out, 'kind': 'ad_valorem', 'pct': pct(core[0])}
    if not core and out['excise']:
        return {**out, 'kind': 'ad_valorem', 'pct': 0.0}
    if len(core) == 1 and spec(core[0]):
        a, per = spec(core[0]); return {**out, 'kind': 'specific', 'amount_usd': a, 'per': per}
    if len(core) == 3 and pct(core[0]) is not None and core[1] in ('+', 'or') and spec(core[2]):
        a, per = spec(core[2])
        return {**out, 'kind': 'compound' if core[1] == '+' else 'alternative', 'pct': pct(core[0]), 'amount_usd': a, 'per': per}
    return {**out, 'kind': 'unparsed'}

def pair_by_position(codes, rates, max_gap=40):
    """Fallback when counts differ: each code takes the nearest unused rate on the same page, if close enough."""
    used, res = set(), []
    for c in codes:
        best, bd = None, None
        for j, r in enumerate(rates):
            if j in used or r['page'] != c['page'] or 'top' not in r or 'top' not in c:
                continue
            d = abs(r['top'] - c['top'])
            if bd is None or d < bd:
                best, bd = j, d
        if best is not None and bd <= max_gap:
            used.add(best); res.append(rates[best])
        else:
            res.append(None)
    return res

lines, review = [], []
for b in blocks:
    htext = clean(' '.join(b['heading_text']))
    items = [{'level': it['level'], 'text': clean(it['text'])} for it in b['items']]
    leaves, stack = [], []
    for i, it in enumerate(items):
        while stack and stack[-1]['level'] >= it['level']:
            stack.pop()
        nxt = items[i + 1] if i + 1 < len(items) else None
        if nxt and nxt['level'] > it['level']:
            stack.append(it)                       # has children -> group header
        else:
            leaves.append({'text': it['text'], 'path': [s['text'] for s in stack]})
    codes, rates = b['codes'], b['rates']
    if not items and len(codes) == 1:
        leaves = [{'text': htext, 'path': []}]
    nc, nr, nl = len(codes), len(rates), len(leaves)
    rate_ok = nc == nr
    desc_ok = nc == nl
    if not (rate_ok and desc_ok):
        review.append({'schedule': b['schedule'], 'heading': b['heading'], 'page': b['page'],
                       'codes': nc, 'rates': nr, 'leaves': nl})
    paired = rates if rate_ok else pair_by_position(codes, rates)
    for i, c in enumerate(codes):
        r = paired[i]
        lf = leaves[i] if desc_ok else None
        desc = lf['text'] if lf else None
        full = ' › '.join([htext.title() if htext.isupper() else htext] + (lf['path'] if lf else []) + ([desc] if desc else []))
        lines.append({
            'schedule': b['schedule'], 'hs_code': c['code'].replace('.', ''), 'hs_display': c['code'],
            'chapter': c['code'][:2], 'heading': b['heading'], 'heading_text': htext,
            'path': lf['path'] if lf else [], 'description': desc, 'full_description': full if desc else None,
            'duty': parse_rate(r['raw'] if r else None), 'page': r['page'] if r else c['page'],
            'rate_aligned': rate_ok, 'rate_paired_by_position': (not rate_ok) and r is not None, 'description_aligned': desc_ok,
        })

first = [l for l in lines if l['schedule'] == 1]
codes = Counter(l['hs_code'] for l in first)
stats = {
    'first_schedule_lines': len(first), 'unique_codes': len(codes), 'duplicate_codes': sum(1 for v in codes.values() if v > 1),
    'chapters': len({l['chapter'] for l in first}),
    'rate_aligned': sum(l['rate_aligned'] for l in first),
    'rate_by_position': sum(l['rate_paired_by_position'] for l in first), 'description_aligned': sum(l['description_aligned'] for l in first),
    'both_aligned': sum(l['rate_aligned'] and l['description_aligned'] for l in first),
    'rate_kinds': dict(Counter(l['duty']['kind'] for l in first)),
    'excise_flagged': sum(1 for l in first if l['duty'].get('excise')),
    'other_schedule_lines': len(lines) - len(first), 'headings_for_review': sum(1 for r in review if r['schedule'] == 1),
}
json.dump({'source': 'SI 203 of 2022, Customs and Excise (Tariff) Notice, 2022 (tariff_book.pdf, Veritas copy)',
           'stats': stats, 'lines': lines}, open(f'{OUT}/si203_lines.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
json.dump(review, open(f'{OUT}/si203_review.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(stats, indent=1))
