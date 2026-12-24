// Mirrored across the independently deployed frontend and backend. Parity is tested.
export const legacyVersion='FT-change-2026-12-v3';
export const agreementVersion='FT-change-2026-12-v4';
export const version='FT-change-2026-12-v5';
export const notice='A later flight change requires separate approval of its itinerary and exact amount. FareTransit LLC collects the payment as merchant and may remit airline charges to the airline. Fare differences and penalties are generally non-refundable once processed, subject to airline rules and applicable law.';
export const disclosure='Your payment will be collected by FareTransit LLC and may be remitted directly to the airline to process your requested flight change. Airline fare differences and change penalties are generally non-refundable once processed, subject to applicable airline rules and legal requirements.';
export const retention='FareTransit LLC may retain electronic authorizations, accepted terms, booking details, communications, payment and airline records as transaction evidence. Where permitted, necessary records may be shared with payment processors, acquiring banks, card networks, airlines or other authorized parties to verify a transaction or respond to a dispute. Applicable privacy, security and retention requirements apply.';
export const legacyPolicy=[
 ['Payment collection and airline remittance',
 'FareTransit LLC is the merchant collecting payment for your requested flight change. The total may include airline-imposed fare differences, change penalties, additional taxes and other disclosed charges. FareTransit collects payment through its payment provider and remits applicable charges to the airline or its authorized distribution channel. Some or all of the payment may be payable to the airline. No separate FareTransit service fee is included unless expressly identified in the payment breakdown.'],
 ['Important payment and refund disclosure',disclosure],
 ['Voluntary changes and cancellations',
 'After the change is processed, the ticket is reissued and airline costs are incurred or remitted, the payment is generally final to the extent allowed by fare rules and law. This may include fare differences, penalties, surcharges, taxes and other authorized charges. Refundable taxes and mandatory refunds remain payable. A change of mind, voluntary cancellation, failure to travel or dissatisfaction with a correctly completed change does not automatically qualify for a refund.'],
 ['Airline charges and refunds',
 'The airline sets its charges under the applicable fare rules and may retain them after a voluntary cancellation. FareTransit cannot guarantee recovery of amounts committed or paid to the airline. We process refunds under airline rules and applicable law. Mandatory refunds do not depend on our recovery of funds from a supplier.'],
 ['Authorization and completion',
 'Review names, dates, airports, connections and the payment breakdown. Approval covers only this quote and itinerary. Changes to either require fresh approval. Payment is subject to applicable provider terms. After successful payment, FareTransit requests the change subject to availability and airline approval. Only confirmed ticket reissue completes the change. We retain available payment, remittance and reissue records.'],
 ['Transaction disputes',
 'By authorizing, you confirm your review and agree not to initiate an unjustified dispute solely to reverse an authorized and correctly completed change because you changed your mind or dislike the fare difference. Please promptly report unauthorized, incorrect, duplicate or unfulfilled transactions to support@faretransit.com. You can contact your bank directly. Nothing here limits legitimate statutory, banking, card-network, refund or dispute rights, or extends any deadline.'],
 ['Authorization evidence',retention]
];
export const acceptance='I confirm that I have reviewed the proposed flight changes, passenger details, travel dates, and applicable payment conditions. I understand that FareTransit LLC is collecting the displayed amount as the merchant and may remit the applicable airline charges to the airline. I acknowledge that airline fare differences and change penalties are generally non-refundable once processed, subject to applicable airline rules and legal requirements. I authorize FareTransit LLC to charge the displayed amount to my selected payment method.';

