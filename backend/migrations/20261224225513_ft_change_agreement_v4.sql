-- Version-scoped enforcement. Historical rows are not rewritten.
alter table public.ft_flight_changes
 add constraint ft_change_v4_quote_agreement_check check (
  quote->>'termsVersion' is distinct from 'FT-change-2026-12-v4'
  or ((
   jsonb_typeof(quote->'policyText')='array'
   and jsonb_typeof(quote->'paymentAgreement')='object'
   and quote#>>'{paymentAgreement,termsVersion}'=quote->>'termsVersion'
   and quote#>'{paymentAgreement,amountCents}'=quote->'total'
   and quote#>>'{paymentAgreement,currency}'='USD'
   and jsonb_typeof(quote#>'{paymentAgreement,declarations}')='array'
   and jsonb_array_length(quote#>'{paymentAgreement,declarations}')=3
   and jsonb_typeof(quote#>'{paymentAgreement,reviewConfirmations}')='array'
   and jsonb_array_length(quote#>'{paymentAgreement,reviewConfirmations}')=3
   and jsonb_typeof(quote#>'{paymentAgreement,travelInformation}')='array'
   and case when (quote->>'total')::int>0
    then quote#>>'{paymentAgreement,merchant,legalName}'='FareTransit LLC'
    else quote#>'{paymentAgreement,merchant}'='null'::jsonb end
  ) is true)
 ),
 add constraint ft_change_v4_accepted_agreement_check check (
  quote->>'termsVersion' is distinct from 'FT-change-2026-12-v4'
  or consent->>'action' is distinct from 'approve'
  or ((
   consent->'paymentAgreement'=quote->'paymentAgreement'
   and consent->'conditions'=quote->'policyText'
   and consent->'statements'=quote#>'{paymentAgreement,declarations}'
   and consent->'reviewConfirmations'=quote#>'{paymentAgreement,reviewConfirmations}'
   and consent->'amountCents'=quote->'total'
   and consent->>'currency'='USD'
   and consent->>'termsVersion'=quote->>'termsVersion'
   and consent->>'booking'=quote->>'code'
   and consent->>'reference'=id::text
   and consent->>'timezone'='UTC'
   and consent->>'consentEvent'='customer_electronic_approval'
   and length(trim(consent->>'signature'))>=2
   and consent->>'at' is not null
   and consent->>'reviewDigest' ~ '^[0-9a-f]{64}$'
   and consent->>'snapshotHash' ~ '^[0-9a-f]{64}$'
   and consent->>'itineraryHash' ~ '^[0-9a-f]{64}$'
  ) is true)
 );
-- Extend the existing append-only supporting-reference vocabulary, not the
-- payment/ticketing state machine. No existing record is changed or removed.
alter table public.ft_change_activity
 drop constraint ft_change_activity_kind_check,
 add constraint ft_change_activity_kind_check check (
  kind in ('sent','remittance','airline_submitted','reissue_failed','cancellation','dispute','unauthorized','communication','resolution')
 );
