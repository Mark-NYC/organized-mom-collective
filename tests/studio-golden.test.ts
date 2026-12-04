// Proves shared-engine refactors never change a printed byte of an existing personalized product.
// Golden hashes were recorded from main@14b2d0b before the geometry moved to _shared/studio/geometry.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { DEFAULT_DESIGN, DEFAULT_NAMES, SIZES } from '../supabase/functions/_shared/our-children/design';
import { renderPrintPdf, type PdfLib } from '../supabase/functions/_shared/our-children/pdf';
import { embeddedAssets } from '../supabase/functions/_shared/our-children/assets';

const golden = JSON.parse(readFileSync('tests/fixtures/our-children-print-golden.json', 'utf8')) as Record<string, string>;

describe('Our Children print files are byte-identical after consolidation', () => {
  it('every count × size matches the recorded SHA-256', async () => {
    const { font, art } = await embeddedAssets(fontkit);
    for (const c of [1, 2, 3] as const) for (const s of SIZES) {
      const r = await renderPrintPdf(PDFLib as unknown as PdfLib, font, art, { ...DEFAULT_DESIGN, count: c, names: DEFAULT_NAMES[c], size: s.key, ink: 'brown', paper: 'ivory' });
      expect(r.sha256, `${c}-${s.key}`).toBe(golden[`${c}-${s.key}`]);
    }
  }, 120000);
});
