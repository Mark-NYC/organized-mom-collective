"""
Swash extension for WindSong glyphs: grow a letter's OWN entry or exit stroke into a long pointed-pen swash.

The native stroke is followed back from its tip to a cross-section a short distance inside the letter. There
the original tip is cut off and a new stroke continues with exactly the same direction and the same width, so
the join is the letter's own stroke angle and thickness. The new stroke is written with the pointed-pen rule
the rest of the font follows: hairline on up and sideways strokes, a gradual swell where the pen travels
downward, fading to a fine point.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import pathops
from fontTools.pens.recordingPen import RecordingPen

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'omc-signature'))
from pen import fit_contour  # noqa: E402  (shared Schneider curve fitter)


# ------------------------------------------------------------------------------------------- geometry helpers

def _sub(a, b): return (a[0] - b[0], a[1] - b[1])
def _add(a, b): return (a[0] + b[0], a[1] + b[1])
def _mul(a, k): return (a[0] * k, a[1] * k)
def _len(a): return math.hypot(a[0], a[1])
def _norm(a):
    d = _len(a) or 1.0
    return (a[0] / d, a[1] / d)


def _smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def flatten(glyphset, name, step=1.0):
    """Glyph outline -> closed polylines, uniformly resampled every `step` units."""
    rec = RecordingPen()
    glyphset[name].draw(rec)
    polys, cur, pos = [], [], None

    def quad(p0, q, p1):
        n = max(2, int(_len(_sub(q, p0)) + _len(_sub(p1, q))) // 2)
        for i in range(1, n + 1):
            t = i / n
            a = _add(_mul(p0, (1 - t) ** 2), _mul(q, 2 * t * (1 - t)))
            cur.append(_add(a, _mul(p1, t * t)))

    for op, args in rec.value:
        if op == 'moveTo':
            cur, pos = [args[0]], args[0]
        elif op == 'lineTo':
            cur.append(args[0]); pos = args[0]
        elif op == 'qCurveTo':
            pts = list(args)
            if pts[-1] is None:  # all off-curve closed contour
                pts = pts[:-1]
            on = pts[-1]
            offs = pts[:-1]
            p0 = pos
            for i, q in enumerate(offs):
                nxt = on if i == len(offs) - 1 else _mul(_add(q, offs[i + 1]), 0.5)
                quad(p0, q, nxt); p0 = nxt
            pos = on
        elif op == 'curveTo':
            c1, c2, p1 = args
            for i in range(1, 25):
                t = i / 24; u = 1 - t
                cur.append((u**3 * pos[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t**3 * p1[0],
                            u**3 * pos[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t**3 * p1[1]))
            pos = p1
        elif op in ('closePath', 'endPath'):
            if len(cur) > 2:
                polys.append(_resample(cur, step))
            cur = []
    return polys


def _resample(poly, step):
    pts = poly + [poly[0]]
    out = [pts[0]]
    carry = 0.0
    for a, b in zip(pts, pts[1:]):
        d = _len(_sub(b, a))
        s = step - carry
        while s <= d:
            out.append(_add(a, _mul(_sub(b, a), s / d)))
            s += step
        carry = d - (s - step)
    if _len(_sub(out[-1], out[0])) < step * 0.5:
        out.pop()
    return out


def tips(polys, step=1.0, reach=12.0, max_angle=62.0, max_width=12.5):
    """Stroke terminals: places where the outline turns back on itself in a hairpin."""
    k = max(2, int(reach / step))
    found = []
    for ci, poly in enumerate(polys):
        n = len(poly)
        if n < 4 * k:
            continue
        cand = []
        for i in range(n):
            p, a, b = poly[i], poly[(i - k) % n], poly[(i + k) % n]
            va, vb = _norm(_sub(a, p)), _norm(_sub(b, p))
            ang = math.degrees(math.acos(max(-1, min(1, va[0] * vb[0] + va[1] * vb[1]))))
            if ang < max_angle and _len(_sub(a, b)) < max_width:
                cand.append((ang, i))
        # one tip per hairpin cluster: the sharpest
        cand.sort()
        taken = []
        for ang, i in cand:
            if all(min(abs(i - j), n - abs(i - j)) > 6 * k for j in taken):
                taken.append(i)
                found.append((ci, i, ang))
    return found


def _mid_at(poly, i, dist, step=1.0, window=60):
    """Cross-section `dist` units back from the tip at i: point on one side, nearest point on the other side."""
    n = len(poly)
    ia = (i + int(round(dist / step))) % n
    pa = poly[ia]
    guess = (i - int(round(dist / step))) % n
    win = max(1, min(window, int(dist / step * 0.6)))
    ib = min(((guess + j) % n for j in range(-win, win + 1)), key=lambda j: S_len(pa, poly[j]))
    return ia, ib, pa, poly[ib]


def S_len(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def cross_section(poly, i, dist, step=1.0):
    """Centre, width, outward direction and outline indices of the stroke `dist` units back from the tip."""
    ia, ib, a, b = _mid_at(poly, i, dist, step)
    mid = _mul(_add(a, b), 0.5)
    _, _, a2, b2 = _mid_at(poly, i, max(2.0, dist - 8), step)
    out = _norm(_sub(_mul(_add(a2, b2), 0.5), mid))
    return mid, _len(_sub(a, b)), out, a, b, ia, ib


def lowest_section(poly, i, max_dist=700, step=1.0):
    """Arc distance from the tip to the lowest point of the stroke's centreline (used to unroll entry curls)."""
    best = None
    for d in range(12, max_dist, 4):
        ia, ib, a, b = _mid_at(poly, i, d, step)
        if S_len(a, b) > 70:
            break
        y = (a[1] + b[1]) / 2
        if best is None or y < best[1]:
            best = (d, y)
    return best[0]


