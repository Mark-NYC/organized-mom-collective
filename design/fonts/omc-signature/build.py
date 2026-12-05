"""
Builds OMC Signature (OpenType CFF) from the skeletons in glyphs.py.

    python3 design/fonts/omc-signature/build.py [--out public/fonts/omc-signature/omc-signature.otf]

Glyph set per lowercase letter x (accented letters get the same set):
    x            low entry, native exit          (calt picks x.hj after b o v w)
    x.hj         high entry (after b o v w)
    x.init       beginning swash                 (ss01: first letter of a word)
    x.fina       ending swash, x.hj.fina         (ss01: last letter of a word)
    x.isol       beginning + ending swash        (ss01: a one-letter word)
    x.init2 / x.fina2 / x.hj.fina2 / x.isol2     long swashes (ss02)
    x.init3 / x.fina3 / x.hj.fina3 / x.isol3     extra-long swashes (ss03)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import pickle
import sys
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.dirname(__file__))

from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen

import pen as P
from pen import K, Knot, Stroke
from glyphs import ASC, DSC, HA, HY, JA, JY, XH, Letter, letters
from marks import ACCENTED, accent_strokes, punctuation

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache')
VERSION = '0.9'

# Swash lengths (font units of horizontal reach beyond the letter), per stylistic set.
SWASH = {'': 560, '2': 1050, '3': 1650}


# ------------------------------------------------------------------------------------------- variants

def entry_knots(kind: str, sw: str) -> list[Knot]:
    if kind == 'low':
        return [K(0, JY, JA)]
    if kind == 'high':
        return [K(0, HY, HA)]
    W = SWASH[sw]
    # Beginning swash: the pen lands far left with a small pressed hook, sweeps right in a long shallow belly just
    # under the baseline (gentle swell while it travels down), and rises into the letter on the ordinary join.
    # A calligrapher's entry swash: a hairline lead-in rising from below the baseline, one pressed downward
    # sweep (the swell) and a long hairline that climbs into the letter on the ordinary join.
    a = 34 + W * 0.02
    return [K(-W, a * 0.9, -6), K(-W * 0.56, -a * 0.75, 0, 1.15), K(-W * 0.2, 4, 20, 1.05), K(0, JY, JA)]


def exit_knots(letter: Letter, last: Knot, kind: str, sw: str) -> list[Knot]:
    if kind == 'low':
        return [K(letter.adv * XS + 30, JY, JA)]
    if kind == 'high':
        return [K(letter.adv * XS + 30, HY, HA)]
    W = SWASH[sw]
    x = last.x
    if letter.exit == 'high':
        return [K(x + W * 0.3, HY + 26, -2, 1.15), K(x + W, HY - 70 - W * 0.06, -10)]
    if letter.desc_tail:
        return [K(x + W * 0.36, -196, 4, 1.15), K(x + W, -236 - W * 0.02, -8)]
    # Ending swash: leaves the last downstroke along the baseline, lifts in a long gentle crest and settles.
    a = 30 + W * 0.025
    return [K(x + W * 0.38, a, 2, 1.15), K(x + W, -a * 0.35, -9)]


XS = 1.16


def widen(s: Stroke) -> Stroke:
    t = s.shifted(0)
    t.knots = [K(k.x * XS, k.y, k.a, k.t) for k in t.knots]
    return t


def variant_strokes(letter: Letter, entry: str, exit_: str, sw_in: str, sw_out: str) -> tuple[list[Stroke], float, float]:
    """Returns strokes, x shift applied (so ink starts near x=0), advance."""
    strokes = [widen(s) for s in letter.strokes]
    first = strokes[0]
    first.knots = entry_knots(entry, sw_in) + first.knots[1:]
    if entry == 'swash':
        W = SWASH[sw_in]
        first.start_taper = 90
        first.min_end = 0.5
        first.hair = 10
        first.swell_at = [(W * 0.10, W * 0.62, 0.42 if sw_in == '' else 0.5)]
    if exit_ == 'swash' and letter.tail_from:
        last = widen(Stroke(list(letter.tail_from), end_taper=260, min_end=0.15))
        strokes[-1] = last
    last = strokes[-1]
    tail = exit_knots(letter, last.knots[-1], exit_, sw_out)
    last.knots = last.knots + tail
    if exit_ == 'swash':
        W = SWASH[sw_out]
        last.end_taper = W * 0.45
        last.min_end = 0.12
        last.hair = 10
        last.swell_at = [(-W * 0.78, -W * 0.30, 0.42 if sw_out == '' else 0.5)]
    shift = SWASH[sw_in] if entry == 'swash' else 0.0
    adv = letter.adv * XS + 30
    if exit_ == 'swash':
        adv = last.knots[-1].x + 40
    return [s.shifted(shift) for s in strokes], shift, adv + shift


def letter_variants(L: dict[str, Letter]):
    """(glyph name, base letter, entry, exit, sw_in, sw_out)."""
    out = []
    for ch, letter in L.items():
        native = letter.exit
        out.append((ch, ch, 'low', native, '', ''))
        out.append((f'{ch}.hj', ch, 'high', native, '', ''))
        for sw in ('', '2', '3'):
            out.append((f'{ch}.init{sw}', ch, 'swash', native, sw, ''))
            out.append((f'{ch}.fina{sw}', ch, 'low', 'swash', '', sw))
            out.append((f'{ch}.hj.fina{sw}', ch, 'high', 'swash', '', sw))
            out.append((f'{ch}.isol{sw}', ch, 'swash', 'swash', sw, sw))
    return out


# ------------------------------------------------------------------------------------------- drawing

def _key(obj) -> str:
    return hashlib.sha256(pickle.dumps((obj, P.SLANT, P.THICK, P.HAIR, P.SMOOTH, open(P.__file__, 'rb').read()))).hexdigest()[:24]


def render_job(job):
    name, strokes, extras = job
    key = _key((strokes, extras))
    path = os.path.join(CACHE, key + '.pkl')
    if os.path.exists(path):
        with open(path, 'rb') as f:
            return name, pickle.load(f)
    pth = P.draw(strokes + extras)
    cont = P.outline(pth)
    os.makedirs(CACHE, exist_ok=True)
    with open(path, 'wb') as f:
        pickle.dump(cont, f)
    return name, cont


def jobs_for(L: dict[str, Letter]):
    jobs, meta = [], {}
    for name, ch, entry, exit_, swi, swo in letter_variants(L):
        letter = L[ch]
        strokes, shift, adv = variant_strokes(letter, entry, exit_, swi, swo)
        extras = [widen(e).shifted(shift) for e in letter.extras]
        jobs.append((name, strokes, extras))
        meta[name] = {'adv': adv, 'shift': shift, 'base': ch}
    # accented letters: same variants, plus the mark
    for uni, (name_base, base, mark) in ACCENTED.items():
        letter = L[base]
        for name, ch, entry, exit_, swi, swo in letter_variants({base: letter}):
            strokes, shift, adv = variant_strokes(letter, entry, exit_, swi, swo)
            extras = [widen(e).shifted(shift) for e in letter.extras if not (mark != 'cedilla' and base in 'ij')]
            extras += [m.shifted(shift) for m in accent_strokes(mark, letter)]
            vname = name_base + name[len(base):]
            jobs.append((vname, strokes, extras))
            meta[vname] = {'adv': adv, 'shift': shift, 'base': name_base}
    for name, (strokes, adv) in punctuation().items():
        jobs.append((name, strokes, []))
        meta[name] = {'adv': adv, 'shift': 0, 'base': name}
    return jobs, meta


# ------------------------------------------------------------------------------------------- features

def features(names: list[str]) -> str:
    bases = sorted({n.split('.')[0] for n in names if n.split('.')[0] in LETTER_NAMES})
    hexit = [b for b in bases if BASE_OF[b] in 'bovw']

    def cls(suffix: str, src=bases):
        return '[' + ' '.join(f'{b}{suffix}' for b in src) + ']'

    word = ' '.join(n for n in names if n.split('.')[0] in LETTER_NAMES) + ' quoteright quotesingle hyphen'
    lines = [f'@word = [{word}];', f'@lc = {cls("")};']
    for sw in ('', '2', '3'):
        lines.append(f'@lc_init{sw} = {cls(".init" + sw)};')
        lines.append(f'@lc_fina{sw} = {cls(".fina" + sw)};')
        lines.append(f'@lc_isol{sw} = {cls(".isol" + sw)};')
    # High join: any glyph of b o v w (and accented forms) whose exit is not a swash.
    hsrc = [n for n in names if n.split('.')[0] in hexit and 'fina' not in n and 'isol' not in n]
    lines.append(f'@hexit = [{" ".join(hsrc)}];')
    finas = [f'{b}.fina{sw}' for sw in ('', '2', '3') for b in bases]
    lines.append(f'@hj_src = [{" ".join([b for b in bases] + finas)}];')
    lines.append(f'@hj_dst = [{" ".join([b + ".hj" for b in bases] + [f.replace(".fina", ".hj.fina") for f in finas])}];')
    lines.append('''
lookup WordSpace {
  sub @word space' by space.word;
} WordSpace;''')
    for sw in ('3', '2', ''):
        lines.append(f'''
lookup Isol{sw} {{
  ignore sub @word @lc';
  ignore sub space.word @lc';
  ignore sub @lc' @word;
  ignore sub @lc' space.word;
  sub @lc' by @lc_isol{sw};
}} Isol{sw};
lookup Init{sw} {{
  ignore sub @word @lc';
  ignore sub space.word @lc';
  sub @lc' by @lc_init{sw};
}} Init{sw};
lookup Fina{sw} {{
  ignore sub @lc' @word;
  ignore sub @lc' space.word;
  sub @lc' by @lc_fina{sw};
}} Fina{sw};''')
    lines.append('''
lookup HighJoin {
  sub @hexit @hj_src' by @hj_dst;
} HighJoin;

feature calt { lookup HighJoin; } calt;
feature ss01 { featureNames { name "Beginning and ending swashes"; }; lookup WordSpace; lookup Isol; lookup Init; lookup Fina; } ss01;
feature ss02 { featureNames { name "Long beginning and ending swashes"; }; lookup WordSpace; lookup Isol2; lookup Init2; lookup Fina2; } ss02;
feature ss03 { featureNames { name "Extra-long beginning and ending swashes"; }; lookup WordSpace; lookup Isol3; lookup Init3; lookup Fina3; } ss03;
feature swsh { lookup WordSpace; lookup Isol; lookup Init; lookup Fina; } swsh;
feature init { lookup WordSpace; lookup Init; } init;
feature fina { lookup Fina; } fina;
feature isol { lookup WordSpace; lookup Isol; } isol;
''')
    return '\n'.join(lines)


LETTER_NAMES: set[str] = set()
BASE_OF: dict[str, str] = {}


def build(out: str, workers: int | None = None):
    L = letters()
    for ch in L:
        LETTER_NAMES.add(ch); BASE_OF[ch] = ch
    for uni, (name_base, base, mark) in ACCENTED.items():
        LETTER_NAMES.add(name_base); BASE_OF[name_base] = base
    jobs, meta = jobs_for(L)
    with ProcessPoolExecutor(workers) as ex:
        outlines = dict(ex.map(render_job, jobs, chunksize=4))
    order = ['.notdef', 'space', 'space.word'] + [j[0] for j in jobs if j[0] != 'space']
    fb = FontBuilder(1000, isTTF=False)
    fb.setupGlyphOrder(order)
    cmap = {0x20: 'space'}
    for ch in L:
        cmap[ord(ch)] = ch
    for uni, (name_base, base, mark) in ACCENTED.items():
        cmap[uni] = name_base
    cmap.update(PUNCT_CMAP)
    fb.setupCharacterMap(cmap)
    charstrings, metrics = {}, {}
    for name in order:
        pen = T2CharStringPen(0, None)
        if name in outlines:
            for segs, area in outlines[name]:
                pen.moveTo(_r(segs[0][0]))
                for (_, c1, c2, p1) in segs:
                    pen.curveTo(_r(c1), _r(c2), _r(p1))
                pen.closePath()
        adv = round(meta[name]['adv']) if name in meta else (250 if name.startswith('space') else 500)
        cs = pen.getCharString()
        charstrings[name] = cs
        metrics[name] = adv
    fb.setupCFF('OMCSignature-Regular', {'FullName': 'OMC Signature', 'FamilyName': 'OMC Signature', 'Weight': 'Regular'}, charstrings, {})
    lsb = {}
    for name in order:
        xs = [p[0] for segs, _ in outlines.get(name, []) for seg in segs for p in seg]
        lsb[name] = (metrics[name], math.floor(min(xs)) if xs else 0)
    fb.setupHorizontalMetrics(lsb)
    fb.setupHorizontalHeader(ascent=ASC + 260, descent=DSC - 160)
    fb.setupNameTable({
        'familyName': 'OMC Signature', 'styleName': 'Regular', 'uniqueFontIdentifier': f'OMC Signature {VERSION}',
        'fullName': 'OMC Signature', 'psName': 'OMCSignature-Regular', 'version': f'Version {VERSION}',
        'copyright': 'Copyright 2026 Organized Mom Collective. Original design.',
        'manufacturer': 'Organized Mom Collective', 'designer': 'Organized Mom Collective',
        'licenseDescription': 'Proprietary. Original typeface owned by Organized Mom Collective; see LICENSE.md.',
    })
    fb.setupOS2(sTypoAscender=ASC + 260, sTypoDescender=DSC - 160, usWinAscent=ASC + 480, usWinDescent=-(DSC - 420),
                sxHeight=XH, sCapHeight=700, achVendID='OMCC', fsType=0)
    fb.setupPost()
    fb.setupHead(unitsPerEm=1000, fontRevision=float(VERSION))
    addOpenTypeFeaturesFromString(fb.font, features(order))
    # reproducible bytes: fixed timestamps (the pinned SHA-256 must only change when outlines or features do)
    fixed = 3_000_000_000 + int(float(VERSION) * 1000)
    fb.font['head'].created = fb.font['head'].modified = fixed
    os.makedirs(os.path.dirname(out), exist_ok=True)
    fb.save(out)
    with open(os.path.join(HERE, 'omc-signature.glyphs.json'), 'w') as f:
        json.dump({'_font': {'slant': P.SLANT, 'joinY': JY, 'highJoinY': HY, 'xHeight': XH, 'version': VERSION},
                   'glyphs': {n: meta[n] for n in order if n in meta}}, f, indent=0, sort_keys=True)
    return out


def _r(p):
    return (round(p[0], 1), round(p[1], 1))


from marks import PUNCT_CMAP  # noqa: E402

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(HERE, '..', '..', '..', 'public', 'fonts', 'omc-signature', 'omc-signature.otf'))
    a = ap.parse_args()
    print(build(os.path.abspath(a.out)))