// The legacy policy and acceptance above are kept verbatim for outstanding and historical v3 requests.
export const disputeTerms=[
 'Once the authorized flight change has been processed and the applicable airline charges have been incurred or remitted, the associated payment is generally final and non-refundable, subject to applicable airline fare rules and mandatory legal requirements.',
 'I understand that airline fare differences, change penalties, additional taxes, and other applicable airline charges may be non-refundable once processed.',
 'I agree not to initiate an unjustified payment dispute or chargeback solely because I subsequently change my mind, become dissatisfied with an otherwise correctly processed transaction, or no longer wish to proceed with the authorized flight change.',
 'If a transaction is unauthorized, duplicated, incorrectly charged, or not completed as agreed, I retain the right to raise the matter through the appropriate channels. Nothing in this authorization waives any mandatory consumer, banking, or card-network rights.'
].join('\n\n');
export const policy=[...legacyPolicy.slice(0,-1),['Non-refundable payment & transaction dispute terms',disputeTerms],legacyPolicy.at(-1)];
export const paymentDeclaration=amount=>[
 'I expressly authorize FareTransit LLC to charge my selected payment method for the total amount of '+amount+' in connection with my requested flight change.',
 'I acknowledge that FareTransit LLC is the merchant responsible for collecting this payment. I understand that the collected funds may subsequently be remitted to the airline or its authorized ticketing or distribution channel to process my requested flight modification.',
 'I understand that this payment may include airline-imposed fare differences, change penalties, additional taxes, and other applicable charges. The amount collected is not necessarily revenue retained by FareTransit LLC.',
 'I have reviewed and approved the proposed flight itinerary, passenger details, and payment breakdown before authorizing this transaction.'
].join('\n\n');
export const travelConfirmation='Only the listed flights and passengers are included. Check names, airports, dates, baggage and seats. A change is confirmed only after airline verification. Contact FareTransit for corrections.';

// v5 is a distinct, frozen set of required customer declarations. Do not edit
// these strings in place after release; introduce a new version instead.
export const paymentCheckboxes=amount=>[
 ['merchant','Merchant Authorization','I authorize FareTransit LLC, as the merchant responsible for collecting payment, to charge my selected payment method for the displayed amount of '+amount+' for my requested flight change. I understand that the charge may appear under the FareTransit LLC merchant name.'],
 ['remittance','Airline Remittance Disclosure','I understand that FareTransit LLC collects this payment and may remit the applicable amount to the airline or its authorized ticketing or distribution channel. The amount collected may include airline fare differences, penalties, taxes, and other applicable charges and is not necessarily retained by FareTransit.'],
 ['refund','Non-Refundable Payment Conditions','I understand that once my requested flight change has been processed, the ticket reissued, and applicable airline charges incurred or remitted, the associated payment is generally non-refundable, subject to applicable airline rules and mandatory legal requirements.'],
 ['itinerary','Itinerary & Payment Confirmation','I have carefully reviewed and approved the proposed flight itinerary, passenger names, travel dates, airports, connections, and total payment amount displayed on this page.'],
 ['dispute','Transaction Dispute Acknowledgment','I understand that I should contact FareTransit promptly if I identify an unauthorized, duplicate, incorrect, or unfulfilled transaction. I agree not to initiate an unjustified payment dispute solely because I subsequently change my mind or become dissatisfied with an otherwise correctly processed and authorized transaction. My lawful payment dispute and consumer protection rights remain unaffected.']
].map(([id,title,text])=>({id,title,text}));
export const paymentDisclosures=amount=>[
 ['Merchant of Record','Your payment will be collected by FareTransit LLC. The charge may appear on your payment statement under the merchant name FareTransit LLC or its applicable billing descriptor.'],
 ['Airline Payment Remittance','FareTransit LLC collects the payment and remits the applicable airline charges to the airline or its authorized ticketing or distribution channel to process your requested flight change. The amount collected is not necessarily revenue retained by FareTransit.'],
 ['Payment Amount','You are authorizing a payment of '+amount+'. This amount represents the charges displayed in your flight change payment summary.'],
 ['Refund Conditions','Once the requested flight change has been processed, the ticket reissued, and applicable airline charges incurred or remitted, the associated payment is generally non-refundable, subject to applicable airline fare rules and mandatory legal requirements.'],
 ['Customer Authorization','By proceeding, you confirm that you have reviewed the proposed itinerary, passenger information, payment breakdown, and applicable terms and conditions. A subsequent change of mind does not automatically entitle you to a refund for charges already incurred. A customer cannot waive legitimate statutory, banking, card-network, or consumer protection rights.']
].map(([title,text])=>({title,text}));
export const signatureDeclaration='By signing electronically, I confirm that I accept all the applicable terms and conditions displayed on this page and authorize only this flight change and the displayed amount.';
export const authorizationNotice='Your authorization will be recorded electronically. Payment processing and airline ticket reissuance are separate steps and will be confirmed independently.';
