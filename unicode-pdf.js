import PDFDocument from 'pdfkit';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const fonts={
  latin:require.resolve('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf'),
  devanagari:require.resolve('@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf')
};
export const needsUnicode = text => /[^\x00-\x7f\u2018-\u201f\u2013\u2014\u2022\u00b7\u20b9\u00b2]/u.test(JSON.stringify(text));
function script(c,previous) {
  const n=c.codePointAt(0);
  if (n>=0x900 && n<=0x97f) return 'devanagari';
  if ((n>=0x400 && n<=0x52f) || (n>=0x370 && n<=0x3ff) || (n>=0x100 && n<=0x24f)) return 'latin';
  if (n>=0x300 && n<=0x36f) return previous;
  return n<128 ? 'latin' : previous;
}
export function createUnicodePdf(title,markdown,createdAt,analysis) {
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:48,font:null,info:{Title:title}});
    const chunks=[]; doc.on('data',c=>chunks.push(c)); doc.on('end',()=>resolve(Buffer.concat(chunks))); doc.on('error',reject);
    for (const [name,file] of Object.entries(fonts)) doc.registerFont(name,file);
    function text(value,size=10,color='#17213b') {
      const groups=[]; let previous='latin';
      for (const c of String(value ?? '').replace(/\r/g,'')) {
        const name=script(c,previous); previous=name;
        if (groups.at(-1)?.name===name) groups.at(-1).value+=c; else groups.push({name,value:c});
      }
      if (!groups.length) return;
      groups.forEach((g,i)=>doc.font(g.name).fontSize(size).fillColor(color)
        .text(g.value,{continued:i<groups.length-1,lineGap:3}));
    }
    function heading(s) { doc.moveDown(0.7); text(s,14,'#5045c5'); doc.moveDown(0.3); }
    text(title,20,'#252660');
    if (createdAt) text(String(createdAt).slice(0,30),9,'#56627a');
    if (analysis?.version===1 && Array.isArray(analysis.profiles) && Array.isArray(analysis.metrics)) {
      heading('Experiment configuration');
      for (const p of analysis.profiles) {
        text(p.label+' · '+p.name,12,'#252660');
        for (const k of ['model','dataset','features','evaluation','parameters','notes']) text(k+': '+p[k]);
        doc.moveDown(0.5);
      }
      heading('Evaluation metrics');
      const metric=analysis.metrics.find(m=>m.key==='MAE' && m.values.every(Number.isFinite)) ||
        analysis.metrics.find(m=>m.values.every(Number.isFinite));
      if (metric && analysis.profiles.length===2 && metric.values.length===2) {
        if (doc.y>570) doc.addPage();
        const top=doc.y+10, bottom=top+110, xs=[170,410], vals=metric.values;
        const low=Math.min(0,...vals), high=Math.max(0,...vals), span=high-low || 1;
        const ys=vals.map(v=>bottom-(v-low)/span*100);
        doc.strokeColor('#d8ddea').lineWidth(0.6);
        for(let i=0;i<=4;i++) doc.moveTo(80,top+i*27.5).lineTo(510,top+i*27.5).stroke();
        doc.strokeColor('#5045c5').lineWidth(2).moveTo(xs[0],ys[0]).lineTo(xs[1],ys[1]).stroke();
        vals.forEach((v,i)=>doc.fillColor(i?'#078075':'#5045c5').circle(xs[i],ys[i],4).fill()
          .font('latin').fontSize(9).text(analysis.profiles[i].label+' · '+v,xs[i]-45,ys[i]+6,{width:100,align:'center',lineBreak:false}));
        doc.x=48; doc.y=bottom+22;
      } else if (metric && metric.values.length===analysis.profiles.length && metric.values.length>2 && metric.values.length<=10) {
        if (doc.y+metric.values.length*24+35>780) doc.addPage();
        const top=doc.y+10, low=Math.min(0,...metric.values), high=Math.max(0,...metric.values), span=high-low || 1;
        const x=v=>160+(v-low)/span*340;
        metric.values.forEach((v,i)=>{
          const y=top+i*24;
          doc.font('latin').fontSize(9).fillColor('#252660').text(analysis.profiles[i].label,48,y,{lineBreak:false});
          doc.fillColor('#e1e5ef').rect(160,y,340,8).fill();
          doc.fillColor('#5045c5').rect(Math.min(x(0),x(v)),y,Math.abs(x(v)-x(0)),8).fill();
        });
        doc.x=48; doc.y=top+metric.values.length*24+12;
      }
      for(const m of analysis.metrics) {
        text(m.key+' · '+m.name,12,'#252660'); text(m.meaning);
        m.values.forEach((v,i)=>text(analysis.profiles[i].label+': '+(v ?? 'Not recorded')));
        text(m.observation); doc.moveDown(0.4);
      }
      for(const [title,items] of [['Interpretation',analysis.observations],['Limitations',analysis.limitations],['Next steps',analysis.nextSteps]]) {
        heading(title); for(const item of items || []) text('• '+item);
      }
    } else {
      for(const raw of String(markdown || '').split(/\r?\n/)) {
        const h=raw.match(/^\s*#{1,6}\s+(.+)/);
        if(h) heading(h[1].replace(/\*\*/g,'')); else if(raw.trim()) text(raw.replace(/\*\*/g,'').replace(/\x60/g,''));
        else doc.moveDown(0.3);
      }
    }
    doc.end();
  });
}
