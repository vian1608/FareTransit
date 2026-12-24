-- v5-only checks. Existing write-once quote/consent trigger and v3/v4 records remain unchanged.
alter table public.ft_flight_changes
 add constraint ft_change_v5_quote_agreement_check check (
  quote->>'termsVersion' is distinct from 'FT-change-2026-12-v5'
  or ((
   jsonb_typeof(quote->'policyText')='array'
   and jsonb_typeof(quote->'paymentAgreement')='object'
   and quote#>>'{paymentAgreement,termsVersion}'=quote->>'termsVersion'
   and quote#>'{paymentAgreement,amountCents}'=quote->'total'
   and quote#>>'{paymentAgreement,currency}'='USD'
   and jsonb_typeof(quote#>'{paymentAgreement,declarations}')='array'
   and jsonb_array_length(quote#>'{paymentAgreement,declarations}')=case when (quote->>'total')::int>0 then 5 else 3 end
   and jsonb_typeof(quote#>'{paymentAgreement,reviewConfirmations}')='array'
   and jsonb_array_length(quote#>'{paymentAgreement,reviewConfirmations}')=case when (quote->>'total')::int>0 then 0 else 3 end
   and jsonb_typeof(quote#>'{paymentAgreement,travelInformation}')='array'
   and jsonb_array_length(quote->'policyText')>0
   and jsonb_typeof(quote->'total')='number'
   and (quote->>'total')::int>=0
   and jsonb_typeof(quote->'cents')='array'
   and jsonb_array_length(quote->'cents')=4
   and (quote->>'total')::int=(quote#>>'{cents,0}')::int+(quote#>>'{cents,1}')::int+(quote#>>'{cents,2}')::int+(quote#>>'{cents,3}')::int
   and least((quote#>>'{cents,0}')::int,(quote#>>'{cents,1}')::int,(quote#>>'{cents,2}')::int,(quote#>>'{cents,3}')::int)>=0
   and case when (quote->>'total')::int>0
    then quote#>>'{paymentAgreement,merchant,legalName}'='FareTransit LLC'
     and jsonb_typeof(quote#>'{paymentAgreement,checkboxes}')='array'
     and jsonb_array_length(quote#>'{paymentAgreement,checkboxes}')=5
     and jsonb_typeof(quote#>'{paymentAgreement,paymentDisclosures}')='array'
     and jsonb_array_length(quote#>'{paymentAgreement,paymentDisclosures}')=5
     and length(quote#>>'{paymentAgreement,signatureDeclaration}')>0
     and length(quote#>>'{paymentAgreement,authorizationNotice}')>0
     and quote#>>'{paymentAgreement,checkboxes,0,id}'='merchant'
     and quote#>'{paymentAgreement,checkboxes,0,text}'=quote#>'{paymentAgreement,declarations,0}'
     and length(quote#>>'{paymentAgreement,checkboxes,0,text}')>0
     and length(quote#>>'{paymentAgreement,checkboxes,0,title}')>0
     and quote#>>'{paymentAgreement,checkboxes,1,id}'='remittance'
     and quote#>'{paymentAgreement,checkboxes,1,text}'=quote#>'{paymentAgreement,declarations,1}'
     and length(quote#>>'{paymentAgreement,checkboxes,1,text}')>0
     and length(quote#>>'{paymentAgreement,checkboxes,1,title}')>0
     and quote#>>'{paymentAgreement,checkboxes,2,id}'='refund'
     and quote#>'{paymentAgreement,checkboxes,2,text}'=quote#>'{paymentAgreement,declarations,2}'
     and length(quote#>>'{paymentAgreement,checkboxes,2,text}')>0
     and length(quote#>>'{paymentAgreement,checkboxes,2,title}')>0
     and quote#>>'{paymentAgreement,checkboxes,3,id}'='itinerary'
     and quote#>'{paymentAgreement,checkboxes,3,text}'=quote#>'{paymentAgreement,declarations,3}'
     and length(quote#>>'{paymentAgreement,checkboxes,3,text}')>0
     and length(quote#>>'{paymentAgreement,checkboxes,3,title}')>0
     and quote#>>'{paymentAgreement,checkboxes,4,id}'='dispute'
     and quote#>'{paymentAgreement,checkboxes,4,text}'=quote#>'{paymentAgreement,declarations,4}'
     and length(quote#>>'{paymentAgreement,checkboxes,4,text}')>0
     and length(quote#>>'{paymentAgreement,checkboxes,4,title}')>0
    else quote#>'{paymentAgreement,merchant}'='null'::jsonb end
  ) is true)
 ),
 add constraint ft_change_v5_accepted_agreement_check check (
  quote->>'termsVersion' is distinct from 'FT-change-2026-12-v5'
  or (consent->>'action' is distinct from 'approve' and state not in ('approved','paid','recorded'))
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
   and consent->>'action'='approve'
   and case when (quote->>'total')::int>0 then
     consent->>'signatureDeclaration'=quote#>>'{paymentAgreement,signatureDeclaration}'
     and consent->'checkboxAcceptances'=jsonb_build_array(
      (quote#>'{paymentAgreement,checkboxes,0}') || jsonb_build_object('accepted',true,'acceptedAt',consent->>'at','authorizationReference',id::text,'termsVersion',quote->>'termsVersion'),
      (quote#>'{paymentAgreement,checkboxes,1}') || jsonb_build_object('accepted',true,'acceptedAt',consent->>'at','authorizationReference',id::text,'termsVersion',quote->>'termsVersion'),
      (quote#>'{paymentAgreement,checkboxes,2}') || jsonb_build_object('accepted',true,'acceptedAt',consent->>'at','authorizationReference',id::text,'termsVersion',quote->>'termsVersion'),
      (quote#>'{paymentAgreement,checkboxes,3}') || jsonb_build_object('accepted',true,'acceptedAt',consent->>'at','authorizationReference',id::text,'termsVersion',quote->>'termsVersion'),
      (quote#>'{paymentAgreement,checkboxes,4}') || jsonb_build_object('accepted',true,'acceptedAt',consent->>'at','authorizationReference',id::text,'termsVersion',quote->>'termsVersion')
     )
    else consent->'checkboxAcceptances' is null end
  ) is true)
 );
