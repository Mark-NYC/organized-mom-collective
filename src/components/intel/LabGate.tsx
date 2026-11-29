/**
 * Owner authorization for the Household Intelligence Lab: FAIL-CLOSED.
 *
 * Sign-in is the admin sign-in (AdminGate). The Lab renders only when the server says this account is an admin with
 * the OWNER role (admin_whoami, which reads admin_users through is_admin). Anything else, including a database without
 * the admin functions, an error or a helper role, shows nothing of the Lab. The Lab's code and its synthetic data are
 * loaded only after that check (a separate chunk), and the route itself exists only in non-production builds
 * (astro.config.mjs → labEnabled).
 */
import { lazy, Suspense } from 'react';
import AdminGate from '../admin/AdminGate';

const LabApp = lazy(() => import('./LabApp'));

/** Whether an admin context may open the Lab: owner role, confirmed by the database. Exported for tests. */
export const labAllowed = (ctx: { role: string | null; databaseReady: boolean }) => ctx.databaseReady && ctx.role === 'owner';

export default function LabGate() {
  return (
    <AdminGate>
      {(ctx) => labAllowed(ctx)
        ? <Suspense fallback={<p className="p-6 text-sm" aria-busy="true">Loading the Lab…</p>}><LabApp /></Suspense>
        : <div className="mx-auto max-w-md p-6" data-lab-denied><h1 className="text-lg font-semibold">Owner only</h1><p className="mt-2 text-sm">The Household Intelligence Lab is available only to the owner account.</p></div>}
    </AdminGate>
  );
}
