import * as pdf from 'npm:pdf-lib@1.17.1';
import { createDb } from '../_shared/db.ts';
import { signedStorageUrl } from '../_shared/family-values/admin-handler.ts';
import { checkAvailability, createDraft, draftPayload, isAvailable } from '../_shared/family-values/gelato.ts';
import { renderFamilyYearsPdf } from '../_shared/family-years/pdf.ts';

const origin = Deno.env.get('SUPABASE_URL') || '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const gelatoKey = Deno.env.get('GELATO_API_KEY') || '';
const bucket = 'gelato-print-files';
const db = createDb(origin, serviceKey);
const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
const samples = {
  elegant: { family: 'The Parkers', years: '1984, 1986, 2014, 2018, 2023', size: '12x16', style: 'e', palette: 'ivory' },
  rust: { family: 'The Bennetts', years: '1988, 1990, 2021', size: '12x16', style: 'v', palette: 'rust' },
  vintage: { family: 'The Santiago-Montgomery Family', years: '1987, 1989, 2018, 2018, 2024', size: '18x24', style: 'v', palette: 'olive' },
};

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return Response.json({ error: 'method' }, { status: 405 });
  const token = req.headers.get('x-lookup-token') || '';
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return Response.json({ error: 'forbidden' }, { status: 403 });
  try {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), byte => byte.toString(16).padStart(2, '0')).join('');
    if (!await db.rpc<boolean>('shop_gelato_lookup_token_valid', { p_hash: hash })) return Response.json({ error: 'forbidden' }, { status: 403 });
    const body = await req.json().catch(() => null);
    const sample: keyof typeof samples | undefined = body?.sample;
    if (sample !== 'elegant' && sample !== 'vintage' && sample !== 'rust') return Response.json({ error: 'invalid_sample' }, { status: 400 });
    if (!gelatoKey) return Response.json({ error: 'gelato_not_configured' }, { status: 503 });

    const { bytes, productUid } = await renderFamilyYearsPdf(pdf, samples[sample]);
    const availability = await checkAvailability(fetch, gelatoKey, [productUid]);
    if (!availability.some(result => result.product_uid === productUid && isAvailable(result))) {
      return Response.json({ error: 'frame_unavailable' }, { status: 409 });
    }

    const reference = `omc-family-years-${sample === 'vintage' ? 'v2' : 'v1'}-${sample}`;
    const path = `personalized/family-years/proofs/${reference}.pdf`;
    const storage = `${origin}/storage/v1/object`;
    const upload = await fetch(`${storage}/${bucket}/${path}`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/pdf', 'x-upsert': 'false' }, body: new Blob([bytes as Uint8Array<ArrayBuffer>]), signal: AbortSignal.timeout(15000),
    });
    // The immutable upload also claims this sample. If any later request fails, reconcile
    // the reference in Gelato before retrying so an uncertain response cannot double-draft.
    if (!upload.ok) return Response.json({ error: 'sample_not_claimed', reference }, { status: 409 });

    const signed = await fetch(`${storage}/sign/${bucket}/${path}`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 604800 }), signal: AbortSignal.timeout(15000),
    });
    const signature = signed.ok ? await signed.json() : null;
    const relativeUrl = signature?.signedURL ?? signature?.signedUrl;
    if (!relativeUrl) return Response.json({ error: 'sign_failed', reference }, { status: 502 });

    const result = await createDraft(fetch, gelatoKey, draftPayload(reference, 'omc-print-preview', [{
      itemReferenceId: reference, productUid, quantity: 1, fileUrl: signedStorageUrl(origin, relativeUrl, bucket),
    }], {
      firstName: 'OMC Print Preview', lastName: 'DO NOT SHIP', addressLine1: '1 Main Street',
      city: 'Springfield', state: 'IL', postCode: '62701', country: 'US', email: 'quote@example.com',
    }));
    return Response.json({ ...result, reference }, { status: result.ok ? 200 : 502 });
  } catch (error) {
    console.error('family_years_proof_failed', error instanceof Error ? error.name : 'unknown');
    return Response.json({ error: 'proof_failed' }, { status: 502 });
  }
});
