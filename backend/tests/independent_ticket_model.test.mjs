import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTicket,validateTicket,cents,paymentTotal} from '../src/modules/independent-tickets/ticket.model.mjs';
import {renderTicket} from '../src/modules/independent-tickets/ticket.renderer.mjs';
test('merchant cents are exact and card secrets are not retained',()=>{
 const d=normalizeTicket({payment:{show:true,merchants:[{merchant:'FareTransit',amount:'79.99',cardLast4:'1234',cardNumber:'1234567890123456',cvv:'123',status:'charged'},{merchant:'Airline',amount:'450.00',status:'charged'}]}});
 assert.equal(paymentTotal(d,'charged'),52999); assert.equal(cents('1.001'),null); assert.ok(!JSON.stringify(d).includes('1234567890123456')); assert.ok(!JSON.stringify(d).includes('cvv'));
});
test('notes are conditional and HTML escaped',()=>{
 assert.doesNotMatch(renderTicket(normalizeTicket({})),/Special notes/);
 assert.match(renderTicket(normalizeTicket({notes:'<script>alert(1)</script>'})),/&lt;script&gt;/);
});
test('incomplete ticket cannot be sent',()=>assert.ok(validateTicket(normalizeTicket({documentType:'ticket'}),{sending:true}).length>0));

test('ticket header omits travel agency subtitle while retaining agency attribution',()=>{
 const html=renderTicket(normalizeTicket({}));
 assert.doesNotMatch(html,/<small>Travel agency<\/small>/i);
 assert.match(html,/Prepared by FareTransit LLC/);
});

test('flight presentation formats local dates and calculates known-zone durations and connections',async()=>{
 const {flightDisplay,connectionDisplay}=await import('../src/modules/independent-tickets/ticket.flight-display.mjs');
 const first={from:'XNA',to:'IAH',departureDate:'2026-11-26',arrivalDate:'2026-11-26',departureTime:'06:30',arrivalTime:'08:28'};
 const second={from:'IAH',to:'LIR',departureDate:'2026-11-26',arrivalDate:'2026-11-26',departureTime:'09:35',arrivalTime:'13:10'};
 assert.equal(flightDisplay(first).departureTime,'6:30 AM');
 assert.equal(flightDisplay(first).duration,'1h 58m');
 assert.equal(connectionDisplay(first,second).duration,'1h 7m');
 assert.equal(flightDisplay(second).duration,'3h 35m');
 assert.equal(flightDisplay({...first,from:'ZZZ'}).duration,'');
 assert.equal(flightDisplay({...first,arrivalDate:''}).duration,'');
 assert.equal(flightDisplay({...first,arrivalDate:'2026-11-27'}).dayShift,'+1 day');
 const html=renderTicket(normalizeTicket({segments:[{...first,carrier:'UA',flight:'4477'},{...second,carrier:'UA',flight:'1512'}]}));
 assert.match(html,/6:30 AM/);assert.match(html,/1h 7m layover/);assert.match(html,/Guanacaste Airport/);
});

test('passenger and airline confirmation cards preserve original identifiers and omit absent ticket numbers',()=>{
 const html=renderTicket(normalizeTicket({passengers:[{name:'Sample & Traveler',ticketNumber:'0160000000000'},{name:'Second Traveler'}],references:[{carrier:'UA',pnr:'ABC123'}]}));
 assert.match(html,/PASSENGER 01/);assert.match(html,/PASSENGER 02/);
 assert.match(html,/Sample &amp; Traveler/);assert.match(html,/0160000000000/);
 assert.equal((html.match(/E-TICKET NUMBER/g)||[]).length,1);
 assert.match(html,/CONFIRMATION CODE \(PNR\)/);assert.match(html,/ABC123/);
 assert.match(html,/\/assets\/airlines\/ua\.png/);
});

test('payment presentation retains separate merchant transactions and status-specific totals',()=>{
 const d=normalizeTicket({payment:{show:true,merchants:[{merchant:'FareTransit',amount:'902.00',cardBrand:'AMEX',cardLast4:'1111',status:'charged'},{merchant:'FareTransit',amount:'335.61',cardBrand:'AMEX',cardLast4:'2222',status:'charged'},{merchant:'Airline',amount:'25.00',status:'authorized'}]},notes:'Seat selection offered.'});
 const html=renderTicket(d);
 assert.match(html,/\$1,237\.61/);assert.match(html,/\$902\.00/);assert.match(html,/\$335\.61/);
 assert.match(html,/AMEX ending in 1111/);assert.match(html,/AMEX ending in 2222/);
 assert.match(html,/Total charged/);assert.match(html,/Total authorized/);
 assert.match(html,/Seat selection offered\./);assert.match(html,/mailto:support@faretransit\.com/);
 assert.doesNotMatch(renderTicket(normalizeTicket({})),/Payment & merchant charges/);
 assert.match(renderTicket(normalizeTicket({payment:{show:true,merchants:[{merchant:'Sample',amount:'',status:'pending'}]}})),/Amount to be confirmed/);
});

