-- Staging-only until reviewed and concurrency-tested.
-- Serialize voucher redemption checks on the parent voucher row.
-- This closes count-before-insert races across API workers.
CREATE OR REPLACE FUNCTION public.enforce_faretransit_voucher_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  voucher_row public.vouchers%ROWTYPE;
  active_total integer;
  customer_total integer;
  email_normalized text;
BEGIN
  IF NEW.status NOT IN ('RESERVED', 'REDEEMED') THEN
    RETURN NEW;
  END IF;
  SELECT * INTO voucher_row FROM public.vouchers WHERE id = NEW.voucher_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF NOT voucher_row.active
     OR (voucher_row.valid_from IS NOT NULL AND now() < voucher_row.valid_from)
     OR (voucher_row.valid_until IS NOT NULL AND now() > voucher_row.valid_until) THEN
    RAISE EXCEPTION 'VOUCHER_NOT_ACTIVE' USING ERRCODE = 'P0001';
  END IF;

  email_normalized := lower(btrim(coalesce(NEW.customer_email, '')));
  IF email_normalized = '' THEN
    RAISE EXCEPTION 'VOUCHER_CONTACT_EMAIL_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF nullif(lower(btrim(coalesce(voucher_row.assigned_email, ''))), '') IS NOT NULL
     AND lower(btrim(voucher_row.assigned_email)) <> email_normalized THEN
    RAISE EXCEPTION 'VOUCHER_CUSTOMER_RESTRICTED' USING ERRCODE = 'P0001';
  END IF;
  NEW.customer_email := email_normalized;

  SELECT count(*) INTO active_total
  FROM public.voucher_redemptions
  WHERE voucher_id = NEW.voucher_id
    AND status IN ('RESERVED','REDEEMED')
    AND id IS DISTINCT FROM NEW.id;
  IF active_total >= voucher_row.max_redemptions THEN
    RAISE EXCEPTION 'VOUCHER_EXHAUSTED' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO customer_total
  FROM public.voucher_redemptions
  WHERE voucher_id = NEW.voucher_id
    AND customer_email = email_normalized
    AND status IN ('RESERVED','REDEEMED')
    AND id IS DISTINCT FROM NEW.id;
  IF customer_total >= voucher_row.max_redemptions_per_customer THEN
    RAISE EXCEPTION 'VOUCHER_ALREADY_USED' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS faretransit_voucher_limits_guard ON public.voucher_redemptions;
CREATE TRIGGER faretransit_voucher_limits_guard
BEFORE INSERT OR UPDATE OF voucher_id, customer_email, status
ON public.voucher_redemptions
FOR EACH ROW EXECUTE FUNCTION public.enforce_faretransit_voucher_limits();

-- Do not broaden grants or expose the function as a public RPC.
REVOKE ALL ON FUNCTION public.enforce_faretransit_voucher_limits() FROM PUBLIC, anon, authenticated;

-- RPC is mandatory for the booking service. If the migration has not run,
-- discounted requests fail closed instead of silently using the old insert.
-- Only the backend's service_role may invoke the RPC.
CREATE OR REPLACE FUNCTION public.redeem_faretransit_voucher(
  p_voucher_id uuid,
  p_booking_id uuid,
  p_confirmation_code text,
  p_customer_email text,
  p_supplier_price numeric,
  p_price_before_voucher numeric,
  p_discount_amount numeric,
  p_final_amount numeric,
  p_minimum_payable_floor numeric
)
RETURNS public.voucher_redemptions
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  voucher_row public.vouchers%ROWTYPE;
  existing public.voucher_redemptions%ROWTYPE;
  normalized_email text;
BEGIN
  -- Serialize all redemptions for the same voucher across workers.
  SELECT * INTO voucher_row FROM public.vouchers
  WHERE id = p_voucher_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO existing FROM public.voucher_redemptions
  WHERE voucher_id = p_voucher_id AND booking_id = p_booking_id
    AND status = 'REDEEMED'
  LIMIT 1;
  IF FOUND THEN RETURN existing; END IF;

  normalized_email := lower(btrim(coalesce(p_customer_email, '')));
  IF normalized_email = '' THEN
    RAISE EXCEPTION 'VOUCHER_CONTACT_EMAIL_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF NOT voucher_row.active
    OR (voucher_row.valid_from IS NOT NULL AND now() < voucher_row.valid_from)
    OR (voucher_row.valid_until IS NOT NULL AND now() > voucher_row.valid_until) THEN
    RAISE EXCEPTION 'VOUCHER_NOT_ACTIVE' USING ERRCODE = 'P0001';
  END IF;
  IF nullif(lower(btrim(coalesce(voucher_row.assigned_email, ''))), '') IS NOT NULL
    AND lower(btrim(voucher_row.assigned_email)) <> normalized_email THEN
    RAISE EXCEPTION 'VOUCHER_CUSTOMER_RESTRICTED' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.voucher_redemptions
      WHERE voucher_id = p_voucher_id AND status IN ('RESERVED','REDEEMED'))
       >= voucher_row.max_redemptions THEN
    RAISE EXCEPTION 'VOUCHER_EXHAUSTED' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.voucher_redemptions
      WHERE voucher_id = p_voucher_id AND customer_email = normalized_email
      AND status IN ('RESERVED','REDEEMED'))
       >= voucher_row.max_redemptions_per_customer THEN
    RAISE EXCEPTION 'VOUCHER_ALREADY_USED' USING ERRCODE = 'P0001';
  END IF;
  IF p_discount_amount IS NULL OR p_discount_amount <= 0
     OR p_final_amount IS NULL OR p_final_amount < 0
     OR p_price_before_voucher IS NULL OR p_price_before_voucher < 150
     OR p_final_amount < coalesce(p_minimum_payable_floor, 0)
     OR p_discount_amount > voucher_row.discount_value THEN
    RAISE EXCEPTION 'VOUCHER_INVALID_PRICE' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.voucher_redemptions (
    voucher_id, booking_id, confirmation_code, customer_email,
    supplier_price, price_before_voucher, discount_amount,
    final_amount, minimum_payable_floor, status, redeemed_at
  ) VALUES (
    p_voucher_id, p_booking_id, p_confirmation_code, normalized_email,
    p_supplier_price, p_price_before_voucher, p_discount_amount,
    p_final_amount, p_minimum_payable_floor, 'REDEEMED', now()
  ) RETURNING * INTO existing;
  RETURN existing;
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_faretransit_voucher(
  uuid, uuid, text, text, numeric, numeric, numeric, numeric, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_faretransit_voucher(
  uuid, uuid, text, text, numeric, numeric, numeric, numeric, numeric
) TO service_role;
