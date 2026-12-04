/**
 * Licensed vector artwork for engines (birth flowers, line drawings, ornaments).
 *
 * Every asset is a committed single-path SVG (absolute M/L/C/Z, like the Our Children masters) listed in
 * artwork/studio/assets/manifest.json with its SHA-256 and license proof. The loader refuses a file whose
 * hash changed and any entry without proof, so an engine can never draw unlicensed or altered artwork.
 * The library starts empty: no AI-generated or placeholder art is ever substituted.
 */
import { artPathFromSvg, parseArtPath } from './geometry.ts';
import { sha256Hex } from './fonts.ts';
import type { AssetLibrary } from './compose.ts';

export const MANIFEST = 'artwork/studio/assets/manifest.json';
export interface AssetEntry { key: string; file: string; viewBox: { w: number; h: number }; rule: 'evenodd' | 'nonzero'; sha256: string; license: { kind: 'original' | 'licensed'; source: string; proof: string } }

export async function loadAssetLibrary(read: (path: string) => string | null): Promise<AssetLibrary> {
  const raw = read(MANIFEST);
  if (!raw) return {};
  const entries = (JSON.parse(raw).assets ?? []) as AssetEntry[];
  const out: AssetLibrary = {};
  for (const e of entries) {
    if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(e.key)) throw new Error(`asset_key_${e.key}`);
    if (!e.license?.proof?.trim()) throw new Error(`asset_unlicensed_${e.key}`);
    const svg = read(e.file);
    if (svg === null) throw new Error(`asset_missing_${e.key}`);
    if ((await sha256Hex(new TextEncoder().encode(svg))) !== e.sha256) throw new Error(`asset_checksum_${e.key}`);
    out[e.key] = { key: e.key, viewBox: e.viewBox, cmds: parseArtPath(artPathFromSvg(svg)), rule: e.rule, sha256: e.sha256, license: `${e.license.kind}: ${e.license.source}` };
  }
  return out;
}
