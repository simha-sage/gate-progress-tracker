#!/usr/bin/env python3
"""Builds the question index from the GATE Overflow PDFs.

    python3 tools/build_index.py FOLDER

FOLDER holds v1.pdf, v2.pdf and v3.pdf. Needs poppler, numpy, pillow and pypdf.
The index has no question text: only where each question is on the page, its
answer, and how to re-wrap its words on a narrow screen. The app draws the
questions from the user's own copy of the PDFs.
"""
import html, json, os, re, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
import pypdf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from topic_map import MAP

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app/src/main/assets')
S = 2                       # analysis pixels per point
LEFT, RIGHT = 50, 560       # text area
MAX_LINE = 23               # taller rows are figures, matrices or piecewise formulas: never wrapped
QR = (521.5, 558)             # QR code beside the first lines of each question
LABEL = re.compile(r'^(\(?[A-Ea-e1-9]\)|[A-Ea-e]\.|[ivxIVX]+\.|\(?[ivxIVX]+\)|\d+\.|[•●○–-])$')
PRIMARY_ID = re.compile(r'gateoverflow\.in/(\d+)(/|$)')

def read_words(pdf):
    with tempfile.NamedTemporaryFile(suffix='.xml') as f:
        subprocess.run(['pdftotext', '-bbox', pdf, f.name], check=True)
        pages = []
        for l in open(f.name, errors='replace'):
            if '<page ' in l: pages.append([])
            m = re.search(r'<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">(.*?)</word>', l)
            if m: pages[-1].append((*map(float, m.groups()[:4]), html.unescape(m[5])))
    return pages

def lines(words):
    out = []
    for w in sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0])):
        c = (w[1] + w[3]) / 2
        if out and abs(out[-1][0] - c) < 3: out[-1][1].append(w)
        else: out.append((c, [w]))
    return [sorted(x[1]) for x in out]

def find_questions(pdf, pages):
    reader, qs, answers, sections, mode = pypdf.PdfReader(pdf), [], {}, {}, ''
    for pn, words in enumerate(pages):
        keys = []
        for L in lines(words):
            t = ' '.join(w[4] for w in L)
            y0, y1 = min(w[1] for w in L), max(w[3] for w in L)
            m = re.match(r'^(\d+\.\d+\.\d+) (.+)$', t)
            if m and ':' in t and mode != 'keys' and L[0][0] < 60:
                mode = 'q'; qs.append(dict(no=m[1], title=m[2], p=pn, top=y1 + 4, head=y0, end=None, tags='', go=None, e=False))
            elif t == 'Answer Keys':
                mode = 'keys'
                if qs[-1]['end'] is None: qs[-1]['end'] = (pn, y0 - 4)
            elif pn > 5 and (m := re.match(r'^(\d+(?:\.\d+)?) (.+?) \((\d+)\)$', t)):
                sections[m[1]] = (m[2], int(m[3])); mode = 'section'
            elif mode == 'keys':
                keys += [w for w in L if re.match(r'^\d+\.\d+\.\d+$', w[4])]
            elif mode == 'q':
                q = qs[-1]
                # One page lacks the "Answer key" button, so the tag line ends a question too.
                if re.match(r'^gate[\w&]*-?\d{4}', t) and y1 - y0 < 8 and q['end'] is None:
                    q['end'], q['tags'] = (pn, y0 - 1), t
                elif t.startswith('Answer key') and q['end'] is None: q['end'] = (pn, y0 - 2)
                elif q['end'] and not q.get('closed') and not t.startswith('Answer key'): q['tags'] += ' ' + t
                if t.startswith('Answer key'): q['closed'] = True
                if re.match(r'^E\.', t) and q['end'] is None: q['e'] = True
        if mode == 'keys' or keys:
            # A long answer wraps inside its cell, so match on position, not on the text line.
            cells = {k[4]: [] for k in keys}
            for w in words:
                near = [k for k in keys if abs(k[1] + k[3] - w[1] - w[3]) < 15 and k[2] < w[0]]
                if w not in keys and near: cells[max(near)[4]].append(w)
            for k, ws in cells.items(): answers[k] = ''.join(w[4] for l in lines(ws) for w in l)
        for a in reader.pages[pn].get('/Annots') or []:
            a = a.get_object(); uri = str((a.get('/A') or {}).get('/URI', '')); m = PRIMARY_ID.search(uri)
            if not m: continue
            y = 842 - (float(a['/Rect'][1]) + float(a['/Rect'][3])) / 2
            for q in qs[-12:]:
                if q['p'] == pn and abs(q['head'] + 5 - y) < 8 and not q['go']: q['go'] = int(m[1])
    return qs, answers, sections

def spans(mask, gap):
    """Runs of True, joined across gaps shorter than `gap`."""
    idx = np.flatnonzero(mask)
    if not len(idx): return []
    cut = np.flatnonzero(np.diff(idx) > gap)
    return list(zip(idx[np.r_[0, cut + 1]], idx[np.r_[cut, len(idx) - 1]] + 1))

