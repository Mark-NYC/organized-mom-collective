"""
OMC Signature pen engine.

Every glyph is drawn the way a calligrapher draws it: a centerline ("ductus") written with a flexible pointed
nib. Pressure, and so stroke width, comes from the direction of travel in the upright (pre-slant) frame:
downstrokes swell, upstrokes and sideways strokes are hairlines, and the swell rises and falls smoothly along
the stroke. Letters, joins and swashes are written with the same pen, which is what makes a swash belong to its
letter instead of looking attached afterward.

Pipeline per glyph: knots -> smooth spline (cubic) -> arc-length samples -> widths -> slant -> envelope quads and
round caps -> boolean union (skia-pathops) -> cubic curve fit (Schneider) -> CFF outline.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Iterable, Sequence

import pathops

# ------------------------------------------------------------------------------------------- house style
SLANT = 0.26            # horizontal shear per unit of height (~14.6 degrees)
THICK = 48.0            # full-pressure downstroke width, font units (UPM 1000)
HAIR = 8.5              # hairline width
SMOOTH = 22.0           # pressure smoothing window, font units of arc length


@dataclass
class Knot:
    x: float
    y: float
    a: float | None = None      # tangent direction in degrees (upright frame), None = automatic
    t: float = 1.0              # tension multiplier for handles leaving/entering this knot


def K(x: float, y: float, a: float | None = None, t: float = 1.0) -> Knot:
    return Knot(x, y, a, t)


@dataclass
class Stroke:
    knots: list[Knot]
    weight: float = 1.0          # multiplies the pressure swell (1 = full)
    start_taper: float = 0.0     # arc length over which the stroke grows from a fine point
    end_taper: float = 0.0       # arc length over which the stroke fades to a fine point
    min_end: float = 0.35        # tip width as a fraction of HAIR at a tapered end
    hair: float | None = None    # override hairline width
    swell_at: list[tuple[float, float, float]] = field(default_factory=list)  # (s0, s1, extra) arc-length extra pressure

    def shifted(self, dx: float, dy: float = 0.0) -> 'Stroke':
        return Stroke([Knot(k.x + dx, k.y + dy, k.a, k.t) for k in self.knots], self.weight, self.start_taper,
                      self.end_taper, self.min_end, self.hair, list(self.swell_at))


# ------------------------------------------------------------------------------------------- spline

def _dir(a: float) -> tuple[float, float]:
    r = math.radians(a)
    return math.cos(r), math.sin(r)


def spline(knots: Sequence[Knot]) -> list[tuple[tuple[float, float], ...]]:
    """Catmull-Rom-like spline with explicit tangent overrides; returns cubic segments (p0, c1, c2, p1)."""
    n = len(knots)
    if n < 2:
        raise ValueError('stroke needs two knots')
    tangents: list[tuple[float, float]] = []
    for i, k in enumerate(knots):
        if k.a is not None:
            tangents.append(_dir(k.a))
            continue
        if i == 0:
            dx, dy = knots[1].x - k.x, knots[1].y - k.y
        elif i == n - 1:
            dx, dy = k.x - knots[i - 1].x, k.y - knots[i - 1].y
        else:
            # centripetal-ish: weight neighbours by inverse chord so tight corners stay tight
            ax, ay = k.x - knots[i - 1].x, k.y - knots[i - 1].y
            bx, by = knots[i + 1].x - k.x, knots[i + 1].y - k.y
            la, lb = math.hypot(ax, ay) or 1, math.hypot(bx, by) or 1
            dx, dy = ax / la + bx / lb, ay / la + by / lb
        l = math.hypot(dx, dy) or 1
        tangents.append((dx / l, dy / l))
    segs = []
    for i in range(n - 1):
        p0, p1 = knots[i], knots[i + 1]
        d = math.hypot(p1.x - p0.x, p1.y - p0.y)
        # handle length: ~ chord/3, stretched for strongly turning segments (circle-friendly)
        t0, t1 = tangents[i], tangents[i + 1]
        cx, cy = (p1.x - p0.x) / (d or 1), (p1.y - p0.y) / (d or 1)
        turn = math.acos(max(-1, min(1, t0[0] * cx + t0[1] * cy))) + math.acos(max(-1, min(1, t1[0] * cx + t1[1] * cy)))
        h = d / 3 * (1 + 0.55 * min(turn, math.pi) / (math.pi / 2) * 0.5)
        h0, h1 = h * p0.t, h * p1.t
        segs.append(((p0.x, p0.y), (p0.x + t0[0] * h0, p0.y + t0[1] * h0), (p1.x - t1[0] * h1, p1.y - t1[1] * h1), (p1.x, p1.y)))
    return segs


def _bez(seg, u):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = seg
    v = 1 - u
    return (v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3,
            v * v * v * y0 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3)


def _bezd(seg, u):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = seg
    v = 1 - u
    return (3 * v * v * (x1 - x0) + 6 * v * u * (x2 - x1) + 3 * u * u * (x3 - x2),
            3 * v * v * (y1 - y0) + 6 * v * u * (y2 - y1) + 3 * u * u * (y3 - y2))


def sample(segs, step: float = 2.5) -> list[tuple[float, float, float, float, float]]:
    """Arc-length samples (x, y, tx, ty, s) in the upright frame."""
    out = []
    s = 0.0
    last = None
    for seg in segs:
        # dense pre-sampling then resample by arc length
        pts = [_bez(seg, j / 400) for j in range(401)]
        ders = [_bezd(seg, j / 400) for j in range(401)]
        for j, (p, d) in enumerate(zip(pts, ders)):
            if last is not None:
                s += math.hypot(p[0] - last[0], p[1] - last[1])
            last = p
            l = math.hypot(*d)
            if l < 1e-9:
                continue
            if not out or s - out[-1][4] >= step or (j == 400 and seg is segs[-1]):
                out.append((p[0], p[1], d[0] / l, d[1] / l, s))
    return out


# ------------------------------------------------------------------------------------------- pressure

def _smoothstep(e0: float, e1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def widths(stroke: Stroke, smp) -> list[float]:
    hair = stroke.hair if stroke.hair is not None else HAIR
    raw = []
    total = smp[-1][4] if smp else 0
    swells = [((s0 + total if s0 < 0 else s0), (s1 + total if s1 < 0 else s1), e) for s0, s1, e in stroke.swell_at]
    for (_, _, tx, ty, s) in smp:
        down = -ty                      # y up: moving down = positive
        p = _smoothstep(0.18, 0.92, down) * stroke.weight
        for s0, s1, extra in swells:
            if s0 <= s <= s1:
                m = math.sin(math.pi * (s - s0) / max(1e-6, s1 - s0))
                p += extra * m
        raw.append(p)
    # gaussian smoothing along arc length: the nib opens and closes gradually
    n = len(raw)
    sm = []
    for i in range(n):
        acc = wsum = 0.0
        si = smp[i][4]
        j = i
        while j >= 0 and si - smp[j][4] <= SMOOTH * 2.5:
            w = math.exp(-((si - smp[j][4]) / SMOOTH) ** 2)
            acc += raw[j] * w; wsum += w; j -= 1
        j = i + 1
        while j < n and smp[j][4] - si <= SMOOTH * 2.5:
            w = math.exp(-((smp[j][4] - si) / SMOOTH) ** 2)
            acc += raw[j] * w; wsum += w; j += 1
        sm.append(acc / wsum)
    total = smp[-1][4] if smp else 0
    out = []
    for (x, y, tx, ty, s), p in zip(smp, sm):
        w = hair + (THICK - hair) * max(0.0, p)
        if stroke.start_taper > 0 and s < stroke.start_taper:
            f = _smoothstep(0, 1, s / stroke.start_taper)
            w = hair * stroke.min_end + (w - hair * stroke.min_end) * f
        if stroke.end_taper > 0 and total - s < stroke.end_taper:
            f = _smoothstep(0, 1, (total - s) / stroke.end_taper)
            w = hair * stroke.min_end + (w - hair * stroke.min_end) * f
        out.append(w)
    return out


# ------------------------------------------------------------------------------------------- outline

def slant(x: float, y: float) -> tuple[float, float]:
    return x + SLANT * y, y


def _circle(cx: float, cy: float, r: float, n: int = 20):
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def _area(poly) -> float:
    a = 0.0
    for i in range(len(poly)):
        x0, y0 = poly[i]; x1, y1 = poly[(i + 1) % len(poly)]
        a += x0 * y1 - x1 * y0
    return a / 2


def stroke_polys(stroke: Stroke) -> list[list[tuple[float, float]]]:
    smp = sample(spline(stroke.knots))
    ws = widths(stroke, smp)
    L, R = [], []
    for (x, y, tx, ty, s), w in zip(smp, ws):
        X, Y = slant(x, y)
        # tangent after shear
        TX, TY = tx + SLANT * ty, ty
        l = math.hypot(TX, TY) or 1
        nx, ny = -TY / l, TX / l
        L.append((X + nx * w / 2, Y + ny * w / 2))
        R.append((X - nx * w / 2, Y - ny * w / 2))
    polys = []
    for i in range(len(L) - 1):
        q = [L[i], L[i + 1], R[i + 1], R[i]]
        if _area(q) < 0:
            q.reverse()
        polys.append(q)
    for i in (0, len(smp) - 1):
        X, Y = slant(smp[i][0], smp[i][1])
        c = _circle(X, Y, ws[i] / 2, 24)
        polys.append(c)
    return polys


def union(polys: Iterable[list[tuple[float, float]]]) -> pathops.Path:
    path = pathops.Path()
    pen = path.getPen()
    for poly in polys:
        if len(poly) < 3:
            continue
        if _area(poly) < 0:
            poly = list(reversed(poly))
        pen.moveTo(poly[0])
        for p in poly[1:]:
            pen.lineTo(p)
        pen.closePath()
    path.fillType = pathops.FillType.WINDING
    path.simplify(fix_winding=True)
    return path


def contours(path: pathops.Path) -> list[list[tuple[float, float]]]:
    out, cur = [], []
    for verb, pts in path:
        if verb == pathops.PathVerb.MOVE:
            if cur:
                out.append(cur)
            cur = [pts[0]]
        elif verb == pathops.PathVerb.LINE:
            cur.append(pts[0])
        elif verb == pathops.PathVerb.CLOSE:
            if cur:
                out.append(cur)
            cur = []
        else:  # curves should not occur (all inputs are polygons) but flatten defensively
            cur.extend(pts)
    if cur:
        out.append(cur)
    return out


# ------------------------------------------------------------------------------------------- curve fitting
# Philip J. Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems (1990).

def _sub(a, b): return (a[0] - b[0], a[1] - b[1])
def _add(a, b): return (a[0] + b[0], a[1] + b[1])
def _mul(a, k): return (a[0] * k, a[1] * k)
def _dot(a, b): return a[0] * b[0] + a[1] * b[1]
def _norm(a):
    l = math.hypot(*a) or 1
    return (a[0] / l, a[1] / l)


def _bezier_q(ctrl, t):
    return _bez(ctrl, t)


def _fit_cubic(pts, first, last, t1, t2, err, depth=0):
    n = last - first + 1
    if n == 2:
        d = math.hypot(*_sub(pts[last], pts[first])) / 3
        return [(pts[first], _add(pts[first], _mul(t1, d)), _add(pts[last], _mul(t2, d)), pts[last])]
    u = _chord_params(pts, first, last)
    bez = _generate(pts, first, last, u, t1, t2)
    mx, split = _max_err(pts, first, last, bez, u)
    if mx < err:
        return [bez]
    if mx < err * 4:
        for _ in range(6):
            u = [_reparam(bez, pts[first + i], u[i]) for i in range(n)]
            bez = _generate(pts, first, last, u, t1, t2)
            mx, split = _max_err(pts, first, last, bez, u)
            if mx < err:
                return [bez]
    split = max(first + 1, min(last - 1, split))
    tc = _norm(_sub(pts[split - 1], pts[split + 1]))
    return (_fit_cubic(pts, first, split, t1, tc, err, depth + 1) +
            _fit_cubic(pts, split, last, _mul(tc, -1), t2, err, depth + 1))


def _chord_params(pts, first, last):
    u = [0.0]
    for i in range(first + 1, last + 1):
        u.append(u[-1] + math.hypot(*_sub(pts[i], pts[i - 1])))
    tot = u[-1] or 1
    return [x / tot for x in u]


def _generate(pts, first, last, u, t1, t2):
    p0, p3 = pts[first], pts[last]
    C = [[0.0, 0.0], [0.0, 0.0]]
    X = [0.0, 0.0]
    for i, t in enumerate(u):
        v = 1 - t
        a1 = _mul(t1, 3 * v * v * t)
        a2 = _mul(t2, 3 * v * t * t)
        C[0][0] += _dot(a1, a1); C[0][1] += _dot(a1, a2); C[1][1] += _dot(a2, a2)
        tmp = _sub(pts[first + i], _add(_mul(p0, v * v * v + 3 * v * v * t), _mul(p3, 3 * v * t * t + t * t * t)))
        X[0] += _dot(a1, tmp); X[1] += _dot(a2, tmp)
    C[1][0] = C[0][1]
    det = C[0][0] * C[1][1] - C[1][0] * C[0][1]
    seg = math.hypot(*_sub(p3, p0))
    if abs(det) > 1e-12:
        al = (X[0] * C[1][1] - X[1] * C[0][1]) / det
        ar = (C[0][0] * X[1] - C[1][0] * X[0]) / det
    else:
        al = ar = seg / 3
    eps = 1e-6 * seg
    if al < eps or ar < eps or al > seg * 2 or ar > seg * 2:
        al = ar = seg / 3
    return (p0, _add(p0, _mul(t1, al)), _add(p3, _mul(t2, ar)), p3)


def _max_err(pts, first, last, bez, u):
    mx, split = 0.0, (last - first + 1) // 2 + first
    for i in range(1, len(u) - 1):
        p = _bez(bez, u[i])
        d = math.hypot(*_sub(p, pts[first + i]))
        if d > mx:
            mx, split = d, first + i
    return mx, split


def _reparam(bez, p, t):
    q = _bez(bez, t)
    d1 = _bezd(bez, t)
    # second derivative
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = bez
    v = 1 - t
    d2 = (6 * v * (x2 - 2 * x1 + x0) + 6 * t * (x3 - 2 * x2 + x1), 6 * v * (y2 - 2 * y1 + y0) + 6 * t * (y3 - 2 * y2 + y1))
    diff = _sub(q, p)
    num = _dot(diff, d1)
    den = _dot(d1, d1) + _dot(diff, d2)
    if abs(den) < 1e-12:
        return t
    return max(0.0, min(1.0, t - num / den))


def fit_contour(poly, err=0.6, corner_deg=38.0):
    """Closed polyline -> list of cubic segments, splitting at corners."""
    # drop near-duplicate points
    pts = []
    for p in poly:
        if not pts or math.hypot(p[0] - pts[-1][0], p[1] - pts[-1][1]) > 0.05:
            pts.append(p)
    if len(pts) > 2 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 0.05:
        pts.pop()
    n = len(pts)
    if n < 3:
        return []
    # corner detection with a small neighbourhood
    def turn(i):
        a = pts[(i - 1) % n]; b = pts[i]; c = pts[(i + 1) % n]
        v1 = _norm(_sub(b, a)); v2 = _norm(_sub(c, b))
        return math.degrees(math.acos(max(-1, min(1, _dot(v1, v2)))))
    corners = [i for i in range(n) if turn(i) > corner_deg]
    if not corners:
        # split a smooth closed loop at its leftmost point and halfway round
        i0 = min(range(n), key=lambda i: (pts[i][0], pts[i][1]))
        corners = [i0, (i0 + n // 2) % n]
        smooth_ends = True
    else:
        smooth_ends = False
    corners.sort()
    segs = []
    for ci, c0 in enumerate(corners):
        c1 = corners[(ci + 1) % len(corners)]
        idx = list(range(c0, c1 + 1)) if c1 > c0 else list(range(c0, n)) + list(range(0, c1 + 1))
        run = [pts[i] for i in idx]
        if len(run) < 2:
            continue
        if smooth_ends:
            t1 = _norm(_sub(pts[(c0 + 1) % n], pts[(c0 - 1) % n]))
            t2 = _norm(_sub(pts[(c1 - 1) % n], pts[(c1 + 1) % n]))
        else:
            t1 = _norm(_sub(run[min(2, len(run) - 1)], run[0])) if len(run) > 2 else _norm(_sub(run[1], run[0]))
            t2 = _norm(_sub(run[max(0, len(run) - 3)], run[-1])) if len(run) > 2 else _norm(_sub(run[-2], run[-1]))
        segs.extend(_fit_cubic(run, 0, len(run) - 1, t1, t2, err))
    return segs


# ------------------------------------------------------------------------------------------- smooth outline

def _unloop(pts):
    """Removes small self-intersection loops (offset fold-back on tight inner turns) from an open polyline."""
    out = list(pts)
    i = 0
    while i < len(out) - 3:
        a, b = out[i], out[i + 1]
        cut = None
        for j in range(i + 2, min(len(out) - 1, i + 80)):
            c, d = out[j], out[j + 1]
            x = _seg_intersect(a, b, c, d)
            if x is not None:
                cut = (j, x)
        if cut:
            j, x = cut
            out = out[:i + 1] + [x] + out[j + 1:]
        i += 1
    return out


def _seg_intersect(a, b, c, d):
    r = (b[0] - a[0], b[1] - a[1]); s = (d[0] - c[0], d[1] - c[1])
    den = r[0] * s[1] - r[1] * s[0]
    if abs(den) < 1e-12:
        return None
    t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den
    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
    if 0 < t < 1 and 0 < u < 1:
        return (a[0] + t * r[0], a[1] + t * r[1])
    return None


def _fit_open(pts, err):
    pts = [p for i, p in enumerate(pts) if i == 0 or math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.02]
    if len(pts) < 2:
        return []
    t1 = _norm(_sub(pts[min(3, len(pts) - 1)], pts[0]))
    t2 = _norm(_sub(pts[max(0, len(pts) - 4)], pts[-1]))
    return _fit_cubic(pts, 0, len(pts) - 1, t1, t2, err)


def _arc(c, r, a0, a1):
    """Cubic arcs from angle a0 to a1 (radians, any sweep), split in <= 90 degree pieces."""
    n = max(1, int(math.ceil(abs(a1 - a0) / (math.pi / 2) - 1e-9)))
    out = []
    for i in range(n):
        s, e = a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n
        k = 4 / 3 * math.tan((e - s) / 4)
        p0 = (c[0] + r * math.cos(s), c[1] + r * math.sin(s)); p3 = (c[0] + r * math.cos(e), c[1] + r * math.sin(e))
        p1 = (p0[0] - k * r * math.sin(s), p0[1] + k * r * math.cos(s)); p2 = (p3[0] + k * r * math.sin(e), p3[1] - k * r * math.cos(e))
        out.append((p0, p1, p2, p3))
    return out


def stroke_shape(stroke: Stroke, err: float = 0.35):
    """One closed cubic contour for a stroke: left side, round end cap, right side reversed, round start cap."""
    smp = sample(spline(stroke.knots), step=2.0)
    ws = widths(stroke, smp)
    C, L, R, N = [], [], [], []
    for (x, y, tx, ty, s), w in zip(smp, ws):
        X, Y = slant(x, y)
        TX, TY = tx + SLANT * ty, ty
        l = math.hypot(TX, TY) or 1
        nx, ny = -TY / l, TX / l
        C.append((X, Y)); N.append((nx, ny))
        L.append((X + nx * w / 2, Y + ny * w / 2))
        R.append((X - nx * w / 2, Y - ny * w / 2))
    L, R = _unloop(L), _unloop(R)
    segs = _fit_open(L, err)
    # end cap: from L[-1] around the end point to R[-1]
    ne = N[-1]; re = ws[-1] / 2
    a = math.atan2(ne[1], ne[0])
    segs += [(_snap(s, segs), *s[1:]) if False else s for s in _arc(C[-1], re, a, a - math.pi)]
    segs += _fit_open(list(reversed(R)), err)
    ns = N[0]; rs = ws[0] / 2
    a = math.atan2(-ns[1], -ns[0])
    segs += _arc(C[0], rs, a, a - math.pi)
    # stitch endpoints exactly
    fixed = []
    for i, sg in enumerate(segs):
        p0 = fixed[-1][3] if fixed else sg[0]
        fixed.append((p0, sg[1], sg[2], sg[3]))
    last = fixed[-1]
    fixed[-1] = (last[0], last[1], last[2], fixed[0][0])
    return fixed


def _snap(s, segs):
    return s[0]


# ------------------------------------------------------------------------------------------- glyph

def draw(strokes: Sequence[Stroke], extra_polys=()) -> pathops.Path:
    path = pathops.Path()
    pen = path.getPen()
    for st in strokes:
        segs = stroke_shape(st)
        pen.moveTo(segs[0][0])
        for _, c1, c2, p1 in segs:
            pen.curveTo(c1, c2, p1)
        pen.closePath()
    path.fillType = pathops.FillType.WINDING
    path.simplify(fix_winding=True, keep_starting_points=False)
    return path


def outline(path: pathops.Path, err: float = 0.6):
    """pathops result -> list of closed cubic contours [(p0,c1,c2,p1), ...] with their signed areas."""
    out = []
    cur, start, pos = [], None, None
    for verb, pts in path:
        if verb == pathops.PathVerb.MOVE:
            cur, start, pos = [], pts[0], pts[0]
        elif verb == pathops.PathVerb.LINE:
            p = pts[0]
            cur.append((pos, _lerp(pos, p, 1 / 3), _lerp(pos, p, 2 / 3), p)); pos = p
        elif verb == pathops.PathVerb.CUBIC:
            cur.append((pos, pts[0], pts[1], pts[2])); pos = pts[2]
        elif verb == pathops.PathVerb.QUAD:
            q, p = pts
            cur.append((pos, _lerp(pos, q, 2 / 3), _lerp(p, q, 2 / 3), p)); pos = p
        elif verb == pathops.PathVerb.CLOSE:
            if pos != start and cur:
                cur.append((pos, _lerp(pos, start, 1 / 3), _lerp(pos, start, 2 / 3), start))
            if cur:
                poly = [s[0] for s in cur]
                a = _area(poly) if len(poly) > 2 else 0
                if abs(a) > 2 or len(cur) > 3:
                    out.append((cur, a))
            cur = []
    return out


def _lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
