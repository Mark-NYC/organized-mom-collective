/**
 * Whether this build includes the Household Intelligence Lab (/preview/intelligence-lab). It does only when explicitly
 * enabled (PUBLIC_INTEL_LAB=true) or on a Cloudflare Pages preview build of a branch other than main. Production
 * builds never contain the route or its data. The Lab is owner-only on top of this (src/components/intel/LabGate.tsx).
 */
export const labEnabled = (env = process.env) => env.PUBLIC_INTEL_LAB === 'true' || (env.CF_PAGES === '1' && !!env.CF_PAGES_BRANCH && env.CF_PAGES_BRANCH !== 'main');
