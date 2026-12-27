import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReportPdf } from '../report-pdf.js';
import { buildComparisonReport } from '../comparison-report.js';

test('PDF export produces a multi-page report', () => {
  const pdf = createReportPdf('Student marks comparison', '# Results\nMAE was 3 marks.\n' + 'Example result.\n'.repeat(120), '2026-12-26');
  assert.equal(pdf.subarray(0,8).toString(), '%PDF-1.4');
  assert.match(pdf.toString(), /\/Type \/Pages \/Count [2-9]/);
  assert.match(pdf.toString(), /%%EOF/);
});

test('comparison explains inputs, metrics and evaluation limitations', () => {
  const a = {name:'A',model:'Linear Regression',dataset:'Marks',features:['Study hours'],evaluation:'Test split 20%',metrics:{MAE:5},parameters:{}};
  const b = {...a,name:'B',features:['Study hours','Attendance'],metrics:{mae:3}};
  const report = buildComparisonReport([a,b]);
  assert.equal(report.comparable,true);
  assert.equal(report.metrics[0].direction,'lower');
  assert.deepEqual(report.metrics[0].values,[5,3]);
  assert.match(report.metrics[0].observation,/Run B/);
  assert.match(report.observations.join(' '),/Attendance/);
  assert.match(report.observations.join(' '),/same named model/);
  const uncertain = buildComparisonReport([a,{...b,dataset:'Other marks',evaluation:''}]);
  assert.equal(uncertain.comparable,false);
  assert.match(uncertain.metrics[0].observation,/cannot be established/);
  const pdf = createReportPdf('Comparison','',null,report).toString();
  assert.match(pdf,/Experiment configuration/);
  assert.match(pdf,/Evaluation metrics/);
  assert.match(pdf,/Attendance/);
  assert.match(pdf,/MAE \| Recorded values/);
});

test('metric graphs handle negative, zero and missing values', () => {
  const base = {model:'Linear Regression',dataset:'Marks',features:[],metrics:{r2:-0.5}};
  const analysis = buildComparisonReport([
    {...base,name:'A'}, {...base,name:'B',metrics:{r2:0}}, {...base,name:'C',metrics:{}}
  ]);
  const pdf = createReportPdf('Comparison','',null,analysis).toString();
  assert.doesNotMatch(pdf,/\| Recorded values/);
  assert.match(pdf,/Not recorded/);
  assert.doesNotMatch(pdf,/NaN|Infinity/);
  const complete = buildComparisonReport([{...base,name:'A'}, {...base,name:'B',metrics:{r2:0}}, {...base,name:'C',metrics:{r2:0.4}}]);
  const chart = createReportPdf('Comparison','',null,complete).toString();
  assert.match(chart,/R2 \| Recorded values/);
  assert.doesNotMatch(chart,/NaN|Infinity/);
});

test('comparison PDF uses one horizontal graph for the selected metric', () => {
  const base = {model:'Linear Regression',dataset:'Marks',features:[]};
  const analysis = buildComparisonReport([
    {...base,name:'A',metrics:{mae:5,r2:0.7,accuracy:0.8}},
    {...base,name:'B',metrics:{mae:3,r2:0.9}}
  ]);
  const pdf = createReportPdf('Comparison','',null,analysis).toString();
  assert.equal((pdf.match(/\| Recorded values/g) || []).length,1);
  assert.match(pdf,/MAE \| Recorded values/);
  assert.doesNotMatch(pdf,/Relative profile/);
});

