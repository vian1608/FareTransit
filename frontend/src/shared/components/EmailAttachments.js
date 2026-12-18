import React,{useState} from 'react';

const MAX_FILES=5,MAX_FILE_SIZE=3*1024*1024,MAX_TOTAL=3*1024*1024;
const allowed=/\.(pdf|png|jpe?g|txt|csv)$/i;
const encode=async file=>{
 const buffer=await file.arrayBuffer();
 const bytes=new Uint8Array(buffer);
 let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return {filename:file.name,content:btoa(binary),size:file.size};
};
export default function EmailAttachments({value=[],onChange,disabled=false}){
 const [error,setError]=useState(''),[reading,setReading]=useState(false);
 const add=async files=>{
  if(disabled||reading)return;
  const next=[...value],incoming=Array.from(files||[]);
  if(next.length+incoming.length>MAX_FILES){setError('Select no more than five files.');return;}
  if(incoming.some(f=>!allowed.test(f.name)||f.size<1||f.size>MAX_FILE_SIZE||f.name.length>140)){
   setError('Choose PDF, PNG, JPG, TXT or CSV files, up to 3 MB each.');return;
  }
  if(next.reduce((sum,f)=>sum+f.size,0)+incoming.reduce((sum,f)=>sum+f.size,0)>MAX_TOTAL){
   setError('Attachments must total 3 MB or less.');return;
  }
  if(incoming.some(f=>next.some(x=>x.filename===f.name))){setError('Remove a file before adding another with the same name.');return;}
  setError('');setReading(true);
  try{const encoded=await Promise.all(incoming.map(encode));onChange([...next,...encoded]);}
  catch{setError('Could not read the selected files.');}
  finally{setReading(false);}
 };
 return <div style={{margin:'16px 0'}}>
  <strong>Attachments</strong><p style={{fontSize:12,opacity:.75,margin:'4px 0 8px'}}>Up to 5 files, 3 MB each, 3 MB combined. PDF, JPG, PNG, TXT or CSV.</p>
  <label style={{display:'block',border:'1px dashed #9ca3af',borderRadius:10,padding:16,textAlign:'center',cursor:disabled?'not-allowed':'pointer'}} onDragOver={e=>{if(!disabled&&!reading)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(!disabled&&!reading)add(e.dataTransfer.files);}}>
   {reading?'Reading files…':'Choose files to attach'}
   <input aria-label="Choose email attachments" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.txt,.csv" disabled={disabled||reading} style={{display:'block',margin:'8px auto 0',maxWidth:'100%'}} onChange={e=>{add(e.target.files);e.target.value='';}}/>
  </label>
  {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
  {value.length>0&&<ul style={{paddingLeft:20}}>{value.map((file,i)=><li key={i} style={{margin:'8px 0',overflowWrap:'anywhere'}}>
    {file.filename} ({(file.size/1024).toFixed(0)} KB)
    <button type="button" disabled={disabled||reading} style={{marginLeft:8}} onClick={()=>{onChange(value.filter((_,j)=>j!==i));setError('');}}>Remove</button>
   </li>)}</ul>}
 </div>;
}