def longest_run(band):
    """Longest unbroken horizontal stroke, in pixels: long ones are table and box borders."""
    best = 0
    for row in band[band.mean(axis=1) > .25]:
        edges = np.flatnonzero(np.diff(np.r_[0, row.astype(np.int8), 0]))
        if len(edges): best = max(best, int((edges[1::2] - edges[::2]).max()))
    return best

def split_touching(ink, a, b, words):
    """Text lines that touch (a tall symbol, a descender) are cut where the least ink is."""
    text = lines(words)
    if len(text) < 2 or longest_run(ink[a:b]) > 150 * S: return [(a, b)]
    cuts = [a]
    for up, low in zip(text, text[1:]):
        lo = int(np.median([w[3] for w in up]) * S) - 5; hi = int(np.median([w[1] for w in low]) * S) + 6
        lo, hi = max(lo, cuts[-1] + 4), min(hi, b - 4)
        if hi <= lo: return [(a, b)]
        cost = ink[lo:hi].sum(axis=1); at = int(cost.argmin())
        if cost[at] > 0: return [(a, b)]
        cuts.append(lo + at)
    return list(zip(cuts, cuts[1:] + [b]))

def layout(args):
    """One question -> [page, rows]. Row: [y, h, drop, x, new, pieces] to wrap, or [y, h, x, w] to keep whole."""
    pdf, q, pages = args
    out, prev = [], None
    p1, y_end = q['end']
    for p in range(q['p'], p1 + 1):
        y0, y1 = (q['top'] if p == q['p'] else 40), (y_end if p == p1 else 800)
        if y1 - y0 < 5: continue
        ink = np.asarray(Image.open(f'{pdf}.d/{p + 1}.png')) < 245
        ink = ink[:, LEFT * S:RIGHT * S].copy()
        qr = p == q['p']
        if qr: ink[:int((q['top'] + 36) * S), int((QR[0] - LEFT) * S):] = False
        ink[:int(y0 * S)] = False; ink[int(y1 * S):] = False
        rows, words = [], [w for w in pages[p] if y0 - 2 <= w[1] and w[3] <= y1 + 3]
        bands = []
        for a, b in spans(ink.any(axis=1), 2):
            bands += split_touching(ink, a, b, [w for w in words if a / S - 1 < (w[1] + w[3]) / 2 < b / S + 1 and w[0] < 556])
        # Overbars, dots and lone superscripts belong to the line below (or above, for underlines).
        def scrap(b): return (b[1] - b[0]) < 4.5 * S and not any(b[0] / S - 2 < (w[1] + w[3]) / 2 < b[1] / S + 2 and w[0] < 556 for w in words)
        joined = []
        for n, b in enumerate(bands):
            if joined and joined[-1][2] and b[0] - joined[-1][1] < 6 * S: joined[-1] = [joined[-1][0], b[1], scrap(b)]
            elif joined and scrap(b) and b[0] - joined[-1][1] < 2 * S: joined[-1][1] = b[1]
            else: joined.append([b[0], b[1], scrap(b)])
        for a, b, _ in joined:
            band = ink[a:b]; xs = np.flatnonzero(band.any(axis=0))
            if not len(xs): continue
            x0, x1 = xs[0], xs[-1] + 1
            ya, yb = a / S, b / S
            inside = [w for w in words if ya - 3 < (w[1] + w[3]) / 2 < yb + 3 and w[0] < 556]
            text = lines(inside)
            ruled = longest_run(band) > 150 * S and b - a > 6 * S
            if yb - ya > MAX_LINE or len(text) > 1 or ruled:
                rows.append([ya, yb - ya, LEFT + x0 / S, (x1 - x0) / S]); prev = None; continue
            base = max((w[3] for w in inside), default=yb)
            # The top of the font box, so that lines sit evenly whatever letters they hold.
            top = min([ya] + [w[1] + 1 for w in inside]); bottom = max(yb, base)
            pieces = [(LEFT + c / S - .3, LEFT + d / S + .3) for c, d in spans(band.any(axis=0), 1.9 * S)]
            limit = 519 if qr and ya < q['top'] + 36 else 556
            first = text[0][0][4] if text and abs(text[0][0][0] - pieces[0][0]) < 4 else ''
            # Same paragraph only if the next word could not have fitted on the line before.
            fits = prev is None or prev[0] + 3 + pieces[0][1] - pieces[0][0] < prev[1]
            new = fits or bool(LABEL.match(first)) or ya - prev[2] > 9
            # Options set side by side each start their own line.
            starts = [w[0] for w in inside if LABEL.match(w[4])]
            groups = [[pieces[0]]]
            for u, v in zip(pieces, pieces[1:]):
                if v[0] - u[1] > 12 and any(abs(v[0] - x) < 4 for x in starts): groups.append([])
                groups[-1].append(v)
            # Words far apart are captions or columns: keep their places.
            if any(v[0] - u[1] > 40 for g in groups for u, v in zip(g, g[1:])):
                rows.append([ya, yb - ya, pieces[0][0], pieces[-1][1] - pieces[0][0], 'caption']); prev = None; continue
            for n, g in enumerate(groups):
                rows.append([top, bottom - top, bottom - base, g[0][0] if n == 0 else groups[0][0][0], int(new or n > 0), g])
            prev = (pieces[-1][1], limit, yb)
        if rows: out.append([p, rows])
        if prev: prev = (prev[0], prev[1], 40)
    # A figure directly under another with a hairline gap is one figure.
    for _, rows in out:
        i = 1
        while i < len(rows):
            a, b = rows[i - 1], rows[i]
            if len(a) < 6 and len(b) < 6 and b[0] - a[0] - a[1] < (12 if len(a) + len(b) > 8 else 4):
                del a[4:]; x = min(a[2], b[2]); a[3] = max(a[2] + a[3], b[2] + b[3]) - x; a[2] = x; a[1] = b[0] + b[1] - a[0]; del rows[i]
            else: i += 1
        for r in rows:
            if len(r) == 5: del r[4]
    return out

