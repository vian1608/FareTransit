import {validRecipient} from './ticket.recipients.mjs';
import {normalizeTicket,prepareCustomerDocument} from './ticket.model.mjs';
import {uuidPattern} from './ticket.activity.mjs';
export function normalizeResend(input){
 const recipient=typeof input?.recipient==='string'?input.recipient.trim().toLowerCase():'';
 const reason=typeof input?.reason==='string'?input.reason.trim():'';
 if(input?.recipientsVerified!==true||!uuidPattern.test(input?.requestId||'')||!validRecipient(recipient)||reason.length<3||reason.length>500||/[\u0000-\u001f\u007f]/.test(reason))throw Error('Verify the recipient, enter a resend reason and provide a valid request ID.');
 return {recipient,reason,requestId:input.requestId};
}
const publicFacts=value=>{const {document}=prepareCustomerDocument(normalizeTicket(value));return JSON.stringify({...document,verified:undefined});};
export function currentArchiveMatches(archive,draft){return Boolean(archive&&draft&&publicFacts(archive)===publicFacts(draft));}
export const blockedBookingStatus=status=>['CANCELLED','CANCELED','REFUNDED','VOID','VOIDED'].includes(String(status||'').trim().toUpperCase());