# ------------------------------------------------------------------------------------------- centreline

def hermite(knots, step=2.0):
    """knots: [(point, direction, (m_in, m_out) or None)] -> samples (x, y, tx, ty, s)."""
    samples, s = [], 0.0
    for (p0, d0, m0), (p1, d1, m1) in zip(knots, knots[1:]):
        chord = _len(_sub(p1, p0))
        a = (m0[1] if m0 else 0.55) * chord
        b = (m1[0] if m1 else 0.55) * chord
        c1 = _add(p0, _mul(_norm(d0), a / 1.0 / 3 * 2))
        c2 = _sub(p1, _mul(_norm(d1), b / 1.0 / 3 * 2))
        n = max(8, int(chord / step))
        prev = None
        for j in range(0 if not samples else 1, n + 1):
            t = j / n; u = 1 - t
            x = u**3 * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t**3 * p1[0]
            y = u**3 * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t**3 * p1[1]
            dx = 3 * u * u * (c1[0] - p0[0]) + 6 * u * t * (c2[0] - c1[0]) + 3 * t * t * (p1[0] - c2[0])
            dy = 3 * u * u * (c1[1] - p0[1]) + 6 * u * t * (c2[1] - c1[1]) + 3 * t * t * (p1[1] - c2[1])
            if samples:
                s += _len(_sub((x, y), samples[-1][:2]))
            tx, ty = _norm((dx, dy))
            samples.append((x, y, tx, ty, s))
    return samples


def widths(smp, w0, hair, peak, writing_reversed, tip=1.4, blend=70.0, taper=0.32, smooth=40.0):
    """Pointed-pen width along the new stroke. Starts at the native stroke width w0."""
    total = smp[-1][4]
    raw = []
    for (_, _, tx, ty, s) in smp:
        down = ty if writing_reversed else -ty      # +1 when the pen travels straight down
        u = s / total
        belly = 0.45 * math.sin(math.pi * max(0.0, min(1.0, (u - 0.12) / 0.6)))
        raw.append(min(1.0, _smooth(0.0, 0.7, down) + belly))
    sm = []
    for i, (_, _, _, _, si) in enumerate(smp):
        acc = wsum = 0.0
        for j in range(max(0, i - 200), min(len(smp), i + 200)):
            d = smp[j][4] - si
            if abs(d) > smooth * 2.5:
                continue
            w = math.exp(-(d / smooth) ** 2)
            acc += raw[j] * w; wsum += w
        sm.append(acc / wsum)
    out = []
    for (_, _, _, _, s), p in zip(smp, sm):
        w = hair + (peak - hair) * p
        f = _smooth(0, 1, s / blend)                 # native width at the join, pen width after
        w = w0 * (1 - f) + w * f
        e = (total - s) / (taper * total)            # fade to a fine point
        if e < 1:
            w = tip + (w - tip) * _smooth(0, 1, e)
        out.append(max(w, tip))
    return out


def ribbon(smp, ws):
    left, right = [], []
    for (x, y, tx, ty, _), w in zip(smp, ws):
        nx, ny = -ty, tx
        left.append((x + nx * w / 2, y + ny * w / 2))
        right.append((x - nx * w / 2, y - ny * w / 2))
    x, y, tx, ty, _ = smp[-1]
    r = ws[-1] / 2
    cap = []
    a0 = math.atan2(tx * 0 + ty * 0 + (-tx), 0)  # unused
    base = math.atan2(-tx, ty)  # angle of the left normal
    for k in range(1, 8):
        a = base - math.pi * k / 8
        cap.append((x + r * math.cos(a), y + r * math.sin(a)))
    return left + cap + right[::-1]


def poly_path(poly, err=0.3, corner=80.0):
    path = pathops.Path()
    pen = path.getPen()
    segs = fit_contour(poly, err=err, corner_deg=corner)
    if not segs:
        return path
    pen.moveTo(segs[0][0])
    for _, c1, c2, p1 in segs:
        pen.curveTo(c1, c2, p1)
    pen.closePath()
    return path


def section_at(poly, c, d):
    """Cross-section through centre point c, perpendicular to the outward direction d: the two outline
    crossings nearest c. Returns (mid, width, a, b, ia, ib)."""
    nx, ny = -d[1], d[0]
    n = len(poly)
    hits = []
    for j in range(n):
        p, q = poly[j], poly[(j + 1) % n]
        sp = (p[0] - c[0]) * d[0] + (p[1] - c[1]) * d[1]
        sq = (q[0] - c[0]) * d[0] + (q[1] - c[1]) * d[1]
        if (sp <= 0 < sq) or (sq <= 0 < sp):
            t = sp / (sp - sq)
            x = (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
            off = (x[0] - c[0]) * nx + (x[1] - c[1]) * ny
            if abs(off) < 90:
                hits.append((off, j, x))
    pos = min((h for h in hits if h[0] > 0), key=lambda h: h[0])
    neg = max((h for h in hits if h[0] <= 0), key=lambda h: h[0])
    a, b = pos[2], neg[2]
    return _mul(_add(a, b), 0.5), _len(_sub(a, b)), a, b, pos[1], neg[1]