def pack(pages):
    """Points x 10 as integers; pieces become x-gap/width pairs."""
    t = lambda v: int(round(v * 10))
    res = []
    for p, rows in pages:
        R = []
        for r in rows:
            if len(r) == 4: R.append([t(v) for v in r]); continue
            x, flat = t(r[5][0][0]), []
            for a, b in r[5]: flat += [t(a) - x, t(b) - t(a)]; x = t(b)
            R.append([t(r[0]), t(r[1]), t(r[2]), t(r[5][0][0]), r[4], flat] + ([t(r[3])] if t(r[3]) != t(r[5][0][0]) else []))
        res.append([p, R])
    return res

def kind(q, a):
    """Returns (type, answer). Types: m one option, s several, n number, t true/false, r reveal only."""
    a = a.replace(',', ';') if re.fullmatch(r'[A-E](,[A-E])+', a) else a
    year = int((re.search(r'(19|20)\d\d', q['title']) or [0])[0])
    if re.fullmatch(r'[A-E](;[A-E])*', a):
        multi = 'multiple-selects' in q['tags'] or (';' in a and year < 2000)
        return ('s' if multi else 'm'), a
    if a in ('True', 'False'): return 't', a
    num = r'-?\d*\.?\d+'
    if re.fullmatch(rf'{num}(:{num})?(;{num}(:{num})?)*', a): return 'n', a
    return 'r', '' if a in ('N/A', 'TBA', 'X', '') else a

def main(folder):
    meta, cov = [], [0, 0]
    for v in '123':
        pdf = os.path.join(folder, f'v{v}.pdf')
        pages = read_words(pdf)
        qs, answers, sections = find_questions(pdf, pages)
        assert all(q['end'] and q['go'] and q['no'] in answers for q in qs), [q for q in qs if not (q['end'] and q['go'])][:3]
        for s, (name, n) in sections.items():
            if '.' in s: assert n == sum(q['no'].startswith(s + '.') for q in qs), s
        if not os.path.isdir(pdf + '.d'): raise SystemExit(f'Render pages first: see {pdf}.d')
        with ProcessPoolExecutor() as ex: layouts = list(ex.map(layout, [(pdf, q, pages) for q in qs], chunksize=20))
        lay = {}
        for q, L in zip(qs, layouts):
            ch, sec, _ = q['no'].split('.')
            if not re.search(r'(19|20)\d\d', q['title']): continue  # practice sets, not past papers
            subject, topics = MAP[f'{v}:{ch}']
            key = next((k for k, secs in topics.items() if int(sec) in secs), None)
            topic = (key if '.' in key else f'{subject}.{key}') if key else subject
            typ, ans = kind(q, answers[q['no']])
            title = re.sub(r'\s*\|\s*', ' ', q['title'] if q['title'].startswith('GATE') else q['title'].split(': ', 1)[1]).replace('Question: ', 'Q')
            meta.append([q['go'], int(v), topic, title, typ, ans] + ([1] if q['e'] else []))
            lay[q['go']] = pack(L)
            for _, R in L:
                for r in R: cov[len(r) == 4] += 1
        assert all(lay.values()), 'a question has no content'
        with open(f'{OUT}/q{v}.js', 'w') as f: f.write(f'LAYOUTS[{v}]=JSON.parse(\'{json.dumps(lay, separators=(",", ":"))}\');\n')
    assert len({m[0] for m in meta}) == len(meta), 'duplicate ids'
    with open(f'{OUT}/questions.js', 'w') as f:
        f.write('// Generated by tools/build_index.py. [id, volume, topic, source, type, answer, has option E]\n')
        f.write('globalThis.QUESTIONS = [\n' + ',\n'.join(json.dumps(m, separators=(',', ':')) for m in meta) + '\n];\n')
        f.write("if (typeof module !== 'undefined') module.exports = globalThis.QUESTIONS;\n")
    print('questions', len(meta), 'rows to wrap / keep whole', cov)

if __name__ == '__main__': main(sys.argv[1])
