import {policy,version} from '../change-policy.mjs';
import React from 'react';
import { Helmet } from 'react-helmet-async';
import { InfoPageShell, InfoSection } from '../components/InfoPageLayout';

const TOC = [
  { id: 'flight-changes', label: 'Flight Change Payments' },
  { id: 'fare-rules', label: 'General Airline Fare Rules' },
  { id: 'service-fees', label: 'Agency Service Fees' },
  { id: 'cancellations', label: 'Cancellations and Changes' },
  { id: 'schedule-changes', label: 'Schedule Changes' },
];

const RefundPolicy = () => {
  return (
    <>
      <Helmet>
        <title>Refund & Cancellation Policy | FareTransit</title>
        <meta name="description" content="Review FareTransit LLC refund, cancellation, airline fare-rule, service-fee, schedule-change, and re-accommodation policies." />
        <link rel="canonical" href="https://www.faretransit.com/refund-policy" />
      </Helmet>

      <InfoPageShell
        eyebrow="Booking policies"
        title="Refund & Cancellation Policy"
        description="Understand fare rules, cancellations, schedule changes, refund processing, and the responsibilities that apply to your booking."
        updated="December 24, 2026"
        icon="fas fa-undo-alt"
        toc={TOC}
        supportProps={{
          title: 'Need help with an existing booking?',
          text: 'Have your reservation details ready and our team can help you understand the applicable fare rules and next steps.',
          secondaryLabel: 'View My Bookings',
          secondaryTo: '/my-bookings',
        }}
      >
        <InfoSection number="01" id="fare-rules" title="General Airline Fare Rules" icon="fas fa-ticket-alt">
          <p>FareTransit LLC acts as a travel intermediary. Ticket flexibility, transferability and refunds depend on the applicable fare rules and mandatory legal protections.</p>
        </InfoSection>

        <InfoSection number="02" id="service-fees" title="Agency Service Fees" icon="fas fa-receipt">
          <p>Only separately identified and approved service fees apply. Their refundability follows the disclosed terms and applicable law.</p>
        </InfoSection>

        <InfoSection number="03" id="cancellations" title="Cancellations and Changes" icon="fas fa-exchange-alt">
          <p>Contact us before departure to request a voluntary cancellation or change. Fare differences and penalties may apply. Missing a flight may affect remaining segments or ticket value under the applicable fare rules.</p>
        </InfoSection>

        <InfoSection number="04" id="schedule-changes" title="Involuntary Cancellations (Schedule Changes)" icon="fas fa-calendar-times">
          <p>If an airline cancels or significantly changes a flight and you do not accept alternative transportation or compensation, you may be entitled to a refund. FareTransit LLC will issue refunds for which it is responsible within the legally required time, regardless of supplier reimbursement.</p>
        </InfoSection>
        <InfoSection number="FT" id="flight-changes" title="Flight Change Payments" icon="fas fa-plane">
          <p>Customer-requested changes · {version}</p>
          {policy.map(([title,text])=><div key={title}><h3>{title}</h3><p>{text}</p></div>)}
        </InfoSection>
      </InfoPageShell>
    </>
  );
};

export default RefundPolicy;
