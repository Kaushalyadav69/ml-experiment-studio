// A small, dependency-free PDF writer for English-language reports.
const ascii = value => String(value ?? '')
  .replace(/\t/g,' ').replace(/\r/g,'')
  .replace(/²/g,'2').replace(/₹/g,'INR ')
  .replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"')
  .replace(/[\u2013\u2014\u2212]/g,'-').replace(/\u2022/g,'*').replace(/\u00b7/g,'-')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e\n]/g,'?');
const escapePdf = text => ascii(text).replace(/([\\()])/g,'\\$1');
function wrap(text, limit) {
  const result = [];
  let line = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (word.length > limit) {
      if (line) { result.push(line); line = ''; }
      result.push(word.slice(0,limit)); word = word.slice(limit);
    }
    if (line && (line + ' ' + word).length > limit) { result.push(line); line = ''; }
    line = line ? line + ' ' + word : word;
  }
  if (line) result.push(line);
  return result;
}
export function createReportPdf(title, markdown, createdAt, analysis = null) {
  const pages = [];
  let ops = [], y = 756;
  const text = (value, x, at, size, bold = false, color = '0.13 0.16 0.27') =>
    'BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + color + ' rg 1 0 0 1 ' + x + ' ' + at + ' Tm (' + escapePdf(value) + ') Tj ET';
  function begin() {
    ops = ['0.33 0.28 0.83 rg 48 793 499 4 re f', text('EXPERIMENT STUDIO',48,808,10,true,'0.33 0.28 0.83')];
    y = 764;
  }
  function finish() {
    ops.push('0.85 0.87 0.93 RG 48 42 m 547 42 l S');
    ops.push(text('Experiment Studio  |  Page ' + (pages.length + 1),48,27,9,false,'0.38 0.42 0.52'));
    pages.push(ops.join('\n'));
  }
  function line(value, size = 11, bold = false, indent = 0) {
    const leading = size + 5;
    const limit = Math.max(24, Math.floor((499-indent) / (size * (bold ? .58 : .53))));
    const parts = wrap(ascii(value),limit);
    if (parts.length <= 5 && y - leading * parts.length < 60) { finish(); begin(); }
    for (const part of parts) {
      if (y - leading < 60) { finish(); begin(); }
      ops.push(text(part,48+indent,y,size,bold)); y -= leading;
    }
  }
  function heading(value) {
    if (y < 115) { finish(); begin(); }
    y -= 9; line(value,14,true); y -= 4;
  }
  function table(headers, rows) {
    const widths = [125,187,187];
    function row(cells, header = false, shaded = false) {
      const wrapped = cells.map((v,i) => wrap(ascii(v),Math.floor((widths[i]-16)/6.2)));
      const height = Math.max(1,...wrapped.map(v => v.length))*14 + 10;
      if (y-height < 60) { finish(); begin(); if (!header) row(headers,true); }
      ops.push((header ? '0.90 0.89 0.99' : shaded ? '0.96 0.96 0.99' : '1 1 1') + ' rg 48 ' + (y-height) + ' 499 ' + height + ' re f');
      let x = 48;
      wrapped.forEach((parts,i) => {
        parts.forEach((part,j) => ops.push(text(part,x+7,y-15-j*14,10,header || i === 0)));
        x += widths[i];
      });
      y -= height;
    }
    if (y < 125) { finish(); begin(); }
    row(headers,true);
    rows.forEach((cells,i) => {
      // Long free-text fields are printed separately to keep table rows on a page.
      if (cells.some(c => ascii(c).length > 420)) {
        line(cells[0],11,true); line('Run A: ' + cells[1]); line('Run B: ' + cells[2]); y -= 4;
      } else row(cells,false,i%2 === 1);
    });
    y -= 8;
  }
  function comparisonLines(metric, profiles) {
    const values = metric.values.slice(0,2);
    if (values.length !== 2 || !values.every(v => typeof v === 'number' && Number.isFinite(v))) return;
    const height = 205;
    if (y-height < 65) { finish(); begin(); }
    const top = y, left = 112, right = 525, bottom = top-151, plotHeight = 112;
    const magnitude = Math.max(...values.map(Math.abs)) || 1;
    const normalized = values.map(v => v/magnitude);
    const low = Math.min(0,...normalized);
    let high = Math.max(0,...normalized);
    if (high === low) high = 1;
    const span = high-low;
    const yAt = v => bottom + (v-low)/span*plotHeight;
    const xs = [left+35,right-35];
    const compact = n => Math.abs(n) >= 100000 || (n !== 0 && Math.abs(n) < 0.001) ? n.toExponential(2) : String(Number(n.toPrecision(6)));
    ops.push('0.96 0.96 0.99 rg 48 ' + (top-height) + ' 499 ' + height + ' re f');
    ops.push(text(metric.key + ' | Recorded values',60,top-18,11,true,'0.33 0.28 0.83'));
    if (profiles.length > 2) ops.push(text('First two runs shown',390,top-18,9,false,'0.38 0.42 0.52'));
    for (let i=0;i<=4;i++) {
      const v = low + span*i/4, yy = yAt(v).toFixed(2);
      ops.push('0.82 0.84 0.91 RG 0.6 w ' + left + ' ' + yy + ' m ' + right + ' ' + yy + ' l S');
      ops.push(text(compact(v*magnitude),60,Number(yy)-3,9));
    }
    ops.push('0.50 0.53 0.64 RG 0.8 w ' + left + ' ' + (bottom+plotHeight) + ' m ' + left + ' ' + bottom + ' l S');
    const ys = normalized.map(yAt);
    ops.push('0.33 0.28 0.83 RG 2.4 w 1 J ' + xs[0] + ' ' + ys[0].toFixed(2) + ' m ' + xs[1] + ' ' + ys[1].toFixed(2) + ' l S 0 J');
    const colors = ['0.33 0.28 0.83','0.02 0.50 0.45'];
    normalized.forEach((v,i) => {
      const x = xs[i], yy = ys[i], r = 3.5, k = 1.93;
      const coords = a => a.map(n => n.toFixed(2)).join(' ');
      ops.push(colors[i] + ' rg ' + coords([x+r,yy]) + ' m ' +
        coords([x+r,yy+k,x+k,yy+r,x,yy+r]) + ' c ' + coords([x-k,yy+r,x-r,yy+k,x-r,yy]) + ' c ' +
        coords([x-r,yy-k,x-k,yy-r,x,yy-r]) + ' c ' + coords([x+k,yy-r,x+r,yy-k,x+r,yy]) + ' c f');
      const value = compact(values[i]), label = profiles[i].label;
      ops.push(text(value,x-value.length*2.5,yy+8,10,true,colors[i]));
      ops.push(text(label,x-label.length*2.4,bottom-16,10,true));
    });
    y = top-height-20;
  }
  function comparisonBars(metric, profiles) {
    const values = metric.values;
    const height = 62 + values.length * 30;
    if (y-height < 65) { finish(); begin(); }
    const top = y, left = 170, right = 520;
    const magnitude = Math.max(...values.map(Math.abs)) || 1;
    const normalized = values.map(v => v/magnitude);
    const low = Math.min(0,...normalized), high = Math.max(0,...normalized);
    const span = high-low || 1;
    const xAt = v => left + (v-low)/span*(right-left);
    const colors = ['0.33 0.28 0.83','0.02 0.50 0.45','0.76 0.32 0.19','0.18 0.42 0.72'];
    ops.push('0.96 0.96 0.99 rg 48 ' + (top-height) + ' 499 ' + height + ' re f');
    ops.push(text(metric.key + ' | Recorded values',60,top-18,11,true,'0.33 0.28 0.83'));
    normalized.forEach((v,i) => {
      const yy = top-43-i*30, zero = xAt(0), end = xAt(v);
      const color = colors[i%colors.length];
      ops.push(text(profiles[i].label,60,yy,10,true));
      ops.push('0.86 0.87 0.93 rg ' + left + ' ' + (yy-2) + ' ' + (right-left) + ' 9 re f');
      ops.push(color + ' rg ' + Math.min(zero,end).toFixed(2) + ' ' + (yy-2) + ' ' + Math.abs(end-zero).toFixed(2) + ' 9 re f');
      ops.push(text(String(values[i]),60,yy-12,9,false,color));
    });
    y = top-height-20;
  }

  begin();
  line(title,19,true);
  if (createdAt) line('Created: ' + String(createdAt).slice(0,10),10);
  y -= 12;
  if (analysis?.version === 1) {
    line('Comparison report | Recorded experiment results',11,true);
    heading('1. Comparison overview');
    line('This report compares the recorded configurations and evaluation metrics. Run labels follow the selection order.');
    analysis.profiles.forEach(p => line(p.label + ' - ' + p.name));
    heading('2. Experiment configuration');
    if (analysis.profiles.length === 2) {
      const [a,b] = analysis.profiles;
      table(['Field',a.label,b.label], [
        ['Experiment',a.name,b.name],['Model',a.model,b.model],['Dataset',a.dataset,b.dataset],
        ['Input features',a.features,b.features],['Evaluation',a.evaluation,b.evaluation],
        ['Parameters',a.parameters,b.parameters]
      ]);
    } else analysis.profiles.forEach(p => {
      line(p.label + ' - ' + p.name,12,true);
      for (const [label,key] of [['Model','model'],['Dataset','dataset'],['Inputs','features'],['Evaluation','evaluation'],['Parameters','parameters']])
        line(label + ': ' + p[key]);
    });
    heading('3. Evaluation metrics');
    if (!analysis.metrics.length) line('No numeric metrics were recorded.');
    const graphCandidates = analysis.metrics.filter(m => m.values.length === analysis.profiles.length && m.values.every(v => typeof v === 'number' && Number.isFinite(v)));
    const graphMetric = graphCandidates.find(m => m.key === 'MAE') || graphCandidates[0];
    if (graphMetric && analysis.profiles.length === 2) comparisonLines(graphMetric,analysis.profiles);
    else if (graphMetric && analysis.profiles.length > 2) comparisonBars(graphMetric,analysis.profiles);
    if (analysis.metrics.length && analysis.profiles.length === 2) {
      table(['Metric','Run A','Run B'], analysis.metrics.map(m => [m.key,...m.values.map(v => v === null ? 'Not recorded' : String(v))]));
    }
    for (const m of analysis.metrics) {
      line(m.key + ' - ' + m.name,12,true);
      line(m.meaning + ' Preferred direction: ' + m.direction + '.');
      if (analysis.profiles.length !== 2) m.values.forEach((v,i) => line(analysis.profiles[i].label + ': ' + (v ?? 'Not recorded')));
      line(m.observation); y -= 5;
    }
    heading('4. Interpretation');
    analysis.observations.forEach(v => { line('- ' + v); y -= 3; });
    heading('5. Recorded notes');
    analysis.profiles.forEach(p => { line(p.label,11,true); line(p.notes); y -= 4; });
    heading('6. Limitations');
    analysis.limitations.forEach(v => { line('- ' + v); y -= 3; });
    heading('7. Recommended next steps');
    analysis.nextSteps.forEach(v => { line('- ' + v); y -= 3; });
  } else for (const raw of String(markdown).split(/\r?\n/)) {
    const heading = raw.match(/^\s*#{1,6}\s+(.+)$/);
    const cleaned = raw.replace(/\*\*([^*]+)\*\*/g,'$1').replace(/`([^`]+)`/g,'$1').trim();
    if (heading) { y -= 8; line(heading[1].replace(/\*\*/g,''),14,true); y -= 3; }
    else if (!cleaned) y -= 5;
    else if (/^\|?[ :|-]+\|?$/.test(cleaned)) continue;
    else if (cleaned.includes('|')) line(cleaned.replace(/^\||\|$/g,'').split('|').map(s => s.trim()).join('  /  '),10);
    else line(cleaned.replace(/^[-*]\s+/,'- '),11,false,/^[-*]\s/.test(cleaned) ? 10 : 0);
  }
  finish();
  const objects = [null, '<< /Type /Catalog /Pages 2 0 R >>', '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
  const kids = [];
  for (const stream of pages) {
    const pageId = objects.length, streamId = pageId + 1;
    kids.push(pageId + ' 0 R');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + streamId + ' 0 R >>');
    objects.push('<< /Length ' + Buffer.byteLength(stream,'ascii') + ' >>\nstream\n' + stream + '\nendstream');
  }
  objects[2] = '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + kids.join(' ') + '] >>';
  let pdf = '%PDF-1.4\n', offsets = [0];
  for (let i=1;i<objects.length;i++) {
    offsets.push(Buffer.byteLength(pdf,'ascii')); pdf += i + ' 0 obj\n' + objects[i] + '\nendobj\n';
  }
  const start = Buffer.byteLength(pdf,'ascii');
  pdf += 'xref\n0 ' + objects.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10,'0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + objects.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
  return Buffer.from(pdf,'ascii');
}
