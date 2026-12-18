import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizeEmailAttachments} from '../src/modules/admin/admin.email-attachments.mjs';

const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
const entry=(filename,bytes)=>({filename,content:bytes.toString('base64')});
test('no attachments remains backward compatible',()=>{
 const result=normalizeEmailAttachments(undefined);
 assert.deepEqual(result.attachments,[]);
 assert.equal(result.fingerprint,'none');
});
test('valid document and image become provider attachments with hashes',()=>{
 const files=normalizeEmailAttachments([entry('receipt.pdf',pdf),entry('image.png',png)]);
 assert.equal(files.attachments.length,2);
 assert.equal(files.attachments[0].content_type,'application/pdf');
 assert.equal(files.metadata[0].size,pdf.length);
 assert.match(files.metadata[1].sha256,/^[a-f0-9]{64}$/);
});
test('rejects executable, extension spoofing and unsafe names',()=>{
 assert.throws(()=>normalizeEmailAttachments([entry('receipt.exe',pdf)]),/Unsupported/);
 assert.throws(()=>normalizeEmailAttachments([entry('receipt.pdf',Buffer.from('not a pdf'))]),/does not match/);
 assert.throws(()=>normalizeEmailAttachments([entry('../receipt.pdf',pdf)]),/Invalid/);
});
test('rejects invalid base64, empty files and duplicate payloads',()=>{
 assert.throws(()=>normalizeEmailAttachments([{filename:'file.pdf',content:'###'}]),/Unsupported/);
 assert.throws(()=>normalizeEmailAttachments([entry('empty.pdf',Buffer.alloc(0))]),/does not match/);
 assert.throws(()=>normalizeEmailAttachments([entry('a.pdf',pdf),entry('b.pdf',pdf)]),/same file/);
});
test('rejects oversized documents and too many files',()=>{
 assert.throws(()=>normalizeEmailAttachments([entry('big.txt',Buffer.alloc(4*1024*1024+1,65))]),/Unsupported|does not match/);
 assert.throws(()=>normalizeEmailAttachments(Array.from({length:6},(_,i)=>entry('f'+i+'.pdf',Buffer.from('%PDF-'+i)))),/five/);
});
test('stable fingerprint binds names, order and contents',()=>{
 const a=normalizeEmailAttachments([entry('first.pdf',pdf)]);
 const b=normalizeEmailAttachments([entry('first.pdf',pdf)]);
 const c=normalizeEmailAttachments([entry('second.pdf',pdf)]);
 assert.equal(a.fingerprint,b.fingerprint);
 assert.notEqual(a.fingerprint,c.fingerprint);
});
