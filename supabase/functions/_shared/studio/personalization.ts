/**
 * Declarative personalization schema shared by every artwork engine.
 *
 * A design declares its buyer-facing fields as data (FieldSpec[]). The same schema drives the website form,
 * the Etsy personalization instructions, server-side validation at checkout and at Etsy import, and the
 * admin review screen. Nothing here knows about a specific product.
 *
 * Normalization is deliberately strict and identical everywhere: Unicode NFC, straight apostrophes curled,
 * typographic dashes kept, whitespace collapsed, and invisible / bidirectional control characters REFUSED
 * (they print as nothing, or reorder text, and a buyer can't see them in a proof). Whether a character can
 * actually be drawn is the engine's job (font glyph check), never silently substituted.
 * Runtime-neutral.
 */

export type Charset = 'name' | 'text' | 'year' | 'date';

interface Base { id: string; label: string; help?: string; required?: boolean }
export interface TextField extends Base { type: 'text'; maxLength: number; minLength?: number; charset: Charset; example?: string }
export interface ListField extends Base { type: 'list'; item: Omit<TextField, 'id' | 'label' | 'type'>; min: number; max: number; example?: string[] }
export interface EntriesField extends Base {
  type: 'entries';
  /** Each entry is a small record, e.g. { year: '2014', label: 'We married' }. */
  columns: (Omit<TextField, 'type' | 'help' | 'id'> & { key: string })[];
  min: number; max: number;
  example?: Record<string, string>[];
}
export interface ChoiceField extends Base { type: 'choice'; options: { value: string; label: string }[]; default?: string }
export type FieldSpec = TextField | ListField | EntriesField | ChoiceField;

export type Values = Record<string, string | string[] | Record<string, string>[]>;
export type FieldError = { field: string; code: 'required' | 'too_long' | 'too_short' | 'characters' | 'invalid' | 'count' };

