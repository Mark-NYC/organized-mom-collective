/**
 * The asset registry: every reusable input a listing or print file is made from, with its license.
 *
 *   font             OFL fonts (seeded from fonts.ts; files in public/fonts, pinned by SHA-256)
 *   artwork          single-path vector SVGs that engines draw (birth flowers, line drawings, ornaments)
 *   frame_mockup     photographed or rendered frame assets for listing images (corners, textures)
 *   lifestyle_photo  room photos with a measured frame aperture, reused across hundreds of listings
 *
 * Rules (enforced here, in studio-admin and by the studio_assets triggers):
 *   - a license source AND proof (URL, invoice, license file) and the uses it allows are required;
 *   - the file's SHA-256 is recorded on upload and re-checked on every load; files are never overwritten;
 *   - only owner-approved, unretired assets are usable, and only for the uses their license allows
 *     (an asset licensed for listings can't go into a print file);
 *   - lifestyle photos need a measured aperture and the sizes it was measured for (mockups.ts photoPlacement);
 *   - every use (design version × purpose) is logged, so a license problem can be traced to every listing.
 * Runtime-neutral.
 */
import { artPathFromSvg, parseArtPath } from './geometry.ts';
import { sha256Hex } from './fonts.ts';
import type { AssetLibrary } from './compose.ts';
import type { PhotoScene } from './mockups.ts';

export const ASSET_KINDS = ['font', 'artwork', 'frame_mockup', 'lifestyle_photo'] as const;
export type AssetKind = typeof ASSET_KINDS[number];
export const ASSET_USES = ['print', 'listing', 'website', 'pinterest'] as const;
export type AssetUse = typeof ASSET_USES[number];
export const LICENSE_KINDS = ['original', 'licensed', 'ofl', 'public_domain'] as const;
export const ASSET_BUCKET = 'studio-assets';

export interface AssetRow {
  kind: AssetKind;
  key: string;
  storage_path: string | null;
  repo_path: string | null;
  sha256: string;
  media_type: string;
  license_kind: typeof LICENSE_KINDS[number];
  license_source: string;
  license_proof: string;
  licensed_uses: AssetUse[];
  attribution: string | null;
  restrictions: string | null;
  meta: Record<string, unknown>;
  approved_at: string | null;
  retired_at: string | null;
}

export interface Registration {
  kind: AssetKind; key: string; mediaType: string;
  license: { kind: AssetRow['license_kind']; source: string; proof: string; uses: AssetUse[]; attribution?: string; restrictions?: string };
  meta: Record<string, unknown>;
}

const KEY = /^[a-z0-9-]+(\/[a-z0-9-]+){0,3}$/;
const MEDIA: Record<AssetKind, string[]> = {
  font: ['font/ttf', 'font/otf'],
  artwork: ['image/svg+xml'],
  frame_mockup: ['image/png', 'image/jpeg', 'image/webp'],
  lifestyle_photo: ['image/png', 'image/jpeg', 'image/webp'],
};
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

export const assetPath = (kind: AssetKind, key: string, sha: string, mediaType: string) =>
  `${kind}/${key}-${sha.slice(0, 12)}.${mediaType === 'image/svg+xml' ? 'svg' : mediaType === 'image/jpeg' ? 'jpg' : mediaType.split('/')[1]}`;

/** Problems with a registration (empty = can be stored, then approved by the owner). */
export function registrationProblems(r: Registration, bytes: Uint8Array | null): string[] {
  const p: string[] = [];
  if (!ASSET_KINDS.includes(r.kind)) p.push('unknown kind');
  if (!KEY.test(r.key ?? '')) p.push('key: lowercase words separated by - and /, e.g. birth-flower/january');
  if (!MEDIA[r.kind]?.includes(r.mediaType)) p.push(`media type must be one of ${MEDIA[r.kind]?.join(', ')}`);
  if (!LICENSE_KINDS.includes(r.license?.kind)) p.push('license kind: original, licensed, ofl or public_domain');
  if (!r.license?.source?.trim()) p.push('license source required (who made or sold it)');
  if (!r.license?.proof?.trim()) p.push('license proof required (license URL, invoice or license file)');
  if (!r.license?.uses?.length || r.license.uses.some((u) => !ASSET_USES.includes(u))) p.push('licensed uses required: print, listing, website, pinterest');
  if (bytes && bytes.length > MAX_ASSET_BYTES) p.push('file over 25 MB');
  if (bytes && !bytes.length) p.push('empty file');
  if (r.kind === 'artwork') {
    const vb = r.meta?.viewBox as { w?: number; h?: number } | undefined;
    if (!vb || !(Number(vb.w) > 0) || !(Number(vb.h) > 0)) p.push('artwork needs meta.viewBox {w, h}');
    if (!['evenodd', 'nonzero'].includes(String(r.meta?.rule))) p.push('artwork needs meta.rule evenodd|nonzero');
    if (bytes) { try { if (!parseArtPath(artPathFromSvg(new TextDecoder().decode(bytes))).length) p.push('artwork has no path'); } catch { p.push('artwork must be one path of absolute M/L/C/Z commands'); } }
  }
  if (r.kind === 'lifestyle_photo') {
    const a = r.meta?.aperture as { x?: number; y?: number; w?: number; h?: number } | undefined;
    if (!(Number(r.meta?.widthPx) > 0) || !(Number(r.meta?.heightPx) > 0)) p.push('photo needs meta.widthPx/heightPx');
    if (!a || ![a.x, a.y, a.w, a.h].every((n) => Number.isFinite(Number(n))) || !(Number(a.w) > 0) || !(Number(a.h) > 0)) p.push('photo needs a measured meta.aperture {x, y, w, h} in px');
    if (!Array.isArray(r.meta?.sizes) || !(r.meta.sizes as unknown[]).length) p.push('photo needs meta.sizes (the sizes its aperture fits)');
  }
  return p;
}

