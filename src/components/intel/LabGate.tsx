/**
 * Owner authorization for the Household Intelligence Lab: FAIL-CLOSED.
 *
 * Sign-in is the admin sign-in (AdminGate). The Lab renders only when the server says this account is an admin with
 * the OWNER role (admin_whoami, which reads admin_users through is_admin). Anything else, including a database without
 * the admin functions, an error or a helper role, shows nothing of the Lab. The Lab's code and its synthetic data are
 * loaded only after that check (a separate chunk), and the route itself exists only in non-production builds
 * (astro.config.mjs → labEnabled).
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import AdminGate, { type AdminContext } from '../admin/AdminGate';

const LabApp = lazy(() => import('./LabApp'));

/** Whether an admin context may open the Lab: owner role, confirmed by the database. Exported for tests. */
export const labAllowed = (ctx: { role: string | null; databaseReady: boolean }) => ctx.databaseReady && ctx.role === 'owner';

/**
 * Once the database has confirmed the owner, the session is REVOKED and cleared from this browser before the Lab
 * renders: the Lab then holds no production credential at all (it needs none; its households are bundled). A reload
 * asks for sign-in again. Defense in depth beside the page's CSP; see PHASE_B4_REVIEW.md → Lab isolation.
 */
function Unlock({ ctx, onUnlock }: { ctx: AdminContext; onUnlock: () => void }) {
  useEffect(() => { onUnlock(); ctx.signOut(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <p className="p-6 text-sm" aria-busy="true">Loading the Lab…</p>;
}

export default function LabGate() {
  const [unlocked, setUnlocked] = useState(false);
  if (unlocked) return <Suspense fallback={<p className="p-6 text-sm" aria-busy="true">Loading the Lab…</p>}><LabApp /></Suspense>;
  return (
    <AdminGate>
      {(ctx) => labAllowed(ctx)
        ? <Unlock ctx={ctx} onUnlock={() => setUnlocked(true)} />
        : <div className="mx-auto max-w-md p-6" data-lab-denied><h1 className="text-lg font-semibold">Owner only</h1><p className="mt-2 text-sm">The Household Intelligence Lab is available only to the owner account.</p></div>}
    </AdminGate>
  );
}
