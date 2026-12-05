"""Accents and punctuation, written with the same pen."""
from __future__ import annotations

from pen import K, Stroke
from glyphs import JA, JY, XH, Letter

MARK_Y = XH + 92

# unicode -> (glyph name, base letter, mark)
ACCENTED: dict[int, tuple[str, str, str]] = {}
_TABLE = {
    'acute': 'áéíóúýńśźć',
    'grave': 'àèìòù',
    'circumflex': 'âêîôû',
    'dieresis': 'äëïöüÿ',
    'tilde': 'ãñõ',
    'ring': 'å',
    'cedilla': 'ç',
    'caron': 'čšžř',
}
_BASE_NAMES = {
    'acute': 'acute', 'grave': 'grave', 'circumflex': 'circumflex', 'dieresis': 'dieresis', 'tilde': 'tilde',
    'ring': 'ring', 'cedilla': 'cedilla', 'caron': 'caron',
}
import unicodedata

for mark, chars in _TABLE.items():
    for ch in chars:
        base = unicodedata.normalize('NFD', ch)[0]
        ACCENTED[ord(ch)] = (base + _BASE_NAMES[mark] if base not in 'ij' or mark == 'cedilla' else ('dotless' + base + _BASE_NAMES[mark]).replace('dotless', ''), base, mark)
# i/j with marks drop their dot: name them like iacute (standard production names)
for k, (n, b, m) in list(ACCENTED.items()):
    ACCENTED[k] = (b + _BASE_NAMES[m], b, m)


def accent_strokes(mark: str, letter: Letter) -> list[Stroke]:
    x = letter.top
    y = MARK_Y
    if mark == 'acute':
        return [Stroke([K(x + 10, y - 20, 40), K(x + 62, y + 52, 52)], weight=0, hair=20, end_taper=20, min_end=0.9)]
    if mark == 'grave':
        return [Stroke([K(x + 30, y + 52, -130), K(x - 10, y - 18, -120)], weight=0.5, hair=16, end_taper=30)]
    if mark == 'circumflex':
        return [Stroke([K(x - 22, y - 10, 60), K(x + 22, y + 44, 30), K(x + 54, y - 8, -70)], weight=0.4, hair=13, end_taper=20)]
    if mark == 'caron':
        return [Stroke([K(x - 22, y + 44, -60), K(x + 18, y - 8, -10), K(x + 58, y + 44, 66)], weight=0.4, hair=13, end_taper=20)]
    if mark == 'dieresis':
        return [_dot(x - 18, y + 10), _dot(x + 44, y + 10)]
    if mark == 'tilde':
        return [Stroke([K(x - 40, y - 6, 60), K(x - 6, y + 28, 0), K(x + 34, y + 6, -10), K(x + 70, y + 36, 60)], weight=0.3, hair=13, start_taper=16, end_taper=20)]
    if mark == 'ring':
        return [Stroke([K(x + 16, y + 56, 180), K(x - 10, y + 22, -90), K(x + 18, y - 4, 0), K(x + 44, y + 26, 90), K(x + 16, y + 56, 180)], weight=0.6, hair=11)]
    if mark == 'cedilla':
        return [Stroke([K(96, 4, -100), K(88, -50, -110), K(110, -86, -10), K(96, -130, -150), K(56, -134, 180)], weight=0.55, hair=11, end_taper=30)]
    raise ValueError(mark)


def _dot(x: float, y: float) -> Stroke:
    return Stroke([K(x + 5, y + 14, -110), K(x - 3, y - 12, -100)], weight=1.0, hair=24)


PUNCT_CMAP = {0x2019: 'quoteright', 0x27: 'quotesingle', 0x2D: 'hyphen', 0x2010: 'hyphen', 0x2E: 'period', 0x2018: 'quoteleft', 0xA0: 'space'}


def punctuation():
    # apostrophe: a pressed teardrop that tapers down-left, sitting at ascender-ish height
    apos = [Stroke([K(70, XH + 250, -70), K(66, XH + 196, -100), K(36, XH + 120, -128)], weight=1.0, hair=22, end_taper=60, min_end=0.3)]
    quoteleft = [Stroke([K(70, XH + 130, 60), K(60, XH + 190, 100), K(76, XH + 250, 60)], weight=1.0, hair=20, start_taper=50, min_end=0.3)]
    # hyphen: a short, slightly rising dash with a gentle swell
    hyphen = [Stroke([K(36, JY + 8, 12), K(110, JY + 26, 8), K(176, JY + 32, 0)], weight=0.0, hair=24, start_taper=30, end_taper=40, min_end=0.5)]
    period = [_dot(40, 18)]
    return {
        'quoteright': (apos, 150), 'quotesingle': (apos, 150), 'quoteleft': (quoteleft, 150),
        'hyphen': (hyphen, 220), 'period': (period, 120),
    }
