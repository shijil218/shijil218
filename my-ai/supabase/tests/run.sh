#!/usr/bin/env bash
# Validates migrations + RLS against a throwaway local Postgres (needs postgres binaries + psql).
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
D=$(mktemp -d); trap 'su postgres -c "$PGBIN/pg_ctl -D $D stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
chown postgres "$D"
su postgres -c "$PGBIN/initdb -D $D -A trust >/dev/null && $PGBIN/pg_ctl -D $D -o '-p 54399 -k /tmp' -l $D/log start >/dev/null"
sleep 2
P="psql -h /tmp -p 54399 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "create database t" ; P="$P -d t"
$P -f tests/stub_auth.sql
for f in migrations/*.sql; do echo "applying $f"; $P -f "$f"; done
$P -f tests/rls.sql
