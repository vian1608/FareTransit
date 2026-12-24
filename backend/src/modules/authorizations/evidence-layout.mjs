import fonts from './evidence-fonts.generated.mjs';
import PDFDocument from 'pdfkit';

// Shared FareTransit authorization evidence document frame and layout engine.
// Booking evidence retains its existing Letter geometry; flight-change evidence uses A4.
export function createEvidenceLayout({ref,title='PASSENGER AUTHORIZATION EVIDENCE',size='LETTER',supportFooter=false}){
  const doc = new PDFDocument({size,margin:0,bufferPages:true,autoFirstPage:false});
  const chunks = [];
  const output = new Promise((resolve,reject)=>{
    doc.on('data', chunk=>chunks.push(chunk));
    doc.on('error',reject);
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
  });
  doc.registerFont('body',fonts[0]);
  doc.registerFont('bold',fonts[1]);
  const navy='#163352', wine='#881438', ink='#203247', muted='#42566b';
  const width=size==='A4'?595.28:612, height=size==='A4'?841.89:792;
  const body=width-64, bottom=height-50;
  let y, section, table;
  function font(size,bold) { return doc.font(bold?'bold':'body').fontSize(size); }
  function draw(value,x,top,size=9,bold=false,color=ink) {
    font(size,bold).fillColor(color).text(String(value),x,top,{lineBreak:false});
  }
  function lines(value,width,size,bold=false) {
    const face=font(size,bold), parts=[];
    for (let rest of String(value).split(/\r?\n/)) {
      while (face.widthOfString(rest)>width) {
        const chars=Array.from(rest);
        let lo=1, hi=chars.length;
        while (hi-lo>1) {
          const mid=(lo+hi)>>1;
          if (face.widthOfString(chars.slice(0,mid).join(''))<=width) lo=mid;
          else hi=mid;
        }
        const space=chars.lastIndexOf(' ',lo);
        const cut=space>0?space:lo;
        parts.push(chars.slice(0,cut).join(''));
        rest=chars.slice(cut+(space>0?1:0)).join('');
      }
      parts.push(rest);
    }
    return parts;
  }
  function page() {
    doc.addPage();
    doc.rect(0,0,width,56).fill(navy);
    doc.rect(0,56,width,3).fill('#c69b52');
    draw('FareTransit',32,14,18,true,'white');
    draw(title,265,13,10,true,'white');
    draw(lines('Booking reference   '+ref,width-265-20,9)[0],265,30,9,false,'white');
    y=70;
  }
  function band(name) {
    doc.rect(32,y,body,18).fill('#edf2f7');
    doc.rect(32,y,3,18).fill(wine);
    draw(name,41,y+3,9,true,supportFooter?wine:navy);
    y+=22;
  }
  function heading(name,needed=32) {
    table=false;
    if (y+needed+28>bottom) page();
    else y+=6;
    section=name;
    band(name);
  }
  function room(height) {
    if (y+height<=bottom) return;
    page();
    if (section) band(section+'   /   Continued');
    if (table) columns();
  }
  function paragraph(value,size=9,bold=false,color=ink) {
    for (const line of lines(value,body-12,size,bold)) {
      room(size+4);
      draw(line,38,y,size,bold,color);
      y+=size+3;
    }
    y+=3;
  }
  function pair(label,value) {
    const parts=lines(value ?? 'Not recorded',body-134,9);
    const keys=lines(label,116,8.5,true);
    for(let i=0;i<Math.max(parts.length,keys.length);i++){
      room(14);
      if(keys[i])draw(keys[i],38,y,8.5,true,muted);
      if(parts[i])draw(parts[i],160,y);
      y+=14;
    }
  }
  function columns() {
    draw('Merchant',38,y,9,true,navy);
    draw('Amount',width-177,y,9,true,navy);
    draw('Currency',width-97,y,9,true,navy);
    y+=16;
  }
  function row(name,amount,unit,strong=false) {
    const parts=lines(name,322,9,strong);
    const amountWidth=font(9,strong).widthOfString(amount);
    if (amountWidth>130 || font(9,strong).widthOfString(unit)>64) throw Error('EVIDENCE_COLUMN_OVERFLOW');
    room(Math.min(parts.length*13+6,620));
    parts.forEach((line,i)=>{
      room(19);
      if (strong) doc.rect(32,y,body,17).fill('#edf2f7');
      draw(line,38,y+2,9,strong);
      if (!i) {
        draw(amount,width-136-amountWidth,y+2,9,strong);
        draw(unit,width-97,y+2,9,strong);
      }
      y+=13;
    });
    y+=5;
  }
  function card(items, accent=false) {
    const entries=items.filter(item=>item.text).flatMap(item=>{
      const size=item.size||9, bold=!!item.bold;
      return lines(item.text,body-24,size,bold).map(text=>({text,size,bold,color:item.color||ink}));
    });
    if (!entries.length) return;
    const total=entries.reduce((n,item)=>n+item.size+4,0)+12;
    if (total>bottom-100) {
      for(const item of items) if(item.text) paragraph(item.text,item.size||9,item.bold,item.color);
      return;
    }
    room(total+4);
    doc.roundedRect(32,y,body,total,5).fillAndStroke('#f8fafc','#dbe3eb');
    if(accent)doc.rect(32,y+5,3,total-10).fill(wine);
    let top=y+6;
    for(const item of entries){
      draw(item.text,44,top,item.size,item.bold,item.color);
      top+=item.size+4;
    }
    y+=total+4;
  }
  function finish(){
  const count=doc.bufferedPageRange().count;
  for(let i=0;i<count;i++) {
    doc.switchToPage(i);
    doc.rect(32,height-40,body,1).fill('#c5d2dd');
    draw(lines((supportFooter?'FareTransit LLC':'FareTransit')+'   /   Confidential authorization evidence   ·   '+ref,width-160,8)[0],32,height-31,8,false,muted);
    if(supportFooter)draw('+1 (800) 952-3332   ·   support@faretransit.com   ·   www.faretransit.com',32,height-19,7,false,muted);
    draw('Page '+(i+1)+' of '+count,width-113,height-31,8,true,navy);
  }
  doc.end();
  return output;
  }
  return {page,heading,room,paragraph,pair,card,row,columns,lines,finish,navy,wine,ink,muted,enableTable:value=>{table=value;}};
}
