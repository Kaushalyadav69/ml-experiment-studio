import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnicodePdf,needsUnicode} from '../unicode-pdf.js';
import {buildComparisonReport} from '../comparison-report.js';
test('multilingual PDFs embed fonts and render comparison reports',async()=>{
  assert.equal(needsUnicode(['English report']),false);
  assert.equal(needsUnicode(['छात्र के अंक']),true);
  const base={model:'Linear Regression',dataset:'छात्र अंक',features:['Study hours'],evaluation:'Test split'};
  const analysis=buildComparisonReport([{...base,name:'पहला',metrics:{MAE:5}},{...base,name:'दूसरा',metrics:{MAE:3}}]);
  const pdf=await createUnicodePdf('छात्र रिपोर्ट','',null,analysis);
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert.match(pdf.toString('latin1'),/\/FontFile/);
  assert.ok(pdf.length>2000);
});
