-- Optional transaction references belong to each payment split, not to a booking total.
ALTER TABLE public.booking_payment_splits ADD COLUMN IF NOT EXISTS transaction_reference varchar(100);
ALTER TABLE public.payment_authorization_splits ADD COLUMN IF NOT EXISTS transaction_reference varchar(100);
COMMENT ON COLUMN public.booking_payment_splits.transaction_reference IS 'Optional externally supplied transaction/reference ID; not card details.';
COMMENT ON COLUMN public.payment_authorization_splits.transaction_reference IS 'Optional externally supplied transaction/reference ID; distinct from authorization split_reference.';
NOTIFY pgrst, 'reload schema';
