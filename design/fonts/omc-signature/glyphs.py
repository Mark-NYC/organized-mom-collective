"""
OMC Signature letter skeletons (ductus), written in the upright frame (the pen engine applies the slant).

Units: UPM 1000, baseline 0. Every lowercase letter is one or more strokes. The first knot of the first stroke is
where the joining upstroke arrives; the last knot of the last stroke is where the letter's exit leaves. The
builder prepends an entry (low join, high join, or a beginning swash) and appends an exit (low join, high join,
or an ending swash), so every variant of a letter is written as one continuous pen movement.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from pen import K, Knot, Stroke

XH = 290            # x-height
ASC = 790           # top of ascender loops
DSC = -470          # bottom of descender loops
JY = 100            # low join height at the glyph boundary
JA = 44             # low join angle (degrees above horizontal)
HY = 262            # high join height (after b, o, v, w)
HA = -6             # high join angle


@dataclass
class Letter:
    strokes: list[Stroke]
    adv: float                       # advance with plain joins
    exit: str = 'low'                # 'low' | 'high'
    top: float = 100                 # x (upright) of the accent anchor
    extras: list[Stroke] = field(default_factory=list)   # dots, crossbars: never joined, never swashed
    desc_tail: bool = False          # ends in a descender loop: ending swash sweeps from under the baseline
    tail_from: list[Knot] | None = None   # descender letters: knots replacing the loop closure for the ending swash


def S(*knots: Knot, **kw) -> Stroke:
    return Stroke(list(knots), **kw)


def stem_turn(x: float, top: float = XH) -> list[Knot]:
    """Downstroke from the top of a stem to a rounded turn at the baseline (heading right)."""
    return [K(x + 2, top, -92), K(x - 4, 72, -90), K(x + 30, 2, -2, 1.0)]


def dot(x: float, y: float) -> Stroke:
    # a pressed teardrop: short downward stroke with a heavy belly
    return S(K(x + 6, y + 18, -110), K(x - 4, y - 16, -100), weight=1.05, hair=26)


def letters() -> dict[str, Letter]:
    L: dict[str, Letter] = {}

    L['i'] = Letter([S(K(0, 0), K(72, XH, 74)), S(*stem_turn(70))], adv=180, top=80, extras=[dot(98, XH + 120)])

    L['u'] = Letter([
        S(K(0, 0), K(66, XH, 74)),
        S(K(68, XH, -92), K(62, 72, -90), K(98, 2, 0), K(150, 120, 62), K(172, XH, 80)),
        S(*stem_turn(170)),
    ], adv=275, top=120)

    L['n'] = Letter([
        S(K(0, 0), K(52, XH - 6, 70)),
        S(K(54, XH - 4, -94), K(46, 0, -90)),
        S(K(46, 0, 86), K(58, 182, 72), K(112, XH, 2), K(158, 214, -84), K(156, 72, -90), K(188, 2, -2)),
    ], adv=268, top=105)

    L['m'] = Letter([
        S(K(0, 0), K(48, XH - 6, 70)),
        S(K(50, XH - 4, -94), K(42, 0, -90)),
        S(K(42, 0, 86), K(54, 182, 72), K(102, XH, 2), K(142, 214, -84), K(138, 0, -90)),
        S(K(138, 0, 86), K(150, 182, 72), K(198, XH, 2), K(242, 214, -84), K(240, 72, -90), K(272, 2, -2)),
    ], adv=352, top=150)

    L['a'] = Letter([
        S(K(0, 0), K(44, 196, 70), K(96, XH + 1, 4), K(154, XH - 18, -32)),
        S(K(156, XH - 18, 140), K(108, XH, 182), K(48, 192, -112), K(54, 34, -58), K(96, 2, 4), K(148, 92, 64), K(168, XH, 82)),
        S(*stem_turn(166)),
    ], adv=268, top=112)

    L['d'] = Letter([
        S(K(0, 0), K(44, 196, 70), K(96, XH + 1, 4), K(154, XH - 18, -32)),
        S(K(156, XH - 18, 140), K(108, XH, 182), K(48, 192, -112), K(54, 34, -58), K(96, 2, 4), K(148, 96, 66), K(196, 470, 78), K(218, ASC - 40, 84)),
        S(K(218, ASC - 40, -96), *stem_turn(176, 300)[1:]),
    ], adv=280, top=112)

    L['o'] = Letter([
        S(K(0, 0), K(40, 190, 72), K(92, XH + 2, 4), K(146, XH - 14, -30)),
        S(K(146, XH - 14, 150), K(96, XH + 2, 182), K(40, 186, -108), K(52, 30, -55), K(98, 0, 4), K(150, 96, 74), K(150, XH - 34, 96), K(170, HY - 4, 10)),
    ], adv=240, exit='high', top=100)

    L['e'] = Letter([
        S(K(0, 0), K(88, 156, 40), K(138, 232, 82), K(108, XH + 4, 182), K(54, 206, -104), K(56, 44, -62), K(98, 2, 0)),
    ], adv=180, top=98)

    L['c'] = Letter([
        S(K(0, 0), K(44, 196, 70), K(96, XH + 1, 4), K(146, XH - 26, -50)),
        S(K(146, XH - 26, 130), K(100, XH + 2, 182), K(44, 176, -102), K(52, 36, -60), K(98, 2, 0)),
    ], adv=180, top=100)

    L['l'] = Letter([
        S(K(0, 0), K(96, 300, 62), K(176, 560, 82), K(132, ASC, 172), K(62, ASC - 110, -98), K(66, 400, -92), *stem_turn(66, 300)[1:]),
    ], adv=180, top=100)

    L['b'] = Letter([
        S(K(0, 0), K(96, 300, 62), K(176, 560, 82), K(132, ASC, 172), K(62, ASC - 110, -98), K(66, 400, -92), K(62, 60, -90), K(66, 0, -86)),
        S(K(66, 0, 80), K(78, 170, 70), K(126, XH - 4, 10), K(168, 200, -86), K(148, 40, -140), K(100, 4, 176), K(88, 40, 80), K(110, XH - 70, 50, 0.9), K(150, HY - 14, 10)),
    ], adv=230, exit='high', top=100)

    L['h'] = Letter([
        S(K(0, 0), K(96, 300, 62), K(176, 560, 82), K(132, ASC, 172), K(62, ASC - 110, -98), K(66, 400, -92), K(60, 0, -90)),
        S(K(60, 0, 86), K(72, 182, 72), K(126, XH, 2), K(172, 214, -84), K(170, 72, -90), K(202, 2, -2)),
    ], adv=282, top=100)

    L['k'] = Letter([
        S(K(0, 0), K(96, 300, 62), K(176, 560, 82), K(132, ASC, 172), K(62, ASC - 110, -98), K(66, 400, -92), K(60, 0, -90)),
        S(K(60, 0, 86), K(72, 182, 72), K(130, XH, 6), K(160, 236, -100), K(112, 150, 196), K(96, 160, 90, 0.8), K(140, 134, -40), K(156, 60, -86), K(190, 2, -2)),
    ], adv=272, top=100)

    L['t'] = Letter([
        S(K(0, 0), K(76, 300, 70), K(100, 520, 76)),
        S(K(100, 520, -96), *stem_turn(78, 300)[1:]),
    ], adv=190, top=100, extras=[S(K(26, XH + 32, 6), K(174, XH + 46, 2), start_taper=30, end_taper=40)])

    L['f'] = Letter([
        S(K(0, 0), K(96, 300, 62), K(176, 560, 82), K(132, ASC, 172), K(62, ASC - 110, -98), K(66, 400, -92), K(62, 0, -90), K(56, DSC + 100, -96), K(20, DSC, 186), K(-24, DSC + 100, 84), K(40, -110, 50), K(130, 40, 40), K(150, 60, 40)),
    ], adv=250, top=100)

    L['g'] = Letter([
        S(K(0, 0), K(44, 196, 70), K(96, XH + 1, 4), K(154, XH - 18, -32)),
        S(K(156, XH - 18, 140), K(108, XH, 182), K(48, 192, -112), K(54, 34, -58), K(96, 2, 4), K(148, 92, 64), K(168, XH, 82)),
        S(K(168, XH, -94), K(160, 0, -92), K(150, DSC + 110, -98), K(104, DSC, 184), K(46, DSC + 110, 86), K(110, -150, 44), K(206, -10, 40)),
    ], adv=250, top=112, desc_tail=True,
        tail_from=[K(168, XH, -94), K(160, 0, -92), K(150, DSC + 90, -96), K(112, DSC, 186), K(70, DSC + 76, 96), K(96, -270, 28)])

    L['j'] = Letter([
        S(K(0, 0), K(72, XH, 74)),
        S(K(72, XH, -92), K(66, 0, -92), K(56, DSC + 110, -98), K(10, DSC, 184), K(-48, DSC + 110, 86), K(16, -150, 44), K(112, -10, 40)),
    ], adv=160, top=80, extras=[dot(100, XH + 120)], desc_tail=True,
        tail_from=[K(72, XH, -92), K(66, 0, -92), K(56, DSC + 90, -96), K(18, DSC, 186), K(-24, DSC + 76, 96), K(2, -270, 28)])

    L['y'] = Letter([
        S(K(0, 0), K(62, XH, 74)),
        S(K(64, XH, -92), K(58, 72, -90), K(94, 2, 0), K(146, 120, 62), K(168, XH, 80)),
        S(K(168, XH, -94), K(160, 0, -92), K(150, DSC + 110, -98), K(104, DSC, 184), K(46, DSC + 110, 86), K(110, -150, 44), K(206, -10, 40)),
    ], adv=250, top=115, desc_tail=True,
        tail_from=[K(168, XH, -94), K(160, 0, -92), K(150, DSC + 90, -96), K(112, DSC, 186), K(70, DSC + 76, 96), K(96, -270, 28)])

    L['q'] = Letter([
        S(K(0, 0), K(44, 196, 70), K(96, XH + 1, 4), K(154, XH - 18, -32)),
        S(K(156, XH - 18, 140), K(108, XH, 182), K(48, 192, -112), K(54, 34, -58), K(96, 2, 4), K(148, 92, 64), K(168, XH, 82)),
        S(K(168, XH, -94), K(160, 0, -92), K(152, DSC + 60, -94), K(170, DSC + 10, -10, 0.8), K(196, DSC + 70, 84), K(182, -150, 108), K(178, -40, 60), K(220, 10, 46)),
    ], adv=262, top=112)

    L['p'] = Letter([
        S(K(0, 0), K(66, XH + 40, 72)),
        S(K(68, XH + 40, -94), K(58, DSC + 10, -92)),
        S(K(58, DSC + 10, 88), K(56, 120, 86), K(78, 230, 50), K(124, XH, 0), K(168, 196, -88), K(146, 36, -140), K(96, 2, 182), K(70, 40, 110, 0.8), K(94, 30, -20, 0.8), K(130, 4, 0)),
    ], adv=230, top=118)

    L['r'] = Letter([
        S(K(0, 0), K(52, XH - 6, 70)),
        S(K(54, XH - 4, -94), K(46, 0, -90)),
        S(K(46, 0, 86), K(56, 176, 72), K(104, XH + 4, 6), K(150, XH - 22, -40), K(158, 196, -96, 0.9), K(186, 130, 10)),
    ], adv=210, top=96)

    L['s'] = Letter([
        S(K(0, 0), K(84, XH + 26, 70)),
        S(K(84, XH + 26, -66), K(128, 150, -84), K(108, 14, -160), K(56, 16, 160), K(52, 50, 70, 0.8), K(78, 22, -30), K(118, 2, 0)),
    ], adv=200, top=96)

    L['v'] = Letter([
        S(K(0, 0), K(60, XH, 74)),
        S(K(62, XH, -88), K(70, 90, -84), K(102, 2, -4)),
        S(K(102, 2, 60), K(150, 140, 74), K(170, XH - 6, 96), K(150, XH - 30, 230, 0.8), K(172, HY - 14, 20, 0.8)),
    ], adv=256, exit='high', top=110)

    L['w'] = Letter([
        S(K(0, 0), K(60, XH, 74)),
        S(K(62, XH, -92), K(56, 72, -90), K(92, 2, 0), K(142, 120, 62), K(164, XH - 20, 80)),
        S(K(164, XH - 20, -92), K(160, 72, -90), K(196, 2, 0)),
        S(K(196, 2, 60), K(246, 140, 74), K(264, XH - 6, 96), K(244, XH - 30, 230, 0.8), K(266, HY - 14, 20, 0.8)),
    ], adv=350, exit='high', top=160)

    L['x'] = Letter([
        S(K(0, 0), K(40, XH - 20, 54), K(84, XH, -10), K(118, 170, -84), K(118, 52, -92), K(150, 2, -2)),
    ], adv=230, top=110, extras=[S(K(30, 18, 56), K(186, XH - 10, 50), start_taper=40, end_taper=40)])

    L['z'] = Letter([
        S(K(0, 0), K(44, XH - 18, 58), K(106, XH + 6, 2), K(154, XH - 4, -40)),
        S(K(154, XH - 4, -128), K(40, 10, -136)),
        S(K(40, 10, -20), K(96, 0, 4), K(130, 4, 6)),
    ], adv=230, top=100)

    return L