test('independent ticket generates a real PDF without sending email',async()=>{
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 const d=normalizeTicket({customer:{email:'sample@example.test'},passengers:[{name:'Sample Traveler',ticketNumber:'0160000000000'}],references:[{carrier:'UA',pnr:'ABC123'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00',baggage:'1 carry-on · 2 checked bags'}],payment:{show:true,merchants:[{merchant:'Sample Merchant',amount:'123.45',status:'charged',cardLast4:'1111'}]},notes:'Sample only.',documentType:'ticket'});
 const pdf=await generateTicketPdf(d,{reference:'FT-ET-TEST',createdAt:'2026-11-26T00:00:00Z',draft:true});
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.length>1000&&pdf.length<5*1024*1024);
});

test('multiple ticket recipients deduplicate while preserving legacy primary key',async()=>{
 const {recipientEntries,archivePathForJob}=await import('../src/modules/independent-tickets/ticket.recipients.mjs');
 const group='a'.repeat(64),primary='traveler@example.test';
 const entries=recipientEntries(primary,['TRAVELER@example.test','other@example.test',' OTHER@example.test '],group,{includePrimary:true});
 assert.equal(entries.length,2);assert.equal(entries[0].key,group);assert.notEqual(entries[1].key,group);
 assert.deepEqual(recipientEntries(primary,['other@example.test'],group),[entries[1]]);
 assert.throws(()=>recipientEntries(primary,['invalid'],group));
 assert.throws(()=>recipientEntries(primary,Array(5).fill(primary),group,{includePrimary:true}));
 assert.deepEqual(archivePathForJob({id:'old',payload:{group_key:group}}),{path:group+'.pdf',existingOnly:false});
 const original='00000000-0000-0000-0000-000000000001.pdf';
 assert.deepEqual(archivePathForJob({id:'new',payload:{archive_path:original,group_key:group}}),{path:original,existingOnly:true});
 assert.throws(()=>archivePathForJob({id:'new',payload:{archive_path:'../private.pdf'}}));
});

test('optional seats belong to a passenger and stable flight, never display empty placeholders',async()=>{
 const {seatFlightKey}=await import('../src/modules/independent-tickets/ticket.seats.mjs');
 const {ticketText}=await import('../src/modules/independent-tickets/ticket.renderer.mjs');
 const first={direction:'outbound',carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'};
 const second={...first,direction:'inbound',flight:'124',from:'SFO',to:'EWR',departureDate:'2027-01-03',arrivalDate:'2027-01-03'};
 const input={customer:{email:'sample@example.test'},passengers:[{name:'Sample A',seats:[{flightKey:seatFlightKey(first),seat:'12a'}]},{name:'Sample B'}],segments:[first,second]};
 const off=normalizeTicket(input);assert.doesNotMatch(renderTicket(off),/data-seat-badge/);assert.doesNotMatch(ticketText(off),/Assigned seat/);
 const empty=normalizeTicket({...input,seatAssignmentsEnabled:true,passengers:[{name:'Sample B'}]});assert.doesNotMatch(renderTicket(empty),/data-seat-badge/);
 const on=normalizeTicket({...input,seatAssignmentsEnabled:true});assert.deepEqual(validateTicket(on),[]);
 const html=renderTicket(on);assert.equal((html.match(/data-seat-badge="true"/g)||[]).length,1);assert.doesNotMatch(html,/Assigned seats/);assert.match(html,/12A/);assert.doesNotMatch(html,/Not assigned/);
 assert.match(ticketText(on),/Assigned seat \(outbound\): UA 123.*12A/);
 const reordered=normalizeTicket({...input,seatAssignmentsEnabled:true,segments:[second,first]});assert.match(ticketText(reordered),/Assigned seat \(outbound\): UA 123.*12A/);
 const duplicate=normalizeTicket({...input,seatAssignmentsEnabled:true,passengers:[input.passengers[0],{name:'Sample B',seats:input.passengers[0].seats}]});
 assert.ok(validateTicket(duplicate).some(e=>e.includes('Duplicate seat 12A')));
 const changed=normalizeTicket({...input,seatAssignmentsEnabled:true,segments:[{...first,flight:'999'},second]});assert.ok(validateTicket(changed).some(e=>e.includes('missing or ambiguous flight')));
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');const pdf=await generateTicketPdf(on,{draft:true});assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
});
test('field-specific validation identifies arrival and ticket number errors',()=>{
 const d=normalizeTicket({customer:{email:'sample@example.test'},documentType:'ticket',passengers:[{name:'Sample Passenger',ticketNumber:'00000000000000'}],references:[{carrier:'UA',pnr:'ABC123'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}]});
 const errors=validateTicket(d);assert.ok(errors.some(e=>e.includes('Segment 1')&&e.includes('arrival date')));assert.ok(errors.some(e=>e.includes('14 digits')&&e.includes('13 digits')));
 d.segments[0].arrivalDate='2027-01-01';d.passengers[0].ticketNumber='000-0000000000';assert.deepEqual(validateTicket(d),[]);
});

test('PDF footer never creates blank overflow pages; single leg fits one page',async()=>{
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 const d=normalizeTicket({customer:{email:'sample@example.test'},passengers:[{name:'Sample Traveler'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}]});
 const pdf=await generateTicketPdf(d);
 const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
 assert.equal(pages,1);
});
test('four-leg round trip with seats, payment and notes fits at most three pages',async()=>{
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 const {seatFlightKey}=await import('../src/modules/independent-tickets/ticket.seats.mjs');
 const leg=(direction,flight,from,to,date,departureTime,arrivalTime)=>({direction,carrier:'UA',flight,from,to,departureDate:date,arrivalDate:date,departureTime,arrivalTime,baggage:'1 carry-on'});
 const segments=[leg('outbound','4477','XNA','IAH','2027-01-01','06:30','08:28'),leg('outbound','1512','IAH','LIR','2027-01-01','09:35','13:10'),leg('inbound','1918','LIR','DEN','2027-01-04','13:00','17:31'),leg('inbound','1048','DEN','XNA','2027-01-04','20:40','23:29')];
 const d=normalizeTicket({customer:{email:'sample@example.test'},documentType:'ticket',seatAssignmentsEnabled:true,passengers:[{name:'Sample Traveler',ticketNumber:'0160000000000',seats:segments.map((s,i)=>({flightKey:seatFlightKey(s),seat:['12A','14C','18F','10B'][i]}))}],references:[{carrier:'UA',pnr:'ABC123'}],segments,payment:{show:true,merchants:[{merchant:'FareTransit',amount:'902.00',cardBrand:'AMEX',cardLast4:'1111',status:'charged'},{merchant:'FareTransit',amount:'335.61',cardBrand:'AMEX',cardLast4:'2222',status:'charged'}]},notes:'Seat selection has been offered.'});
 const pdf=await generateTicketPdf(d,{reference:'FT-ET-SAMPLE'});
 const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
 assert.ok(pages>=2&&pages<=3,'Expected 2–3 content pages, got '+pages);
});

test('email subject uses airline and PNR, not internal FareTransit reference',async()=>{
 const {ticketSubject,deliverySubject}=await import('../src/modules/independent-tickets/ticket.subject.mjs');
 const snapshot=normalizeTicket({references:[{carrier:'UA',pnr:'ABC123'}],segments:[{carrier:'UA'}]});
 assert.equal(ticketSubject(snapshot),'E-Ticket — United Airlines · ABC123');
 assert.equal(ticketSubject(normalizeTicket({segments:[{carrier:'UA'}]})),'E-Ticket — United Airlines');
 assert.equal(ticketSubject(normalizeTicket({segments:[{carrier:'UA'},{carrier:'AA'}],references:[{carrier:'UA',pnr:'ABC123'}]})),'E-Ticket — United Airlines +1 · ABC123');
 assert.equal(ticketSubject(normalizeTicket({})),'E-Ticket');
 const old={subject:'FareTransit — Flight itinerary · FT-ET-OLD',snapshot};
 assert.equal(deliverySubject(old),old.subject);
 assert.equal(deliverySubject({...old,source_delivery_id:'original'}),ticketSubject(snapshot));
});

test('PDF header shows airline PNR without displaying the internal document reference',async()=>{
 const {pdfConfirmationLine}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 assert.equal(pdfConfirmationLine(normalizeTicket({references:[{carrier:'UA',pnr:'ABC123'}]})),'Airline confirmation: ABC123');
 assert.equal(pdfConfirmationLine(normalizeTicket({references:[{carrier:'UA',pnr:'ABC123'},{carrier:'AA',pnr:'DEF456'}]})),'Airline confirmations: see confirmation details below');
 assert.equal(pdfConfirmationLine(normalizeTicket({})),'');
});

test('email and PDF share the compact title and airline confirmation; header logos have no visible airline name',async()=>{
 const {ticketTitle,ticketConfirmationLine}=await import('../src/modules/independent-tickets/ticket.header.mjs');
 const {ticketText}=await import('../src/modules/independent-tickets/ticket.renderer.mjs');
 const d=normalizeTicket({documentType:'ticket',references:[{carrier:'UA',pnr:'ABC123'}],segments:[{carrier:'UA'}]});
 const html=renderTicket(d),header=html.slice(0,html.indexOf('Passenger details'));
 assert.equal(ticketTitle(d),'E-Ticket & Itinerary');
 assert.match(header,/E-Ticket &amp; Itinerary/);
 assert.match(header,/Airline confirmation: ABC123/);
 assert.match(header,/border-radius:10px/);
 assert.match(header,/\/assets\/airlines\/ua\.png/);
 assert.doesNotMatch(header,/>United Airlines</);
 assert.doesNotMatch(header,/E-ticket receipt|FareTransit document reference/);
 assert.match(ticketText(d),/FareTransit — E-Ticket & Itinerary/);
 assert.equal(ticketTitle(normalizeTicket({})),'Flight Itinerary');
 assert.equal(ticketConfirmationLine(normalizeTicket({})),'');
 assert.doesNotMatch(renderTicket(normalizeTicket({})),/Airline confirmation:/);
});

test('customer support number appears in HTML, plain text and PDF footer',async()=>{
 const {ticketText}=await import('../src/modules/independent-tickets/ticket.renderer.mjs');
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 const d=normalizeTicket({customer:{email:'sample@example.test'},passengers:[{name:'Sample Traveler'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}]});
 const html=renderTicket(d),footer=html.slice(html.indexOf('Prepared by FareTransit LLC'));
 assert.match(footer,/href="tel:\+18009523332">\+1 \(800\) 952-3332<\/a>/);
 assert.match(ticketText(d),/\+1 \(800\) 952-3332/);
 const pdf=await generateTicketPdf(d);const raw=pdf.toString('latin1');
 assert.match(raw,/tel:\+18009523332/);
 assert.equal((raw.match(/\/Type\s*\/Page\b/g)||[]).length,1);
});

test('compact seat badges contain only the seat number, in displayed itinerary order, inside the passenger card',async()=>{
 const {seatFlightKey,passengerSeatBadges}=await import('../src/modules/independent-tickets/ticket.seats.mjs');
 const leg=(direction,flight,from,to,date)=>({direction,carrier:'UA',flight,from,to,departureDate:date,arrivalDate:date,departureTime:'10:00',arrivalTime:'13:00'});
 const segments=[leg('outbound','4477','XNA','IAH','2027-01-01'),leg('outbound','1512','IAH','LIR','2027-01-01'),leg('inbound','1918','LIR','DEN','2027-01-04'),leg('inbound','1048','DEN','XNA','2027-01-04')];
 const numbers=['17C','30C','30D','29C'];
 const seats=segments.map((s,i)=>({flightKey:seatFlightKey(s),seat:numbers[i]})).reverse();
 const d=normalizeTicket({seatAssignmentsEnabled:true,passengers:[{name:'Sample Traveler',ticketNumber:'0160000000000',seats},{name:'Second Traveler'}],segments});
 assert.deepEqual(passengerSeatBadges(d,d.passengers[0]).map(l=>l.seat),numbers);
 const html=renderTicket(d);const cards=html.slice(html.indexOf('Passenger details'),html.indexOf('Outbound journey'));
 assert.deepEqual([...cards.matchAll(/<span data-seat-badge="true"[^>]*>([^<]+)<\/span>/g)].map(m=>m[1]),numbers);
 assert.ok(cards.indexOf('29C')<cards.indexOf('Second Traveler'));
 assert.doesNotMatch(cards,/Assigned seats|>OUTBOUND<|>INBOUND</);
 const partial=normalizeTicket({...d,passengers:[{...d.passengers[0],seats:seats.slice(1,3)}]});
 assert.equal((renderTicket(partial).match(/data-seat-badge="true"/g)||[]).length,2);
 const empty=normalizeTicket({...d,passengers:[{name:'Sample Traveler'}]});assert.doesNotMatch(renderTicket(empty),/data-seat-badge/);
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 const pdf=await generateTicketPdf(d);assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
});

test('review link and independent returning customer offer render in email, text and PDF',async()=>{
 const {ticketText}=await import('../src/modules/independent-tickets/ticket.renderer.mjs');
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 const d=normalizeTicket({customer:{email:'sample@example.test'},passengers:[{name:'Sample Traveler'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}]});
 const html=renderTicket(d);
 assert.match(html,/href="https:\/\/www\.trustpilot\.com\/review\/faretransit\.com"/);
 assert.match(html,/TRUST20/);
 assert.match(html,/Mention the code to our team over call\. Subject to offer terms and availability\./);assert.doesNotMatch(html,/No review required/i);
 assert.ok(html.indexOf('TRUST20')<html.indexOf('Prepared by FareTransit LLC'));
 assert.match(ticketText(d),/https:\/\/www\.trustpilot\.com\/review\/faretransit\.com/);
 assert.match(ticketText(d),/TRUST20/);
 assert.match(ticketText(d),/Mention the code to our team over call\. Subject to offer terms and availability\./);assert.doesNotMatch(ticketText(d),/No review required/i);
 const raw=(await generateTicketPdf(d)).toString('latin1');
 assert.match(raw,/https:\/\/www\.trustpilot\.com\/review\/faretransit\.com/);
 assert.match(raw,/\/Subtype\s*\/Link/);
 assert.equal((raw.match(/\/Type\s*\/Page\b/g)||[]).length,1);
});

test('e-ticket open detector is recipient-specific and preserves archived HTML',async()=>{
 const {trackingHtml,trackable,openNotice}=await import('../src/modules/independent-tickets/ticket.activity.mjs');
 const d=normalizeTicket({customer:{email:'sample@example.test'}});
 const html=renderTicket(d);
 assert.match(html,/data-ft-open-notice/);assert.ok(html.includes(openNotice));assert.doesNotMatch(html,/independent-ticket-open\//);
 const a={tracking_token:'00000000-0000-4000-8000-000000000001',payload:{html}};
 const b={...a,tracking_token:'00000000-0000-4000-8000-000000000002'};
 assert.ok(trackable(a));assert.match(trackingHtml(a),/00000000-0000-4000-8000-000000000001\.gif/);
 assert.notEqual(trackingHtml(a),trackingHtml(b));assert.equal(a.payload.html,html);
 assert.equal(trackingHtml({...a,payload:{html:'<html><body>Old archive</body></html>'}}),'<html><body>Old archive</body></html>');
});
test('Resend webhook authenticates raw bytes, rejects replay and supports exact delivery tag',async()=>{
 const {verifyResendEvent}=await import('../src/modules/independent-tickets/ticket.activity.mjs');
 const {createHmac}=await import('node:crypto');
 const key=Buffer.alloc(32,7),secret='whsec_'+key.toString('base64'),stamp='1795680000',id='msg_test';
 const raw=Buffer.from(JSON.stringify({type:'email.opened',created_at:'2026-11-26T08:00:00Z',data:{email_id:'00000000-0000-4000-8000-000000000001',to:['sample@example.test'],tags:{ft_delivery:'00000000-0000-4000-8000-000000000002'}}}));
 const signature=createHmac('sha256',key).update(id+'.'+stamp+'.').update(raw).digest('base64');
 const headers={'svix-id':id,'svix-timestamp':stamp,'svix-signature':'v1,'+signature};
 const event=verifyResendEvent(raw,headers,secret,Number(stamp)*1000);
 assert.equal(event.p_kind,'opened');assert.equal(event.p_event_id,'resend:'+id);assert.equal(event.p_delivery,'00000000-0000-4000-8000-000000000002');
 assert.throws(()=>verifyResendEvent(Buffer.concat([raw,Buffer.from(' ')]),headers,secret,Number(stamp)*1000));
 assert.throws(()=>verifyResendEvent(raw,headers,secret,(Number(stamp)+301)*1000));
});

test('linked booking accepts verified missing PNR and ticket numbers without card authorization',async()=>{
 const {validateLinkedBooking}=await import('../src/modules/independent-tickets/ticket.source-validation.mjs');
 const source=normalizeTicket({customer:{name:'Sample Traveler',email:'sample@example.test'},passengers:[{name:'Sample Traveler'},{name:'Second Traveler'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}]});
 const draft=normalizeTicket({...source,documentType:'ticket',verified:true,references:[{carrier:'UA',pnr:'ABC123'}],passengers:[{name:'Sample Traveler',ticketNumber:'0160000000000'},{name:'Second Traveler',ticketNumber:'0160000000001'}]});
 assert.deepEqual(validateTicket(draft,{sending:true}),[]);
 assert.deepEqual(validateLinkedBooking(source,draft),[]);
 assert.deepEqual(validateLinkedBooking(source,source),[]);
 assert.ok(validateLinkedBooking(null,draft).length);
 assert.ok(validateLinkedBooking(source,{...draft,customer:{...draft.customer,email:'different@example.test'}}).some(e=>e.includes('recipient')));
 assert.ok(validateLinkedBooking(source,{...draft,passengers:[{...draft.passengers[0],name:'Changed'},draft.passengers[1]]}).some(e=>e.includes('Passenger names')));
 assert.ok(validateLinkedBooking(source,{...draft,segments:[{...draft.segments[0],to:'LAX'}]}).some(e=>e.includes('Segment 1')));
 assert.ok(validateLinkedBooking(draft,{...draft,references:[{carrier:'UA',pnr:'XYZ789'}]}).some(e=>e.includes('airline confirmation')));
 assert.ok(validateLinkedBooking(draft,{...draft,passengers:[{...draft.passengers[0],ticketNumber:'0160000000002'},draft.passengers[1]]}).some(e=>e.includes('issued ticket number')));
 assert.deepEqual(validateLinkedBooking(source,{...draft,payment:{show:true,merchants:[{status:'charged'}]}}),[]);
 assert.ok(validateTicket({...draft,references:[]},{sending:true}).some(e=>e.includes('PNR')));
 assert.ok(validateTicket({...draft,passengers:[{name:'Sample Traveler'},draft.passengers[1]]},{sending:true}).some(e=>e.includes('ticket number')));
});

test('linked booking import normalizes explicit overnight clock offsets without guessing dates',async()=>{
 const {mapBooking}=await import('../src/modules/independent-tickets/ticket.model.mjs');
 const {validateLinkedBooking}=await import('../src/modules/independent-tickets/ticket.source-validation.mjs');
 const base={passenger_name:'Sample Traveler',email:'sample@example.test',itinerary_segments:[{journey_direction:'return',carrier_code:'WN',flight_number:'123',origin_airport:'LAS',destination_airport:'HOU',departure_date:'2026-12-21',departure_time:'2040',arrival_date:'2026-12-21',arrival_time:'0135+1'}]};
 const source=mapBooking(base);
 assert.equal(source.segments[0].departureTime,'20:40');
 assert.equal(source.segments[0].arrivalTime,'01:35');
 assert.equal(source.segments[0].arrivalDate,'2026-12-22');
 const draft=normalizeTicket({...source,verified:true});
 assert.deepEqual(validateTicket(draft,{sending:true}),[]);
 assert.deepEqual(validateLinkedBooking(source,draft),[]);
 assert.ok(validateLinkedBooking(source,{...draft,segments:[{...draft.segments[0],arrivalDate:'2026-12-21'}]}).length);
 const withArrival=(arrival_date,arrival_time)=>mapBooking({...base,itinerary_segments:[{...base.itinerary_segments[0],arrival_date,arrival_time}]}).segments[0];
 assert.equal(withArrival('2026-12-22','0135+1').arrivalDate,'2026-12-22');
 assert.equal(withArrival('2026-12-21','0135').arrivalDate,'2026-12-21');
 assert.equal(withArrival('','01:35+1').arrivalDate,'2026-12-22');
 assert.equal(withArrival('','01:35').arrivalDate,'');
 assert.equal(withArrival('2026-12-24','0135+1').arrivalDate,'2026-12-24');
});

test('payment details are optional for linked e-ticket delivery',async()=>{
 const {validateLinkedBooking,validExternalPaymentReference}=await import('../src/modules/independent-tickets/ticket.source-validation.mjs');
 const {prepareCustomerDocument}=await import('../src/modules/independent-tickets/ticket.model.mjs');
 const source=normalizeTicket({customer:{name:'Sample Traveler',email:'sample@example.test'},passengers:[{name:'Sample Traveler'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}]});
 const first={merchant:'Sample airline',amount:'100.00',currency:'USD',status:'charged'};
 const second={merchant:'Sample agency',amount:'25.00',currency:'USD',status:'charged'};
 const withMerchants=merchants=>normalizeTicket({...source,verified:true,payment:{show:true,merchants}});
 const draft=withMerchants([first,second]);
 assert.deepEqual(validateTicket(draft,{sending:true}),[]);
 assert.deepEqual(validateLinkedBooking(source,draft),[]);
 const prepared=prepareCustomerDocument(draft);
 assert.deepEqual(prepared.warnings,[]);
 assert.equal(prepared.document.payment.show,true);
 assert.equal(paymentTotal(prepared.document,'charged'),12500);
 const withReceipt=withMerchants([{...first,externalReference:'RECEIPT-TEST-1',externalVerified:true},second]);
 assert.equal(withReceipt.payment.merchants[0].externalReference,'RECEIPT-TEST-1');
 assert.deepEqual(prepareCustomerDocument(withReceipt).document,prepared.document);
 for(const merchants of [[],[{...first,amount:''}],[first,{...second,merchant:''}],[first,{...second,currency:'EUR'}]]){
   const incomplete=withMerchants(merchants);
   assert.deepEqual(validateTicket(incomplete,{sending:true}),[]);
   assert.deepEqual(validateLinkedBooking(source,incomplete),[]);
   const projected=prepareCustomerDocument(incomplete);
   assert.equal(projected.document.payment.show,false);
   assert.deepEqual(projected.document.payment.merchants,[]);
   assert.ok(projected.warnings.length>0);
 }
 assert.deepEqual(prepareCustomerDocument({...draft,payment:{...draft.payment,show:false}}).warnings,[]);
 assert.equal(validExternalPaymentReference('4111 1111 1111 1111'),false);
 assert.equal(validExternalPaymentReference('RECEIPT-TEST-1'),true);
 assert.ok(validateTicket({...draft,verified:false},{sending:true}).length);
 assert.ok(validateLinkedBooking(source,{...draft,customer:{...draft.customer,email:'other@example.test'}}).length);
 assert.doesNotMatch(renderTicket(prepareCustomerDocument(withReceipt).document),/RECEIPT-TEST-/);
});


test('multi-airline linked booking preserves PNRs and eight passenger ticket numbers by saved flight identity',async()=>{
 const {reservationContext,suggestReservationGroups,validateReservationGroups}=await import('../src/modules/independent-tickets/reservation-groups.mjs');
 const {mapBooking,normalizeTicket,validateTicket}=await import('../src/modules/independent-tickets/ticket.model.mjs');
 const {validateLinkedBooking}=await import('../src/modules/independent-tickets/ticket.source-validation.mjs');
 const {ticketJourneys,reservationPassengerRows}=await import('../src/modules/independent-tickets/ticket.reservation-display.mjs');
 const {renderTicket,ticketText}=await import('../src/modules/independent-tickets/ticket.renderer.mjs');
 const {generateTicketPdf}=await import('../src/modules/independent-tickets/ticket.pdf.mjs');
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const travellers=Array.from({length:4},(_,i)=>({id:id(i+1),first_name:'Example',last_name:'Traveler '+(i+1)}));
 const flights=[
  {id:id(11),leg:'outbound',carrier_code:'AS',flight_number:'123',departure_airport:'JFK',arrival_airport:'SEA',departure_date:'2027-01-01',arrival_date:'2027-01-01',departure_time_str:'09:00',arrival_time_str:'12:00'},
  {id:id(12),leg:'return',carrier_code:'DL',flight_number:'456',departure_airport:'SEA',arrival_airport:'JFK',departure_date:'2027-01-08',arrival_date:'2027-01-08',departure_time_str:'09:00',arrival_time_str:'17:30'}
 ];
 const booking={id:id(20),passenger_name:'Example Traveler 1',email:'example@example.test',travellers,flights,version:1};
 const context=reservationContext(booking),suggestions=suggestReservationGroups(context);
 assert.deepEqual(suggestions.map(g=>g.carrier),['AS','DL']);assert.ok(suggestions.every(g=>!g.pnr&&g.tickets.length===4));
 const complete=suggestions.map((g,i)=>({...g,pnr:i?'DEF456':'ABC123',tickets:g.tickets.map((t,j)=>({...t,ticketNumber:(i?'006':'027')+String(j+1).padStart(10,'0')}))}));
 const groups=validateReservationGroups(complete,context,{issued:true});
 assert.equal(groups.flatMap(g=>g.tickets).length,8);
 assert.throws(()=>validateReservationGroups([{...groups[0],segments:[{id:id(999),source:'flight'}]},groups[1]],context),/current flight/);
 assert.throws(()=>validateReservationGroups([groups[0],{...groups[1],segments:groups[0].segments}],context),/current flight/);
 assert.throws(()=>validateReservationGroups([{...groups[0],tickets:groups[0].tickets.slice(1)},groups[1]],context,{issued:true}),/Every passenger/);
 const source=mapBooking({...booking,reservationGroups:groups});
 const d=normalizeTicket({...source,documentType:'ticket',verified:true});
 assert.equal(d.references.length,2);assert.ok(d.passengers.every(p=>!p.ticketNumber));
 assert.deepEqual(validateTicket(d,{sending:true}),[]);
 assert.deepEqual(validateLinkedBooking(source,d),[]);
 assert.ok(validateLinkedBooking(source,normalizeTicket({...d,reservationGroups:[groups[1],groups[0]]})).length);
 assert.ok(validateLinkedBooking(source,normalizeTicket({...d,reservationGroups:[]})).length);
 const sections=ticketJourneys(d);
 assert.deepEqual(sections.map(s=>[s.direction,s.reservation.carrier,s.reservation.pnr]),[['outbound','AS','ABC123'],['inbound','DL','DEF456']]);
 assert.equal(reservationPassengerRows(d,groups[1])[3].ticketNumber,'0060000000004');
 const html=renderTicket(d),plain=ticketText(d);
 assert.match(html,/Outbound journey/);assert.match(html,/Inbound journey/);
 const out=html.slice(html.indexOf('Outbound journey'),html.indexOf('Inbound journey')),back=html.slice(html.indexOf('Inbound journey'));
 assert.match(out,/ABC123/);assert.match(out,/0270000000004/);assert.doesNotMatch(out,/0060000000004|DEF456/);
 assert.match(back,/DEF456/);assert.match(back,/0060000000004/);assert.doesNotMatch(back,/0270000000004|ABC123/);
 assert.match(plain,/0270000000004/);assert.match(plain,/0060000000004/);
 const pdf=await generateTicketPdf(d,{draft:true});
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.length>1000&&pdf.length<5*1024*1024);
 assert.ok((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length>=2);
});

test('multi-reservation documents reject duplicate or missing stable identities and incomplete ticket sets',async()=>{
 const {normalizeTicket,validateTicket}=await import('../src/modules/independent-tickets/ticket.model.mjs');
 const d=normalizeTicket({customer:{email:'sample@example.test'},passengers:[{name:'Sample Traveler'}],references:[{carrier:'UA',pnr:'ABC123'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}],documentType:'ticket',verified:true,reservationGroups:[{carrier:'UA',pnr:'ABC123',segments:[{id:'',source:'flight'}],tickets:[]}]});
 assert.ok(validateTicket(d,{sending:true}).some(e=>e.includes('saved flight and passenger identities')));
});

test('intentional resend validates explicit request, recipient and current archived facts',async()=>{
 const {normalizeResend,currentArchiveMatches,blockedBookingStatus}=await import('../src/modules/independent-tickets/ticket.resend.mjs');
 const {prepareCustomerDocument}=await import('../src/modules/independent-tickets/ticket.model.mjs');
 const draft=normalizeTicket({customer:{email:'test@example.test',name:'Traveler'},notes:'Original',payment:{show:true,merchants:[{merchant:'Airline',amount:'450.00',status:'charged',externalReference:'receipt-1',externalVerified:true}]}});
 const {document}=prepareCustomerDocument(draft);
 assert.equal(currentArchiveMatches(document,draft),true);
 assert.equal(currentArchiveMatches(document,{...draft,verified:!draft.verified}),true);
 assert.equal(currentArchiveMatches(document,{...draft,notes:'Updated'}),false);
 assert.equal(blockedBookingStatus(' cancelled '),true);
 assert.equal(blockedBookingStatus('TICKETED'),false);
 const req={recipient:' TEST@example.test ',reason:'Passenger requested another copy',requestId:'11111111-1111-4111-8111-111111111111',recipientsVerified:true};
 assert.equal(normalizeResend(req).recipient,'test@example.test');
 assert.throws(()=>normalizeResend({...req,recipientsVerified:false}));
 assert.throws(()=>normalizeResend({...req,requestId:'invalid'}));
 assert.throws(()=>normalizeResend({...req,reason:' '}));
 assert.throws(()=>normalizeResend({...req,recipient:'x@example.test,y@example.test'}));
});

test('linked four-flight round trip accepts unordered source rows but rejects changed or duplicate flights',async()=>{
 const {mapBooking,orderImportedSegments}=await import('../src/modules/independent-tickets/ticket.model.mjs');
 const {validateLinkedBooking}=await import('../src/modules/independent-tickets/ticket.source-validation.mjs');
 const row=(leg,flight,from,to,date,departure,arrival)=>({leg,carrier_code:'B6',flight_number:flight,departure_airport:from,arrival_airport:to,departure_date:date,arrival_date:date,departure_time_str:departure,arrival_time_str:arrival,cabin_class:'Economy'});
 const a=row('outbound','305','EWR','FLL','2027-01-12','07:30','10:42');
 const b=row('outbound','41','FLL','MDE','2027-01-12','12:20','15:55');
 const c=row('return','40','MDE','FLL','2027-02-10','14:25','17:59');
 const d=row('return','706','FLL','EWR','2027-02-10','20:54','23:49');
 const source=mapBooking({passenger_name:'Test Passenger',email:'test@example.test',flights:[a,c,b,d]});
 assert.deepEqual(source.segments.map(x=>x.flight),['305','41','40','706']);
 const draft=normalizeTicket({...source,verified:true});
 assert.deepEqual(validateTicket(draft,{sending:true}),[]);
 const unordered={...source,segments:[source.segments[0],source.segments[2],source.segments[1],source.segments[3]]};
 assert.deepEqual(validateLinkedBooking(unordered,draft),[]);
 assert.deepEqual(validateLinkedBooking({...source,segments:[...source.segments].reverse()},draft),[]);
 for(const key of ['flight','carrier','from','to','departureDate','arrivalDate','departureTime','arrivalTime','direction','cabin']){
  const wrong={...draft,segments:draft.segments.map((seg,i)=>i===1?{...seg,[key]:'WRONG'}:seg)};
  assert.ok(validateLinkedBooking(source,wrong).length,'must reject changed '+key);
 }
 assert.ok(validateLinkedBooking(source,{...draft,segments:[draft.segments[0],draft.segments[0],draft.segments[2],draft.segments[3]]}).length);
 assert.ok(validateLinkedBooking(source,{...draft,segments:draft.segments.slice(1)}).length);
 assert.deepEqual(orderImportedSegments(source.segments).map(x=>x.flight),['305','41','40','706']);
});
test('one-to-one matching retains known optional fields for repeated flight identities',async()=>{
 const {validateLinkedBooking}=await import('../src/modules/independent-tickets/ticket.source-validation.mjs');
 const base=normalizeTicket({customer:{email:'test@example.test'},passengers:[{name:'Test Passenger'}],segments:[{carrier:'B6',flight:'41',from:'FLL',to:'MDE',departureDate:'2027-01-12',departureTime:'12:20',arrivalTime:'15:55'}]});
 const unknown=base.segments[0],known={...unknown,cabin:'Economy'},other={...unknown,cabin:'Business'};
 const source={...base,segments:[unknown,known]};
 assert.deepEqual(validateLinkedBooking(source,{...base,segments:[known,other]}),[]);
 assert.ok(validateLinkedBooking(source,{...base,segments:[other,other]}).length);
});


test('missing legacy ticket numbers return validation errors instead of throwing',()=>{
 const d=normalizeTicket({documentType:'ticket',customer:{email:'sample@example.test'},passengers:[{name:'Sample Traveler',ticketNumber:'0160000000000'}],references:[{carrier:'UA',pnr:'ABC123'}],segments:[{carrier:'UA',flight:'123',from:'EWR',to:'SFO',departureDate:'2027-01-01',arrivalDate:'2027-01-01',departureTime:'10:00',arrivalTime:'13:00'}]});
 delete d.passengers[0].ticketNumber;
 assert.ok(validateTicket(d).some(e=>e.includes('enter the issued 13-digit ticket number')));
 d.passengers[0].ticketNumber=null;
 assert.ok(validateTicket(d).some(e=>e.includes('enter the issued 13-digit ticket number')));
 d.documentType='itinerary';
 assert.ok(!validateTicket(d).some(e=>e.includes('enter the issued 13-digit ticket number')));
});

test('overlong ticket numbers are never truncated into an apparently valid issued number',()=>{
 const raw='0160000000000'+'-'.repeat(40)+'9';
 const d=normalizeTicket({passengers:[{name:'Example',ticketNumber:raw}],documentType:'ticket'});
 assert.equal(d.passengers[0].ticketNumber,raw);
 assert.ok(validateTicket(d).some(e=>e.includes('14 digits')));
 const tooLong=normalizeTicket({passengers:[{name:'Example',ticketNumber:'0160000000000'+'-'.repeat(300)+'9'}],documentType:'ticket'});
 assert.ok(validateTicket(tooLong).some(e=>e.includes('expected exactly 13 digits')));
});
