import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {acceptance,agreementVersion as version,policy} from '../src/modules/backoffice/change-policy.mjs';
import {conditions,buildPaymentAgreement,declarations,evidence,reviewDigest,paymentStatus,changeConditionSections,money} from '../src/modules/backoffice/change-authorization.mjs';
import {activity,sections,evidencePDF} from '../src/modules/backoffice/change-record.mjs';
import {resendBody} from '../src/modules/emails/change-resend.mjs';
import {renderChangeProposal,renderChangeProposalText} from '../src/modules/emails/flight-change-proposal.mjs';
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const request=(cents=[12345,0,0,0])=>{
 const total=cents.reduce((a,b)=>a+b);
 const q={code:'DEMO',passengers:[{name:'Sample Traveler'}],terms:'Specific fare terms',changes:[],original:['Original flight'],revised:['Proposed flight'],total,cents,method:total?'link':'waiver',checkout:total?'https://collectcheckout.com/r/sample':null,termsVersion:version};
 q.policyText=conditions(q);q.paymentAgreement=buildPaymentAgreement(q);
 return {id:'sample',recipient:'test@example.invalid',state:'pending',expires_at:'2099-01-01',quote:q,events:[]};
};
const approve=q=>({action:'approve',accepted:true,signature:'Sample Traveler',version,ack:declarations(q),reviewAck:q.paymentAgreement.reviewConfirmations,reviewDigest:reviewDigest(q)});
const url='https://www.faretransit.com/change-review.html#example';
test('fare only and fare plus penalty hide absent service fees and preserve exact total',()=>{
 for(const cents of [[12345,0,0,0],[12000,345,0,0]]){
  const r=request(cents),{html,text}=resendBody(r,url);
  assert.match(html,/USD\s123\.45/);
  assert.doesNotMatch(html,/FareTransit service fee<\/td>/);
  assert.doesNotMatch(text,/FareTransit service fee · USD/);
  assert.equal(evidence(r,approve(r.quote)).amountCents,12345);
 }
 assert.match(resendBody(request([12000,245,100,0]),url).html,/FareTransit service fee<\/td>/);
});
test('waiver is never payment authority',()=>{
 const r=request([0,0,0,0]);
 assert.doesNotMatch(declarations(r.quote).join(' '),/authorize FareTransit LLC to charge/);
 assert.equal(paymentStatus(r),'No balance');
 assert.doesNotMatch(resendBody(r,url).html,/Pay and authorize|Your payment will be collected/);
});
test('changed quote, itinerary or terms cannot use previous acceptance',()=>{
 const r=request(),body=approve(r.quote);
 for(const change of [{total:20000},{revised:['different']},{policyText:['different']},{termsVersion:'old'}]){
  assert.throws(()=>evidence({...r,quote:{...r.quote,...change}},body));
 }
 assert.throws(()=>evidence(r,{...body,accepted:false}));
});
test('payment, remittance, failed reissue, completed ticket, cancellation and disputes remain separate',()=>{
 const r=request();
 r.consent=evidence(r,approve(r.quote));r.state='approved';
 assert.throws(()=>activity(r,'remittance','SUP-1'));
 r.state='paid';r.settlement={cents:12345,reference:'TXN-1',source:'Staff',at:'2026-12-24'};
 const rows=['remittance','reissue_failed'].map(k=>activity(r,k,'SUP-1'));
 assert.equal(paymentStatus(r),'Payment Successful');
 assert.match(JSON.stringify(sections(r,rows)),/No confirmed reissue/);
 r.reissue={reference:'TICKET-1',pnr:'DEMO',at:'2026-12-24'};r.state='recorded';
 const before=JSON.stringify(r);
 for(const kind of ['cancellation','dispute','unauthorized','communication'])rows.push(activity(r,kind,'CASE-1'));
 assert.equal(JSON.stringify(r),before);
 assert.throws(()=>activity(r,'reissue_failed','ERR-1'));
 assert.throws(()=>activity(r,'communication','CVV 123'));
 const pdf=sections(r,rows).flatMap(b=>b.lines).join('\n');
 for(const word of ['Airline remittance','TICKET-1','TXN-1','Cancellation requested','Payment disputed','Unauthorized payment reported',r.consent.statements[0]])assert.ok(pdf.includes(word),word);
 assert.doesNotMatch(pdf,/collectcheckout/);
});
test('public policy, email, CRM, page and PDF use matching version and archived records retain prior wording',()=>{
 assert.equal(read('../src/modules/backoffice/change-policy.mjs'),read('../../frontend/src/shared/change-policy.mjs'));
 for(const name of ['RefundPolicyPage','TermsAndConditionsPage'])assert.match(read('../../frontend/src/shared/pages/'+name+'.js'),/policy.map/);
 const r=request(),mail=resendBody(r,url);
 r.consent=evidence(r,approve(r.quote));
 const pdf=sections(r).flatMap(b=>b.lines).join('\n');
 for(const [,v] of policy)for(const output of [mail.text,pdf,r.consent.conditions.join(' ')])assert.ok(output.includes(v));
 assert.ok(mail.html.includes(version));
 assert.match(read('../../frontend/public/change-review.html'),/Authorize Flight Change/);
 assert.match(read('../../frontend/src/features/admin/components/FlightChanges.js'),/r.consent.conditions/);
 r.state='approved';r.consent.conditions=['Frozen older conditions'];
 assert.match(resendBody(r,null).html,/Frozen older conditions/);
 assert.match(JSON.stringify(sections(r)),/Frozen older conditions/);
});