/** Characters that change nothing visible or reorder text: zero-width, bidi controls, BOM, soft hyphen, C0/C1 controls. */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁤⁦-⁩﻿]/u;
const CHARSETS: Record<Charset, RegExp> = {
  /** Letters in any script, combining marks, spaces, hyphens, apostrophes, periods, ampersand. */
  name: /^[\p{L}\p{M}][\p{L}\p{M} .'’&-]*$/u,
  /** Printable text: letters, numbers, common punctuation. Emoji and symbols are refused. */
  text: /^[\p{L}\p{M}\p{N} .,;:!?'’"“”&()\-–—/]+$/u,
  year: /^[12][0-9]{3}$/,
  date: /^[12][0-9]{3}(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?$/,
};

/** One clean spelling, the same in the browser, at checkout and at import. */
export const cleanText = (s: string) => s.normalize('NFC').replace(/'/g, '’').replace(/\s+/g, ' ').trim();

function checkText(field: string, raw: unknown, spec: Pick<TextField, 'maxLength' | 'minLength' | 'charset' | 'required'>, errors: FieldError[]): string {
  if (typeof raw !== 'string' && raw !== undefined && raw !== null) { errors.push({ field, code: 'invalid' }); return ''; }
  const rawStr = typeof raw === 'string' ? raw : '';
  if (INVISIBLE.test(rawStr.replace(/[\t\n\r]/g, ' '))) { errors.push({ field, code: 'characters' }); return ''; }
  const s = cleanText(rawStr);
  if (!s) { if (spec.required !== false) errors.push({ field, code: 'required' }); return ''; }
  const len = [...s].length;
  if (len > spec.maxLength) errors.push({ field, code: 'too_long' });
  else if (spec.minLength && len < spec.minLength) errors.push({ field, code: 'too_short' });
  else if (!CHARSETS[spec.charset].test(s)) errors.push({ field, code: 'characters' });
  else if (spec.charset === 'date' && !validDate(s)) errors.push({ field, code: 'invalid' });
  return s;
}

/** Real calendar dates only (2023-02-30 is refused). */
function validDate(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  if (!m || !d) return true;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function normalizeValues(schema: readonly FieldSpec[], raw: unknown): { ok: true; value: Values } | { ok: false; errors: FieldError[] } {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const errors: FieldError[] = [];
  const out: Values = {};
  const known = new Set(schema.map((f) => f.id));
  for (const k of Object.keys(r)) if (!known.has(k)) errors.push({ field: k, code: 'invalid' });
  for (const f of schema) {
    const v = r[f.id];
    if (f.type === 'text') out[f.id] = checkText(f.id, v, f, errors);
    else if (f.type === 'choice') {
      const s = typeof v === 'string' ? v : f.default;
      if (!s || !f.options.some((o) => o.value === s)) errors.push({ field: f.id, code: s ? 'invalid' : 'required' });
      else out[f.id] = s;
    } else if (f.type === 'list') {
      const arr = Array.isArray(v) ? v : [];
      const items = arr.map((x, i) => checkText(`${f.id}.${i}`, x, { ...f.item, required: true }, errors));
      if (items.length < f.min || items.length > f.max) errors.push({ field: f.id, code: 'count' });
      out[f.id] = items;
    } else {
      const arr = Array.isArray(v) ? v : [];
      const rows = arr.map((row, i) => {
        const o = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
        const rec: Record<string, string> = {};
        for (const c of f.columns) rec[c.key] = checkText(`${f.id}.${i}.${c.key}`, o[c.key], c, errors);
        return rec;
      });
      if (rows.length < f.min || rows.length > f.max) errors.push({ field: f.id, code: 'count' });
      out[f.id] = rows;
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

/** Example values for previews, mockups and listing images: never a real customer's data. */
export function exampleValues(schema: readonly FieldSpec[]): Values {
  const out: Values = {};
  for (const f of schema) {
    if (f.type === 'text') out[f.id] = f.example ?? f.label;
    else if (f.type === 'choice') out[f.id] = f.default ?? f.options[0]?.value ?? '';
    else if (f.type === 'list') out[f.id] = f.example ?? Array.from({ length: f.min }, (_, i) => `${f.label} ${i + 1}`);
    else out[f.id] = f.example ?? [];
  }
  return out;
}

/** A schema problem is a design bug, not a buyer error: checked when a design is saved. */
export function schemaProblems(schema: readonly FieldSpec[]): string[] {
  const p: string[] = [];
  const ids = new Set<string>();
  for (const f of schema) {
    if (!/^[a-z][a-z0-9_]{0,23}$/.test(f.id)) p.push(`field id "${f.id}" must be lower_snake_case`);
    if (ids.has(f.id)) p.push(`field id "${f.id}" is used twice`);
    ids.add(f.id);
    if (!f.label.trim() || f.label.length > 45) p.push(`${f.id}: label must be 1–45 characters (Etsy question limit)`);
    if (f.type === 'text' && (f.maxLength < 1 || f.maxLength > 200)) p.push(`${f.id}: maxLength must be 1–200`);
    if ((f.type === 'list' || f.type === 'entries') && (f.min < 0 || f.max < f.min || f.max > 20)) p.push(`${f.id}: min/max out of range`);
    if (f.type === 'choice' && (!f.options.length || f.options.length > 30 || f.options.some((o) => o.label.length > 20))) p.push(`${f.id}: 1–30 options, labels ≤ 20 characters`);
  }
  const ex = normalizeValues(schema, exampleValues(schema));
  if (!ex.ok) p.push(`example values fail the schema: ${ex.errors.map((e) => `${e.field}:${e.code}`).join(', ')}`);
  return p;
}

const MESSAGES: Record<FieldError['code'], string> = {
  required: 'is required', too_long: 'is too long', too_short: 'is too short',
  characters: 'has characters we can’t print (use letters, numbers and simple punctuation)', invalid: 'is not valid', count: 'has the wrong number of entries',
};
export const errorMessage = (schema: readonly FieldSpec[], e: FieldError) =>
  `${schema.find((f) => f.id === e.field.split('.')[0])?.label ?? e.field} ${MESSAGES[e.code]}`;

/**
 * Buyer instructions for a single free-text Etsy personalization box, generated from the schema so the
 * listing and the import parser always agree. One "Label: value" line per field, list items comma-separated.
 */
export function etsyInstructions(schema: readonly FieldSpec[]): string {
  const lines = schema.filter((f) => f.type !== 'choice').map((f) => {
    if (f.type === 'text') return `${f.label}: ${f.example ?? '…'}`;
    if (f.type === 'list') return `${f.label}: ${(f.example ?? ['…']).join(', ')}`;
    return `${f.label}: ${(f.example ?? []).map((r) => f.columns.map((c) => r[c.key]).join(' ')).join('; ') || '…'}`;
  });
  return `Please enter, one per line:\n${lines.join('\n')}`;
}

/** Parses the free-text personalization written in the format etsyInstructions() asks for. Never guesses. */
export function parseEtsyPersonalization(schema: readonly FieldSpec[], text: string): { ok: true; value: Values } | { ok: false; errors: FieldError[]; partial: Record<string, unknown> } {
  const partial: Record<string, unknown> = {};
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const f of schema) {
    if (f.type === 'choice') continue;
    const line = lines.find((l) => l.toLowerCase().startsWith(`${f.label.toLowerCase()}:`));
    if (!line) continue;
    const v = line.slice(f.label.length + 1).trim();
    if (f.type === 'text') partial[f.id] = v;
    else if (f.type === 'list') partial[f.id] = v.split(',').map((s) => s.trim()).filter(Boolean);
    else partial[f.id] = v.split(';').map((s) => s.trim()).filter(Boolean).map((row) => {
      const parts = row.split(' ');
      const first = f.columns[0];
      // Entries are "<first column> <rest>": e.g. "2014 We married". Anything else is left for review.
      return { [first.key]: parts[0], ...(f.columns[1] ? { [f.columns[1].key]: parts.slice(1).join(' ') } : {}) };
    });
  }
  const r = normalizeValues(schema.filter((f) => f.type !== 'choice'), partial);
  return r.ok ? r : { ok: false, errors: r.errors, partial };
}