test('experiment lifecycle and documentation configuration', async () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir = mkdtempSync(path.join(os.tmpdir(), 'experiment-studio-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root, env: { ...process.env, PORT:'0', DATA_DIR:dir, GEMINI_API_KEY:'', STUDIO_AUTH_DISABLED:'1', DATABASE_URL:'', VERCEL:'', NODE_ENV:'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    const base = await new Promise((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => reject(new Error('Server startup timed out')), 10000);
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(timeout); resolve(match[0]); }
      });
      child.on('error', reject);
      child.on('exit', code => { clearTimeout(timeout); reject(new Error('Server exited: ' + code)); });
    });
    const call = (route, method = 'GET', data) => fetch(base + route, {
      method, headers: { 'Content-Type':'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    assert.equal((await call('/')).status, 200);
    assert.deepEqual(await (await call('/api/experiments')).json(), []);
    assert.equal((await call('/api/experiments','POST',{})).status, 400);
    assert.deepEqual(await (await call('/api/comparisons')).json(), []);
    assert.deepEqual(await (await call('/api/projects')).json(), []);
    assert.equal((await call('/api/projects','POST',{name:''})).status, 400);
    const project = await (await call('/api/projects','POST',{name:'Student marks',description:'Predict marks'})).json();
    assert.equal((await call('/api/projects/' + project.id,'PUT',{name:'Student marks project',version:project.version})).status, 200);
    assert.equal((await call('/api/comparisons/document','POST',{ids:[]})).status, 400);
    const input = { name:'Baseline', model:'Forest', dataset:'Houses', parameters:{trees:100}, metrics:{r2:0.89}, projectId:project.id, features:['Size','Location'], evaluation:'Test split 20%' };
    const created = await call('/api/experiments','POST',input);
    assert.equal(created.status, 201);
    const record = await created.json();
    assert.equal(record.projectId, project.id);
    assert.deepEqual(record.features, ['Size','Location']);
    assert.equal(record.evaluation, 'Test split 20%');
    const route = '/api/experiments/' + record.id;
    assert.equal((await (await call(route)).json()).name, 'Baseline');
    assert.equal((await call(route,'PUT',{...input, name:'Tuned'})).status, 428);
    assert.equal((await call(route,'PUT',{...input, name:'Tuned',version:record.version})).status, 200);
    assert.equal((await call(route,'PUT',{...input, name:'Stale',version:record.version})).status, 409);
    assert.equal((await call(route + '/document','POST')).status, 503);
    const second = await (await call('/api/experiments','POST',{...input,name:'Second'})).json();
    const comparisonResponse = await call('/api/comparisons/document','POST',{ids:[record.id,second.id]});
    assert.equal(comparisonResponse.status, 201);
    const comparison = await comparisonResponse.json();
    assert.equal(comparison.kind,'comparison');
    assert.equal(comparison.analysis.profiles.length,2);
    const pdfResponse = await call('/api/comparisons/' + comparison.id + '/pdf');
    assert.equal(pdfResponse.status,200);
    assert.equal(pdfResponse.headers.get('content-type'),'application/pdf');
    assert.equal(Buffer.from(await pdfResponse.arrayBuffer()).subarray(0,8).toString(),'%PDF-1.4');
    assert.equal((await call('/api/comparisons/suggestions','POST',{ids:[record.id,second.id]})).status, 503);
    assert.equal((await call('/api/experiments/' + record.id + '/pdf')).status, 404);
    assert.equal((await call(route,'DELETE')).status, 200);
    assert.equal((await call(route)).status, 404);
    const sample = await (await call('/api/experiments','POST',{...input,name:'Student Marks Prediction',dataset:'Study Hours and Marks',projectId:null})).json();
    const organized = await (await call('/api/projects/organize-unassigned','POST')).json();
    assert.ok(organized.moved >= 1);
    const grouped = await (await call('/api/experiments/' + sample.id)).json();
    assert.ok(grouped.projectId);
    assert.deepEqual(grouped.metrics, sample.metrics);
    assert.deepEqual(await (await call('/api/projects/organize-unassigned','POST')).json(), {moved:0,created:0});
  } finally {
    child.kill();
    await new Promise(resolve => child.exitCode !== null ? resolve() : child.once('exit', resolve));
    rmSync(dir, { recursive:true, force:true });
  }
});