/** Can this asset be used for this purpose right now? */
export function usable(a: Pick<AssetRow, 'approved_at' | 'retired_at' | 'licensed_uses'>, use: AssetUse): boolean {
  return !!a.approved_at && !a.retired_at && a.licensed_uses.includes(use);
}

/** Engine artwork from the registry: approved, unretired, print-licensed, hash-verified. */
export async function libraryFromRegistry(rows: AssetRow[], read: (row: AssetRow) => Promise<Uint8Array | null>): Promise<AssetLibrary> {
  const out: AssetLibrary = {};
  for (const r of rows.filter((x) => x.kind === 'artwork' && usable(x, 'print'))) {
    const bytes = await read(r);
    if (!bytes) throw new Error(`asset_missing_${r.key}`);
    if ((await sha256Hex(bytes)) !== r.sha256) throw new Error(`asset_checksum_${r.key}`);
    const vb = r.meta.viewBox as { w: number; h: number };
    out[r.key] = { key: r.key, viewBox: vb, cmds: parseArtPath(artPathFromSvg(new TextDecoder().decode(bytes))), rule: r.meta.rule as 'evenodd' | 'nonzero', sha256: r.sha256, license: `${r.license_kind}: ${r.license_source}` };
  }
  return out;
}

/** Artwork as studio_public_designs() returns it: website-licensed, approved, the server-made outline. */
export interface PublicArtwork { key: string; viewBox: { w: number; h: number }; rule: 'evenodd' | 'nonzero'; path: string; sha256: string }

/** The public preview's library: the same vector outlines the print uses, for the artwork a design version prints with. */
export function libraryFromPublic(list: PublicArtwork[] | null | undefined): AssetLibrary {
  const out: AssetLibrary = {};
  for (const a of list ?? []) out[a.key] = { key: a.key, viewBox: a.viewBox, cmds: parseArtPath(a.path), rule: a.rule, sha256: a.sha256, license: 'website' };
  return out;
}

/** The admin preview's library: every unretired registered artwork with an outline (approval is checked at approve). */
export function libraryFromRows(rows: Pick<AssetRow, 'kind' | 'key' | 'sha256' | 'meta' | 'retired_at'>[] | null | undefined): AssetLibrary {
  return libraryFromPublic((rows ?? []).filter((r) => r.kind === 'artwork' && !r.retired_at && typeof r.meta?.path === 'string')
    .map((r) => ({ key: r.key, sha256: r.sha256, path: r.meta.path as string, viewBox: r.meta.viewBox as PublicArtwork['viewBox'], rule: r.meta.rule as PublicArtwork['rule'] })));
}

/** A registered lifestyle photo as a mockup scene (listing use only). */
export function sceneFromAsset(r: AssetRow): PhotoScene | null {
  if (r.kind !== 'lifestyle_photo' || !usable(r, 'listing')) return null;
  const m = r.meta as { widthPx: number; heightPx: number; aperture: PhotoScene['aperture']; sizes: string[]; shade?: string };
  return { id: r.key, file: r.storage_path ?? r.repo_path ?? '', widthPx: m.widthPx, heightPx: m.heightPx, aperture: m.aperture, shade: m.shade, sizes: m.sizes,
    license: { kind: r.license_kind === 'original' ? 'original' : 'licensed', source: r.license_source, proof: r.license_proof } };
}

/** Which registered assets a design version depends on, and for what. */
export function assetUses(fonts: string[], artworkKeys: string[]): { kind: AssetKind; key: string; use: AssetUse }[] {
  return [...fonts.map((k) => ({ kind: 'font' as const, key: k, use: 'print' as const })), ...artworkKeys.map((k) => ({ kind: 'artwork' as const, key: k, use: 'print' as const }))];
}
