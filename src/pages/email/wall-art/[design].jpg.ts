/**
 * Order-email thumbnail for each generated wall art design (/email/wall-art/<design>.jpg), made at build time
 * from the design's first photo (its square version when it has one): 112 px JPEG (email clients don't all show WebP). Used by
 * supabase/functions/_shared/email.ts for <design>-wood-<size> order items. No design-specific file to add.
 */
import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { getGeneratedDesigns, type PublicDesign } from '../../../data/wall-art';

export async function getStaticPaths() {
  return (await getGeneratedDesigns()).map((design) => ({ params: { design: design.slug }, props: { design } }));
}

export const GET: APIRoute = async ({ props }) => {
  const { design } = props as { design: PublicDesign };
  const src = design.images[0].thumb || design.images[0].src;
  const bytes = /^https:\/\//.test(src)
    ? new Uint8Array(await (await fetch(src, { signal: AbortSignal.timeout(20000) })).arrayBuffer())
    : new Uint8Array(await (await import('node:fs/promises')).readFile(new URL(`../../../../public${src}`, import.meta.url)));
  const jpg = await sharp(bytes).resize(112, 112, { fit: 'cover' }).jpeg({ quality: 82 }).toBuffer();
  return new Response(new Uint8Array(jpg), { headers: { 'Content-Type': 'image/jpeg' } });
};
