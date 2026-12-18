import {createHash} from 'node:crypto';

// Inline, request-scoped attachments are never written to disk or public storage.
// Keep encoded payload below Express's 10 MB request limit.
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 6 * 1024 * 1024;
const types = new Map([
 ['pdf','application/pdf'],['png','image/png'],['jpg','image/jpeg'],['jpeg','image/jpeg'],
 ['txt','text/plain'],['csv','text/csv'],
]);
const safeName = name => typeof name === 'string' && name.length > 0 && name.length <= 140 &&
 !/[\\/\x00-\x1f\x7f]/.test(name) && !name.startsWith('.') && !name.endsWith('.');
const validContents = (ext,buf) => {
 if(ext==='pdf') return buf.subarray(0,5).toString('ascii')==='%PDF-';
 if(ext==='png') return buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(ext==='jpg'||ext==='jpeg') return buf.length>=4 && buf[0]===255 && buf[1]===216 && buf[buf.length-2]===255 && buf[buf.length-1]===217;
 if(ext==='txt'||ext==='csv') return !buf.includes(0) && !/[\uFFFD]/.test(buf.toString('utf8')) &&
 !/[\x01-\x08\x0b\x0c\x0e-\x1f]/.test(buf.toString('utf8'));
 return false;
};
export function normalizeEmailAttachments(value) {
 if(value==null) return {attachments:[],metadata:[],fingerprint:'none'};
 if(!Array.isArray(value)||value.length>MAX_ATTACHMENTS) throw new Error('Attach no more than five files.');
 let total=0;
 const attachments=[],metadata=[],seen=new Set();
 for(const item of value) {
  if(!item||!safeName(item.filename)||typeof item.content!=='string') throw new Error('Invalid attachment name or content.');
  const ext=item.filename.split('.').pop().toLowerCase();
  const type=types.get(ext);
  if(!type || item.content.length>Math.ceil(MAX_ATTACHMENT_BYTES/3)*4+4 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.content)) throw new Error('Unsupported or invalid attachment.');
  const buf=Buffer.from(item.content,'base64');
  if(!buf.length||buf.length>MAX_ATTACHMENT_BYTES||buf.toString('base64')!==item.content||!validContents(ext,buf))throw new Error('Attachment content does not match an allowed file format.');
  total+=buf.length;if(total>MAX_TOTAL_BYTES)throw new Error('Combined attachments exceed 6 MB.');
  const checksum=createHash('sha256').update(buf).digest('hex');
  if(seen.has(checksum))throw new Error('The same file was attached twice.');
  seen.add(checksum);
  attachments.push({filename:item.filename,content:item.content,content_type:type});
  metadata.push({filename:item.filename,size:buf.length,type,sha256:checksum});
 }
 const fingerprint=createHash('sha256').update(JSON.stringify(metadata)).digest('hex');
 return {attachments,metadata,fingerprint};
}
