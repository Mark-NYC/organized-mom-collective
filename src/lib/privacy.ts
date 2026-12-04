// Kept out of src/routes.ts: routes.ts is also imported by Edge Functions (via src/data/support.ts), where
// import.meta.env does not exist.

/** The privacy policy is live (owner-approved); until then /privacy is a noindex notice and nothing links to it. */
export const privacyPublished = () => import.meta.env.PUBLIC_PRIVACY_POLICY_PUBLISHED === 'true' || Boolean(import.meta.env.DEV);