const ordered=(text,...parts)=>{
 let cursor=-1;
 for(const part of parts){const next=text.indexOf(part,cursor+1);assert.ok(next>cursor,'Missing or out of order: '+part);cursor=next;}
};
const visible=html=>html.replace(/<[^>]+>/g,'').replaceAll('&amp;','&');
const example=()=>{
 const r=request([157378,0,0,0]);
 Object.assign(r.quote,{summary:['Please review your flights.','Review before departure.','FareTransit'],methodLabel:'Payment link',merchant:'FareTransit LLC',note:'Check passports and baggage.'});
 r.quote.paymentAgreement=buildPaymentAgreement(r.quote);return r;
};
test('preview, initial and resent HTML/text put authorization directly after the total with one disclosure',()=>{
 const r=example(),q=r.quote,before=JSON.stringify(q),digest=reviewDigest(q);
 const {html,text}=resendBody(r,url),preview=renderChangeProposal({...q,previewOnly:true},null,null);
 const sent=renderChangeProposal(q,null,url),plain=renderChangeProposalText(q,url);
 for(const output of [visible(preview),visible(sent),visible(html),text,plain,renderChangeProposalText({...q,previewOnly:true},null)]){
  const disclosure=policy[1][1],total=money(q.total);
  ordered(output,'Original itinerary','Proposed itinerary','FLIGHT CHANGE PAYMENT SUMMARY','Total payable',total,'Complete your payment authorization','Pay and authorize '+total,disclosure,'Change and cancellation terms',policy[0][1],'Important travel information',q.note,'Customer Support');
  assert.equal(output.split(disclosure).length-1,1);
  assert.match(output,/Total payable\s*(?:·\s*)?USD\s1,573\.78\s*Complete your payment authorization/);
  for(const [,wording] of policy)assert.equal(output.split(wording).length-1,1);
 }
 for(const output of [sent,html,text,plain]){assert.equal(output.split(url).length-1,1);assert.ok(!output.includes(q.checkout));}
 assert.ok(!preview.includes(url));assert.match(preview,/aria-disabled="true"/);
 assert.equal(JSON.stringify(q),before);assert.equal(reviewDigest(q),digest);
});
test('saved, waiver, contact-only and read-only variants preserve ordering and do not introduce a payment link',()=>{
 const r=example(),q=r.quote;
 const saved={...q,method:'saved',methodLabel:'Card on file',checkout:null,holder:'Sample Traveler',card:'Visa ending 1234'};
 const html=renderChangeProposal(saved,null,url),text=renderChangeProposalText(saved,url);
 for(const out of [visible(html),text])ordered(out,'Total payable','Payment method & authorization','Visa ending 1234','Authorize payment of '+money(q.total),policy[1][1]);
 const contact={...q,method:'contact',methodLabel:'Contact FareTransit',checkout:null};
 for(const out of [visible(renderChangeProposal(contact,null,null)),renderChangeProposalText(contact,null)]){
  ordered(out,'Total payable','Payment authorization','Contact FareTransit for a secure payment option',policy[1][1]);assert.ok(!out.includes(url));
 }
 const copy=resendBody({...r,state:'approved',quote:saved},null);
 for(const out of [copy.html,copy.text]){assert.doesNotMatch(out,/change-review|Visa ending|collectcheckout/);assert.ok(out.includes(policy[1][1]));}
 const waiver=request([0,0,0,0]);const free=resendBody(waiver,url);
 for(const out of [visible(free.html),free.text]){ordered(out,'Total payable','Confirm your itinerary','Review & Authorize Changes','Change and cancellation terms');assert.doesNotMatch(out,/Pay and authorize|Your payment will be collected/);}
});
test('evidence PDF section order preserves the frozen consent and excludes actionable links',()=>{
 const r=example(),q=r.quote;
 r.consent=evidence(r,approve(q));r.state='approved';
 const before=JSON.stringify(r),blocks=sections(r),headings=blocks.map(v=>v.heading);
 assert.deepEqual(headings.slice(2,9),['Original itinerary','Proposed itinerary','Flight change payment summary','Payment authorization / customer decision','Important payment & refund disclosure','Change and cancellation terms · Accepted terms','Important travel information']);
 assert.equal(blocks[4].lines.at(-1),'Total payable (original quote) · '+money(q.total));
 assert.equal(blocks[5].lines.includes('Authorized · '+money(q.total)),true);
 assert.deepEqual([...blocks[6].lines,...blocks[7].lines.slice(1)].sort(),r.consent.conditions.slice().sort());
 assert.equal(JSON.stringify(r),before);assert.doesNotMatch(JSON.stringify(blocks),/collectcheckout|change-review.html/);
});

