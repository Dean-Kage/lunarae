"""Parse SI 203 of 2022 (Customs and Excise (Tariff) Notice, 2022) into structured tariff lines.

usage: python parse_tariff.py <tariff_book.pdf> <out_dir>

The PDF positions codes, descriptions and rates as separate vertical streams, so
lines are reconstructed per heading by ORDER, not by y-position:
  Nth commodity code  <->  Nth general/MFN rate  <->  Nth leaf description
A leaf description is a dash item that does not end with ':' (group headers do).
Every heading whose three counts differ is marked aligned=false for human review
instead of being guessed. Each line keeps its source page.
"""
import json, re, sys
import pdfplumber

PDF, OUT = sys.argv[1], sys.argv[2]
CODE = re.compile(r'^\d{4}\.\d{2}\.\d{2}$')
HEAD = re.compile(r'^\d{2}\.\d{2}$')
RATE_START = re.compile(r'^(\d+(\.\d+)?%|Free|US\$|\d+(\.\d+)?$)', re.I)
HEADER_WORDS = {'Heading', 'Commodity', 'Description', 'of', 'goods', 'Quantity', 'RATE', 'OF', 'DUTY',
                'No.', 'Code', 'data', 'General', 'M.F.N.', 'M.F.N'}

def respace(t):
    t = re.sub(r'\+', ' + ', t)
    t = re.sub(r'or(?=US|\$|\d)', ' or ', t)
    t = re.sub(r'(?<=%)(?=Excise|US|\$)', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()

def group_lines(words, tol=2.5):
    lines = []
    for w in sorted(words, key=lambda w: (round(w['top'], 1), w['x0'])):
        if lines and abs(lines[-1]['top'] - w['top']) <= tol:
            lines[-1]['words'].append(w)
        else:
            lines.append({'top': w['top'], 'words': [w]})
    for l in lines:
        l['words'].sort(key=lambda w: w['x0'])
    return lines

blocks, notes, current = [], {}, None
schedule = 1
chapter_for_notes, page_cols = None, None
stats = {'pages': 0, 'table_pages': 0}

def new_block(code4, text, page):
    return {'schedule': schedule, 'heading': code4, 'heading_text': [text] if text else [], 'page': page,
            'codes': [], 'rates': [], 'mfn': [], 'units': [], 'items': []}

def flush():
    if current:
        blocks.append(current)

with pdfplumber.open(PDF) as pdf:
    for pno, page in enumerate(pdf.pages, start=1):
        stats['pages'] += 1
        words = page.extract_words(x_tolerance=1.5, y_tolerance=2, keep_blank_chars=False)
        ptxt = page.extract_text() or ''
        m_s = re.search(r'^\s*(SECOND|THIRD|FOURTH|FIFTH) SCHEDULE\s*$', ptxt, re.M)
        if m_s:
            flush(); current = None
            schedule = {'SECOND': 2, 'THIRD': 3, 'FOURTH': 4, 'FIFTH': 5}[m_s.group(1)]
        hdr = {w['text']: w['x0'] for w in words if w['text'] in ('Commodity', 'Description', 'Quantity', 'General', 'M.F.N.')}
        if {'Commodity', 'Description', 'General'} <= set(hdr):
            page_cols = hdr
        elif not any(CODE.match(w['text']) for w in words):
            # notes / title page: keep text per chapter for the legal-reasoning stage
            txt = page.extract_text() or ''
            m = re.search(r'^\s*Chapter\s+(\d{1,2})\s*$', txt, re.M)
            if m:
                chapter_for_notes = m.group(1).zfill(2)
            if chapter_for_notes:
                notes.setdefault(chapter_for_notes, []).append({'page': pno, 'text': txt})
            continue
        if not page_cols:
            continue
        stats['table_pages'] += 1
        cx = page_cols
        b_code = cx['Commodity'] - 4
        b_desc = cx['Description'] - 4
        b_qty = cx.get('Quantity', cx['General'] - 60) - 4
        b_gen = cx['General'] - 6
        b_mfn = cx.get('M.F.N.', cx['General'] + 60) - 6
        for line in group_lines(words):
            texts = [w['text'] for w in line['words']]
            if 'Commodity' in texts or 'General' in texts or texts[:1] == ['No.'] or texts == ['data', 'General', 'M.F.N.']:
                line['words'] = [w for w in line['words'] if w['text'] not in HEADER_WORDS]
            if any(re.fullmatch(r'Page', w['text']) for w in line['words']) and len(line['words']) <= 2:
                continue
            cols = {'head': [], 'code': [], 'desc': [], 'qty': [], 'gen': [], 'mfn': []}
            for w in line['words']:
                x = w['x0']
                key = 'head' if x < b_code else 'code' if x < b_desc else 'desc' if x < b_qty else 'qty' if x < b_gen else 'gen' if x < b_mfn else 'mfn'
                cols[key].append(w['text'])
            head_tok = [t for t in cols['head'] if HEAD.match(t)]
            # codes sometimes drift into the heading column
            codes = [t for t in cols['head'] + cols['code'] if CODE.match(t)]
            if head_tok:
                flush()
                current = new_block(head_tok[0], ' '.join(cols['desc']), pno)
                cols['desc'] = []
            if current is None:
                continue
            for c in codes:
                current['codes'].append({'code': c, 'page': pno, 'top': round(line['top'], 1)})
            d = ' '.join(cols['desc']).strip()
            if d:
                if d.startswith('-'):
                    level = len(re.match(r'^[-\s]+', d).group(0).replace(' ', ''))
                    current['items'].append({'level': level, 'text': d.lstrip('- ').strip()})
                elif current['items']:
                    current['items'][-1]['text'] += ' ' + d
                else:
                    current['heading_text'].append(d)
            region = cols['gen'] + cols['mfn']
            g = ''
            if region:
                n = len(region)
                joined = ''.join(region)
                half = len(joined) // 2
                if len(joined) % 2 == 0 and joined[:half] == joined[half:]:
                    g = respace(joined[:half]); mfn_txt = g
                elif n % 2 == 0 and region[:n // 2] == region[n // 2:]:
                    g = ' '.join(region[:n // 2]); mfn_txt = g
                else:
                    g = ' '.join(cols['gen']).strip(); mfn_txt = ' '.join(cols['mfn']).strip()
                    if not g:
                        g = mfn_txt
            if g:
                prev = current['rates'][-1]['raw'].rstrip() if current['rates'] else ''
                cont = prev and (re.search(r'(\+|\bor|/|\band|whichever|greater|of)$', prev, re.I)
                                 or re.match(r'^(Excise|whichever|is|greater|Kg|kg|L|litre|m2|m3|u)\b', g))
                if cont:
                    current['rates'][-1]['raw'] = prev + ' ' + g
                elif RATE_START.match(g) or 'Excise' in g:
                    current['rates'].append({'raw': g, 'page': pno, 'top': round(line['top'], 1)})
                elif current['rates']:
                    current['rates'][-1]['raw'] = prev + ' ' + g
            q = ' '.join(cols['qty']).strip()
            if q:
                current['units'].append(q)
    flush()

json.dump(blocks, open(f'{OUT}/si203_2022_blocks.json', 'w', encoding='utf-8'), ensure_ascii=False)
# ── align each heading block ───────────────────────────────────────────────
lines, review = [], []
for b in blocks:
    htext = re.sub(r'\s+', ' ', ' '.join(b['heading_text'])).strip()
    leaves, path_stack = [], []
    for it in b['items']:
        txt = re.sub(r'\s+', ' ', it['text']).strip()
        while path_stack and path_stack[-1]['level'] >= it['level']:
            path_stack.pop()
        if txt.endswith(':'):
            path_stack.append({'level': it['level'], 'text': txt.rstrip(': ').strip()})
        else:
            leaves.append({'text': txt, 'level': it['level'], 'path': [p['text'] for p in path_stack]})
    if not b['items'] and len(b['codes']) == 1:
        leaves = [{'text': htext, 'level': 0, 'path': []}]
    nc, nr, nl = len(b['codes']), len(b['rates']), len(leaves)
    aligned = nc == nr == nl and nc > 0
    if not aligned:
        review.append({'heading': b['heading'], 'page': b['page'], 'codes': nc, 'rates': nr, 'leaves': nl,
                       'code_list': [c['code'] for c in b['codes']]})
    for i, c in enumerate(b['codes']):
        r = b['rates'][i] if i < nr and nc == nr else None
        lf = leaves[i] if aligned else None
        mfn = None
        lines.append({
            'schedule': b['schedule'],
            'hs_code': c['code'].replace('.', ''),
            'hs_display': c['code'],
            'heading': b['heading'],
            'heading_text': htext,
            'path': (lf['path'] if lf else []),
            'description': (lf['text'] if lf else None),
            'general_rate_raw': (r['raw'] if r else None),
            'mfn_rate_raw': mfn,
            'page': (r['page'] if r else c['page']),
            'aligned': aligned,
            'rate_aligned': nc == nr,
        })

json.dump({'source': 'SI 203 of 2022, Customs and Excise (Tariff) Notice, 2022 (Veritas copy, tariff_book.pdf)',
           'lines': lines}, open(f'{OUT}/si203_2022_lines.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
json.dump(review, open(f'{OUT}/si203_2022_review.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(notes, open(f'{OUT}/si203_2022_notes.json', 'w', encoding='utf-8'), ensure_ascii=False)
codes = [l['hs_code'] for l in lines if l['schedule'] == 1]
print(json.dumps({**stats, 'headings': len(blocks), 'lines': len(lines), 'unique_codes': len(set(codes)),
                  'first_schedule_lines': len(codes), 'fully_aligned_lines': sum(l['aligned'] for l in lines if l['schedule'] == 1),
                  'rate_aligned_lines': sum(l['rate_aligned'] for l in lines if l['schedule'] == 1),
                  'headings_for_review': len(review), 'notes_chapters': len(notes)}))
