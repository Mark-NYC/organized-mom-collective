#!/usr/bin/env bash
# Type-checks Edge Functions with Deno, the runtime Supabase deploys them to. Supabase's bundler does NOT
# type-check, so without this a type error ships silently. Usage: scripts/check-functions.sh [name ...]
# (no names = every function). Resolves imports the way the deploy bundler does (package.json, node_modules);
# --node-modules-dir=auto adds an npm: package the site doesn't use (web-push) instead of failing on it.
set -euo pipefail
cd "$(dirname "$0")/.."
names=("$@")
if [ ${#names[@]} -eq 0 ]; then
  for d in supabase/functions/*/; do n=$(basename "$d"); [ "$n" != _shared ] && [ -f "$d/index.ts" ] && names+=("$n"); done
fi
failed=()
for n in "${names[@]}"; do
  if deno check --quiet --no-lock --node-modules-dir=auto "supabase/functions/$n/index.ts"; then echo "ok   $n"; else echo "FAIL $n"; failed+=("$n"); fi
done
if [ ${#failed[@]} -gt 0 ]; then echo "::error::Type errors in: ${failed[*]}"; exit 1; fi
