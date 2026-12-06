import { describe, expect, it } from 'vitest';
import { monogramEtsySelections } from '../supabase/functions/_shared/studio/etsy-ops';
import { parseTransactionPersonalization } from '../supabase/functions/_shared/studio/etsy-writer';
import { engineByRef } from '../supabase/functions/_shared/studio/engines';
import type { DesignRecord } from '../supabase/functions/_shared/studio/design';
import seed from '../design/studio/designs/family-monogram.json';

const design = seed as DesignRecord;
const schema = engineByRef(design.engine)!.schema(design.config);
const variations = [
  { property_id: 513, formatted_name: 'Size &amp; Style', formatted_value: '16x20in · Edge' },
  { property_id: 514, formatted_name: 'Color', formatted_value: 'Rust &amp; Butter' },
  { property_id: 54, formatted_name: 'Family name', formatted_value: 'Hanson' },
  { property_id: 54, formatted_name: 'Established date or year', formatted_value: 'April 27, 2025' },
];

describe('existing Etsy monogram listing', () => {
  it('maps the live options and the advertised date format into the print schema', () => {
    const selection = monogramEtsySelections(variations);
    expect(selection.size).toBe('16x20');
    expect(selection.problems).toEqual([]);
    expect(parseTransactionPersonalization(schema, selection.personalization)).toEqual({
      ok: true, value: { surname: 'Hanson', established: '2025-04-27', layout: 'edge-to-edge', palette: 'rust' },
    });
  });

  it('flags omitted color or ambiguous size and rejects impossible dates', () => {
    expect(monogramEtsySelections(variations.filter(v => v.property_id !== 514)).problems).toContain('color variation could not be read exactly');
    expect(monogramEtsySelections([...variations, variations[0]]).size).toBeUndefined();
    const selection = monogramEtsySelections(variations.map(v => v.formatted_name.startsWith('Established') ? { ...v, formatted_value: 'February 30, 2025' } : v));
    expect(parseTransactionPersonalization(schema, selection.personalization).ok).toBe(false);
  });
});
