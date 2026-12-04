# Test-only stand-ins for Supabase's pg_net and pg_cron

`scripts/test-admin-sql.sh` installs these into a **local, throwaway** PostgreSQL only when the real extensions
are missing, so every migration can run on a plain Postgres. They keep the real signatures and do nothing:
`net.http_post` records the call in `net._stub_requests` and returns an id; `cron.schedule` writes `cron.job`.
They never reach the network. Never install them on a real database.