// Exercise the actual secure-page script without a live booking or payment gateway.
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.text='';}
 set textContent(v){this.text=String(v??'');this.children=[];}
 get textContent(){return this.text+this.children.map(c=>typeof c==='string'?c:c.textContent).join(' ');}
 append(...children){this.children.push(...children);}
 replaceChildren(){this.children=[];this.text='';}
 focus(){this.focused=true;}
 setAttribute(k,v){this[k]=v;}
 find(tag){return [this,...this.children.flatMap(c=>typeof c==='string'?[]:c.find(tag))].filter(el=>el.tag===tag);}
 checkValidity(){return this.find('input').every(c=>!c.required||(c.type==='checkbox'?c.checked:!!c.value));}
}
test('secure review and printable authorization maintain the redesigned order; only signed consent releases checkout',async()=>{
 const r=example(),q=r.quote,details=new Element('div'),msg=new Element('p'),requests=[];let savedConsent;
 const email=resendBody(r,url);assert.ok(email.text.includes(q.paymentAgreement.declarations[0]));assert.ok(!email.html.includes(q.checkout));
 assert.ok(email.html.includes('Non-refundable payment &amp; transaction dispute terms'));
 const view={...q,passengers:q.passengers.map(p=>p.name),reference:r.id,available:true,version,until:r.expires_at,conditions:conditions(q),conditionSections:changeConditionSections(conditions(q)),statements:declarations(q),reviewDigest:reviewDigest(q),checkout:undefined};
 const script=read('../../frontend/public/change-review.html').match(/<script>([\s\S]*?)<\/script>/)[1];
 await vm.runInNewContext(script,{location:{hash:'#'+'a'.repeat(64),pathname:'/change-review.html'},history:{replaceState(){}},document:{getElementById:id=>id==='details'?details:msg,createElement:tag=>new Element(tag)},fetch:async(_url,{body})=>{
  const request=JSON.parse(body);requests.push(request);
  if(request.action==='view')return {json:async()=>({success:true,data:view})};
  assert.equal(request.action,'approve');assert.equal(request.signature,'Sample Traveler');assert.equal(request.accepted,true);assert.equal(request.reviewDigest,view.reviewDigest);assert.deepEqual(request.ack,view.statements);assert.deepEqual(request.reviewAck,q.paymentAgreement.reviewConfirmations);savedConsent=evidence(r,request);assert.deepEqual(savedConsent.conditions,q.policyText);assert.deepEqual(savedConsent.paymentAgreement,q.paymentAgreement);
  return {json:async()=>({success:true,data:{reference:'technical-uuid',at:'2026-12-24T12:00:00Z',checkout:q.checkout}})};
 }});
 const total=money(q.total).replace(/\s/g,' ');
 ordered(details.textContent,'Booking reference','Original itinerary','Proposed itinerary',"What's changed?",'Passenger details','Flight change payment summary','TOTAL PAYABLE',total,'Important payment & refund disclosure',policy[1][1],'Change and cancellation terms','Important travel information','Confirm your flight change','Authorize Flight Change');
 assert.ok(!details.find('a').some(a=>a.href===q.checkout));assert.equal(requests.length,1);
 const f=details.find('form')[0];f.onsubmit({preventDefault(){}});assert.equal(requests.length,1);
 const inputs=f.find('input');assert.equal(inputs.filter(i=>i.type==='checkbox').length,view.statements.length+3);
 for(const input of inputs)if(input.type==='checkbox')input.checked=true;else input.value='Sample Traveler';
 inputs[0].checked=false;f.onsubmit({preventDefault(){}});assert.equal(requests.length,1);
 inputs[0].checked=true;f.onsubmit({preventDefault(){}});await new Promise(setImmediate);
 assert.equal(requests.length,2);assert.equal(details.find('a').filter(a=>a.href===q.checkout).length,1);
 ordered(details.textContent,'TOTAL PAYABLE (ORIGINAL QUOTE)','Important payment & refund disclosure','Change and cancellation terms','Important travel information','Authorization recorded','Continue to secure payment · '+total);
 assert.equal(details.textContent.split(policy[1][1]).length-1,1);assert.equal(details.find('form').length,0);assert.doesNotMatch(details.textContent,/technical-uuid/);
 // The same consent returned by the actual server validator is consumed by the real PDF renderer.
 const pdf=await evidencePDF({...r,state:'approved',consent:savedConsent},[{kind:'sent',reference:'SIMULATED-MAIL-ID',created_at:'2026-12-24T12:00:00Z',actor:'QA'}]);
 const extracted=execFileSync('pdftotext',['-layout','-','-'],{input:pdf}).toString();
 const normalized=extracted.split(/\r?\n/).filter(line=>!(/FLIGHT CHANGE AUTHORIZATION EVIDENCE|FareTransit\s+Booking reference|FareTransit(?: LLC)? \/ Confidential authorization evidence|Customer payment authorization & consent\s+\/\s+Continued|^\s*\+1 \(800\) 952-3332/.test(line))).join(' ').replace(/\s+/g,' ');
 for(const clause of [...savedConsent.statements,...savedConsent.conditions].flatMap(v=>v.split('\n\n'))){
  // Renderer uses an uppercase section heading and original clause body for this special policy.
  const wording=clause.replace(/^Non-refundable payment & transaction dispute terms — /,'').replace(/\s+/g,' ');
  assert.ok(normalized.includes(wording),wording);
 }
 assert.match(extracted,/AMOUNT AUTHORIZED: USD\s+1,573\.78/);
 assert.match(extracted,/Payment pending — authorization only/);
 assert.match(extracted,/No confirmed reissue recorded/);
 assert.doesNotMatch(extracted,/Payment Successful|collectcheckout/);
});

