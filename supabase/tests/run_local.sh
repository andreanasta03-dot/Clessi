#!/usr/bin/env bash
# Prova il database in locale: crea un database pulito, applica le migrazioni e lancia i test.
# Uso: PGHOST=... PGPORT=... PGUSER=postgres ./supabase/tests/run_local.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${TEST_DB:-clessi_test}
psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/local_auth_shim.sql
for f in supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"
done
psql -q -t -A -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/database_test.sql 2>&1 | sed -n "s/.*NOTICE:  //p; /ERROR\|FALLITO/p"
test "${PIPESTATUS[0]}" -eq 0
echo "Tutti i test del database sono passati."
