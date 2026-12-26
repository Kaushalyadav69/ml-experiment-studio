import test from 'node:test';
import assert from 'node:assert/strict';
import { browserRequest } from '../public/local-workspace.js';

test('browser workspace saves and compares two experiments locally', async () => {
  const values = new Map();
  globalThis.localStorage = {getItem:k => values.get(k), setItem:(k,v) => values.set(k,v)};
  globalThis.location = {origin:'https://example.test'};
  const request = (url,method,body) => browserRequest(url,{method,body:JSON.stringify(body)});
  const project = await request('/api/projects','POST',{name:'Marks'});
  const base = {projectId:project.id, model:'Linear Regression', dataset:'Marks', features:['Study hours'], metrics:{mae:5}};
  const a = await request('/api/experiments','POST',{...base,name:'Baseline'});
  const b = await request('/api/experiments','POST',{...base,name:'Attendance',features:['Study hours','Attendance'],metrics:{mae:3}});
  const report = await request('/api/comparisons/document','POST',{ids:[a.id,b.id]});
  assert.deepEqual(report.analysis.metrics[0].values,[5,3]);
  assert.equal((await browserRequest('/api/comparisons')).length,1);
  await request('/api/experiments/' + a.id,'DELETE');
  assert.equal((await browserRequest('/api/experiments')).length,1);
});
