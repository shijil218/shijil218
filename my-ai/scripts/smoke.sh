#!/usr/bin/env bash
# Post-deploy smoke test. Usage: scripts/smoke.sh https://app.example.com [allowed-origin]
# Checks only public, unauthenticated behaviour — it never needs a login or any secret.
set -u
BASE="${1:?usage: smoke.sh <base-url> [cors-origin]}"; BASE="${BASE%/}"
ORIGIN="${2:-$BASE}"
fail=0
ok()  { echo "  ok    $1"; }
bad() { echo "  FAIL  $1"; fail=1; }
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$@"; }

[ "$(code "$BASE/healthz")" = 200 ] && ok "web /healthz" || bad "web /healthz"
[ "$(code "$BASE/")" = 200 ] && ok "web index" || bad "web index"
[ "$(code "$BASE/c/some-id")" = 200 ] && ok "SPA fallback" || bad "SPA fallback"
H=$(curl -sI --max-time 15 "$BASE/")
echo "$H" | grep -qi '^content-security-policy:' && ok "CSP header" || bad "CSP header"
echo "$H" | grep -qi '^x-content-type-options: *nosniff' && ok "nosniff" || bad "nosniff"
[ "$(code "$BASE/api/me")" = 401 ] && ok "API rejects anonymous /api/me (401)" || bad "API /api/me should be 401"
ACAO=$(curl -sI --max-time 15 -H "Origin: https://evil.example" "$BASE/api/me" | tr -d '\r' | grep -i '^access-control-allow-origin:' || true)
[ -z "$ACAO" ] && ok "CORS refuses foreign origin" || bad "CORS allowed a foreign origin: $ACAO"
echo "$BASE" | grep -qE '^https://|^http://(localhost|127\.0\.0\.1)[:/]?' && ok "served over HTTPS (mic works)" || bad "not HTTPS — browsers block the microphone"
[ $fail = 0 ] && echo "SMOKE PASSED" || { echo "SMOKE FAILED"; exit 1; }