test('v4 approval cannot accept old, changed or incomplete browser acknowledgements',()=>{
 const r=example(),q=r.quote,body=approve(q);
 for(const patch of [{reviewAck:[]},{reviewAck:q.paymentAgreement.reviewConfirmations.slice(1)},{version:'FT-change-2026-12-v3'},{reviewDigest:'a'.repeat(64)},{ack:body.ack.slice(1)}])assert.throws(()=>evidence(r,{...body,...patch}));
 for(const patch of [{paymentAgreement:{...q.paymentAgreement,amountCents:1}},{paymentAgreement:{...q.paymentAgreement,merchant:{legalName:'Different merchant'}}},{paymentAgreement:{...q.paymentAgreement,travelInformation:['Different terms']}},{mailJourneys:[{group:'Outbound',current:[],proposed:[]}] }])assert.throws(()=>evidence({...r,quote:{...q,...patch}},body));
 assert.throws(()=>activity({...r,state:'approved',consent:evidence(r,body)},'airline_submitted','AIRLINE-QA'));
 const paid={...r,state:'paid',consent:evidence(r,body),settlement:{cents:q.total,reference:'SIMULATED-TXN'}};
 assert.equal(activity(paid,'airline_submitted','AIRLINE-QA').kind,'airline_submitted');
});
