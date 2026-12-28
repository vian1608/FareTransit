#!/usr/bin/env bash
# This script may only run against the disposable GitHub Actions database.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${PGHOST:-}" = localhost
test "${PGDATABASE:-}" = faretransit_qa
PSQL=(psql -X -v ON_ERROR_STOP=1)
"${PSQL[@]}" <<'SQL'
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE TABLE public.bookings (id uuid PRIMARY KEY);
CREATE FUNCTION public.update_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
SQL
"${PSQL[@]}" -f backend/migrations/032_vouchers_and_redemptions.sql
"${PSQL[@]}" <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vouchers, public.voucher_redemptions TO service_role;
INSERT INTO public.bookings (id) VALUES ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
INSERT INTO public.vouchers (id,code,discount_value,max_redemptions,max_redemptions_per_customer) VALUES ('33333333-3333-4333-8333-333333333333','QA-ONLY',20,1,1);
SQL
"${PSQL[@]}" -f backend/migrations/126_atomic_voucher_redemption.sql
"${PSQL[@]}" <<'SQL'
DO $$ BEGIN
 IF has_function_privilege('anon','public.redeem_faretransit_voucher(uuid,uuid,text,text,numeric,numeric,numeric,numeric,numeric)','EXECUTE') OR has_function_privilege('authenticated','public.redeem_faretransit_voucher(uuid,uuid,text,text,numeric,numeric,numeric,numeric,numeric)','EXECUTE') THEN RAISE EXCEPTION 'unexpected public RPC grant'; END IF;
 IF NOT has_function_privilege('service_role','public.redeem_faretransit_voucher(uuid,uuid,text,text,numeric,numeric,numeric,numeric,numeric)','EXECUTE') THEN RAISE EXCEPTION 'service role unable to invoke RPC'; END IF;
END $$;
SQL
r1="SELECT (public.redeem_faretransit_voucher('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','QA-1','ONE@EXAMPLE.INVALID',150,200,20,180,150)).id"
r2="SELECT (public.redeem_faretransit_voucher('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','QA-2','two@example.invalid',150,200,20,180,150)).id"
"${PSQL[@]}" -c "BEGIN; SET LOCAL ROLE service_role; $r1; SELECT pg_sleep(3); COMMIT;" > /tmp/ft-voucher-winner.txt 2>&1 &
winner=$!
sleep 1
if "${PSQL[@]}" -c "SET ROLE service_role; $r2;" > /tmp/ft-voucher-loser.txt 2>&1; then
  echo "Second concurrent redemption improperly succeeded"; exit 1
fi
wait "$winner"
grep -q VOUCHER_EXHAUSTED /tmp/ft-voucher-loser.txt
"${PSQL[@]}" -c "SET ROLE service_role; $r1;"
"${PSQL[@]}" <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM public.voucher_redemptions) <> 1 THEN RAISE EXCEPTION 'idempotency/concurrency failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.voucher_redemptions WHERE status='REDEEMED' AND customer_email='one@example.invalid' AND final_amount=180) THEN RAISE EXCEPTION 'wrong committed redemption'; END IF;
END $$;
SQL
