"""
OMC Signature: a modified version of WindSong (SIL Open Font License 1.1) with long beginning and ending swashes.

  python3 design/fonts/omc-signature-ofl/build.py [--preview DIR]

WindSong's letters, joins and contextual forms are kept as they are. New glyphs are added for each lowercase
letter, at three swash lengths (1 short, 2 long, 3 extra long):
  x.ini{n}  word-initial: WindSong's own x.begin, its entry stroke grown into a long beginning swash
  x.fin{n}  word-final: the letter's default joining form, its exit stroke grown into a long ending swash
  x.iso{n}  a one-letter word: both
They are reached with OpenType stylistic sets ss01 / ss02 / ss03 (WindSong's own ss01-ss03 alternates are
replaced; its default contextual forms are unchanged). Only the first letter of the text and the last letter
get swashes, so a multi-word or hyphenated surname keeps its swashes on the outside.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

import pathops
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

import swash as S

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
SRC = HERE / 'source' / 'WindSong-Regular.ttf'
OUT = ROOT / 'public' / 'fonts' / 'omc-signature-ofl' / 'OMCSignature-Regular.ttf'
AZ = 'abcdefghijklmnopqrstuvwxyz'
LENGTHS = {'1': 520.0, '2': 960.0, '3': 1450.0}
PEAK = {'1': 34.0, '2': 40.0, '3': 44.0}
HAIR = 7.0
CUT = 26.0          # how far back from the native tip the new stroke takes over
XH = 268.0

# Per-letter choices made by eye on the review sheets: which native tip to grow, and small shape adjustments.
#   entry / exit: 'auto' = leftmost / rightmost stroke terminal; or an explicit (x, y) near the wanted tip
#   lift: raise (+) or lower (-) the swash's low sweep, in font units
TUNE: dict[str, dict] = json.loads((HERE / 'tuning.json').read_text()) if (HERE / 'tuning.json').exists() else {}


def glyph_path(gs, name) -> pathops.Path:
    p = pathops.Path()
    gs[name].draw(p.getPen())
    p.fillType = pathops.FillType.WINDING
    p.simplify(fix_winding=True, keep_starting_points=False)
    return p


def pick_tip(polys, side, near=None):
    found = S.tips(polys)
    if not found:
        raise ValueError('no stroke terminal')
    pt = lambda t: polys[t[0]][t[1]]
    if near:
        return min(found, key=lambda t: S._len(S._sub(pt(t), near)))
    return min(found, key=lambda t: pt(t)[0]) if side == 'entry' else max(found, key=lambda t: pt(t)[0])


def tail_knots(side, p0, d0, L, tune):
    """Centreline of the swash, from the join outward."""
    lift = tune.get('lift', 0.0)
    low = -0.028 * L + lift
    if side == 'exit':
        # writing direction = outward: rise a little on the native angle, roll over into a long downward
        # sweep (the pressured stroke), run out flat and finish with a slight lift.
        k1 = ((p0[0] + 0.7 * L, low), (1, 0), (0.75, 0.55))
        k2 = ((p0[0] + L, low + 0.05 * L), (1, 0.2), (0.6, 0.6))
        return [(p0, d0, (0.5, tune.get('reach', 0.42))), k1, k2]
    # entry, built outward to the left; the pen writes it from the far end in toward the letter.
    if 'at' in tune:
        low = min(low, p0[1] - 10) if not tune.get('level') else p0[1] - 0.01 * L
    k1 = ((p0[0] - 0.45 * L, low), (-1, 0), (0.6, 0.6))
    k2 = ((p0[0] - L, low + 0.1 * L + tune.get('far', 0.0)), (-1, 0.3), (0.6, 0.6))
    return [(p0, d0, (0.5, 0.55)), k1, k2]


def extend(gs, name, side, L, peak, tune):
    """`name` with its entry or exit stroke grown into a swash of length L. Returns a pathops path."""
    polys = S.flatten(gs, name)
    ci, i, _ = pick_tip(polys, side, tune.get('near'))
    cut = tune.get('cut', CUT)
    if cut == 'bottom':
        cut = S.lowest_section(polys[ci], i)
    mid, w0, out, a, b, ia, ib = S.cross_section(polys[ci], i, cut)
    if 'dir' in tune:                       # steer the outward direction (degrees)
        r = math.radians(tune['dir']); out = (math.cos(r), math.sin(r))
    if 'at' in tune:                        # cut through a chosen point of the stroke (unrolls entry curls)
        mid, w0, a, b, ia, ib = S.section_at(polys[ci], tuple(tune['at']), out)
    # remove the native tip from the outline: the part of the contour on the far side of the cross-section
    n = len(polys[ci])
    side1 = [polys[ci][(ib + 1 + j) % n] for j in range((ia - ib) % n)]   # from b round to a
    side2 = [polys[ci][(ia + 1 + j) % n] for j in range((ib - ia) % n)]   # from a round to b
    beyond = lambda pts: sum((p[0] - mid[0]) * out[0] + (p[1] - mid[1]) * out[1] for p in pts) / max(1, len(pts))
    tip_in_2 = beyond(side2) > beyond(side1) if 'at' in tune else ((i - ia) % n) <= ((ib - ia) % n)
    trimmed = (side1 if tip_in_2 else side2) + ([a, b] if not tip_in_2 else [b, a])
    base = pathops.Path()
    for j, poly in enumerate(polys):
        p = S.poly_path(trimmed if j == ci else poly, err=0.25, corner=40.0)
        base = pathops.op(base, p, pathops.PathOp.XOR) if j else p
    start = S._sub(mid, S._mul(out, 5))
    smp = S.hermite(tail_knots(side, start, out, L, tune))
    ws = S.widths(smp, w0, max(HAIR, min(w0, 12.0)), peak, writing_reversed=(side == 'entry'))
    tail = S.poly_path(S.ribbon(smp, ws))
    res = pathops.op(base, tail, pathops.PathOp.UNION)
    return res, {'w0': round(w0, 1), 'tip': [round(v) for v in polys[ci][i]], 'dir': [round(v, 2) for v in out]}


def to_ttglyph(path: pathops.Path, gs):
    tp = TTGlyphPen(gs)
    cp = Cu2QuPen(tp, max_err=0.4, reverse_direction=True)
    path.draw(cp)
    return tp.glyph()


def default_forms(font):
    """Glyph WindSong uses for each letter in running text (its calt is a plain one-to-one substitution)."""
    import uharfbuzz as hb
    f = hb.Font(hb.Face(hb.Blob.from_file_path(str(SRC))))
    order = font.getGlyphOrder()
    out = {}
    for c in AZ:
        b = hb.Buffer(); b.add_str(c); b.guess_segment_properties(); hb.shape(f, b, {})
        out[c] = order[b.glyph_infos[0].codepoint]
    return out


class _Glyphs:
    """Glyph set with extra in-memory outlines (so a swash glyph can be extended again)."""
    def __init__(self, gs): self.gs, self.extra = gs, {}
    def __getitem__(self, k): return self.extra[k] if k in self.extra else self.gs[k]
    def __contains__(self, k): return k in self.extra or k in self.gs


class _PathGlyph:
    def __init__(self, p): self.p = p
    def draw(self, pen): self.p.draw(pen)


NON_LETTER_JOINERS = ['space', 'quoteright', 'quotesingle', 'hyphen', 'period', 'uni2010', 'uni00A0', 'quoteleft']


def letter_glyphs(font):
    """Every glyph that is a letter or an alternate of one."""
    cmap = font.getBestCmap()
    import unicodedata
    base = {g for u, g in cmap.items() if unicodedata.category(chr(u)).startswith('L')}
    return sorted(base | {g for g in font.getGlyphOrder() if '.' in g and g.split('.')[0] in base})


def features(font, forms):
    order = set(font.getGlyphOrder())
    letters = [g for g in letter_glyphs(font)]
    joiners = [g for g in NON_LETTER_JOINERS if g in order]
    src = [c for c in AZ] + [forms[c] for c in AZ]
    fea = [f"@X = [{' '.join(letters + joiners)}];", f"@S = [{' '.join(src)}];"]
    for n in LENGTHS:
        for kind in ('iso', 'ini', 'fin'):
            fea.append(f"@{kind.upper()}{n} = [{' '.join(f'{c}.{kind}{n}' for c in AZ)} {' '.join(f'{c}.{kind}{n}' for c in AZ)}];")
    for n in LENGTHS:
        fea.append(f"lookup Iso{n} {{ ignore sub @X @S'; ignore sub @S' @X; sub @S' by @ISO{n}; }} Iso{n};")
        fea.append(f"lookup Ini{n} {{ ignore sub @X @S'; sub @S' by @INI{n}; }} Ini{n};")
        fea.append(f"lookup Fin{n} {{ ignore sub @S' @X; sub @S' by @FIN{n}; }} Fin{n};")
    for n, tag in zip(LENGTHS, ('ss01', 'ss02', 'ss03')):
        fea.append(f"feature {tag} {{ lookup Iso{n}; lookup Ini{n}; lookup Fin{n}; }} {tag};")
    return '\n'.join(fea)


def merge_gsub(font, fea):
    """Add our swash lookups to WindSong's GSUB without touching its own lookups (feaLib alone would replace it)."""
    import io
    from fontTools.ttLib.tables import otTables as ot
    tmp = TTFont(); buf = io.BytesIO(); font.save(buf); buf.seek(0); tmp = TTFont(buf)
    del tmp['GSUB']
    addOpenTypeFeaturesFromString(tmp, fea, tables=['GSUB'])
    new, old = tmp['GSUB'].table, font['GSUB'].table
    off = len(old.LookupList.Lookup)
    for lk in new.LookupList.Lookup:
        for st in lk.SubTable:
            for rec_name in ('SubstLookupRecord',):
                for r in getattr(st, rec_name, None) or []:
                    r.LookupListIndex += off
        old.LookupList.Lookup.append(lk)
    old.LookupList.LookupCount = len(old.LookupList.Lookup)
    ours = {fr.FeatureTag: fr for fr in new.FeatureList.FeatureRecord}
    for fr in ours.values():
        fr.Feature.LookupListIndex = [i + off for i in fr.Feature.LookupListIndex]
        fr.Feature.LookupCount = len(fr.Feature.LookupListIndex)
    recs = list(old.FeatureList.FeatureRecord)
    keep = [(i, fr) for i, fr in enumerate(recs) if fr.FeatureTag not in ours]
    merged = [fr for _, fr in keep] + list(ours.values())
    merged.sort(key=lambda fr: fr.FeatureTag)
    remap = {i: merged.index(fr) for i, fr in keep}
    added = [merged.index(fr) for fr in ours.values()]
    old.FeatureList.FeatureRecord = merged
    old.FeatureList.FeatureCount = len(merged)
    for sr in old.ScriptList.ScriptRecord:
        systems = ([sr.Script.DefaultLangSys] if sr.Script.DefaultLangSys else []) + [l.LangSys for l in sr.Script.LangSysRecord]
        for ls in systems:
            ls.FeatureIndex = sorted({remap[i] for i in ls.FeatureIndex if i in remap} | set(added))
            ls.FeatureCount = len(ls.FeatureIndex)


VERSION = '1.000'
FIXED_TIME = 3880000000   # deterministic head.created / modified


def rename(font):
    name = font['name']
    ws_copy = name.getDebugName(0)
    for rec in list(name.names):
        if rec.nameID in (1, 2, 3, 4, 5, 6, 16, 17, 0):
            name.removeNames(nameID=rec.nameID)
    name.setName(f"{ws_copy}\nModifications copyright 2026 Organized Mom Collective (OMC Signature swash glyphs)", 0, 3, 1, 0x409)
    for nid, val in {1: 'OMC Signature', 2: 'Regular', 3: f'{VERSION};OMC;OMCSignature-Regular', 4: 'OMC Signature Regular',
                     5: f'Version {VERSION}; modified from WindSong (SIL OFL 1.1)', 6: 'OMCSignature-Regular'}.items():
        name.setName(val, nid, 3, 1, 0x409)
    name.names = [r for r in name.names if r.platformID == 3]


def build(preview_dir=None):
    font = TTFont(SRC)
    gs = _Glyphs(font.getGlyphSet())
    forms = default_forms(font)
    glyf, hmtx = font['glyf'], font['hmtx']
    new_glyphs = {}
    report = {}
    for c in AZ:
        tune = TUNE.get(c, {})
        begin = tune.get('begin_glyph', f'{c}.begin')
        for n, L in LENGTHS.items():
            pk = PEAK[n]
            ini, ri = extend(gs, begin, 'entry', L, pk, tune.get('ini', {}))
            fin, rf = extend(gs, forms[c], 'exit', L, pk, tune.get('fin', {}))
            gs.extra['_tmp'] = _PathGlyph(ini)
            iso, rs = extend(gs, '_tmp', 'exit', L, pk, tune.get('iso', tune.get('fin', {})))
            new_glyphs[f'{c}.ini{n}'] = (ini, hmtx[begin][0])
            new_glyphs[f'{c}.fin{n}'] = (fin, hmtx[forms[c]][0])
            new_glyphs[f'{c}.iso{n}'] = (iso, hmtx[begin][0])
            report[f'{c}.ini{n}'] = ri; report[f'{c}.fin{n}'] = rf; report[f'{c}.iso{n}'] = rs
    order = font.getGlyphOrder() + list(new_glyphs)
    font.setGlyphOrder(order)
    for name, (path, adv) in new_glyphs.items():
        glyf[name] = to_ttglyph(path, gs)
        glyf[name].recalcBounds(glyf)
        hmtx[name] = (adv, glyf[name].xMin)
    merge_gsub(font, features(font, forms))
    rename(font)
    ymax = max(getattr(glyf[g], 'yMax', 0) for g in order); ymin = min(getattr(glyf[g], 'yMin', 0) for g in order)
    os2 = font['OS/2']
    os2.usWinAscent = max(os2.usWinAscent, ymax + 20); os2.usWinDescent = max(os2.usWinDescent, -ymin + 20)
    font['head'].created = font['head'].modified = FIXED_TIME
    font['head'].fontRevision = float(VERSION)
    return font, forms, report


if __name__ == '__main__':
    font, forms, report = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    font.save(OUT, reorderTables=True)
    font = TTFont(OUT); font.save(OUT)   # second pass: settle checksums deterministically
    (OUT.parent / 'OFL.txt').write_text((HERE / 'source' / 'OFL.txt').read_text())
    json.dump(report, open(HERE / '.cache' / 'report.json', 'w'), indent=1)
    print('ok', len(report), hashlib.sha256(OUT.read_bytes()).hexdigest())
