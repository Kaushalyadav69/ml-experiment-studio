import { buildComparisonReport } from './comparison-report.js';

const key = 'experiment-studio-workspace-v1';
const read = () => JSON.parse(localStorage.getItem(key) || '{"projects":[],"experiments":[],"comparisons":[]}');
const write = state => localStorage.setItem(key, JSON.stringify(state));
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const snapshot = ({name,model,dataset,parameters,metrics,notes,features,evaluation}) =>
  ({name,model,dataset,parameters,metrics,notes,features:features || [],evaluation:evaluation || ''});

export async function browserRequest(url, options = {}, remoteRequest) {
  const path = new URL(url, location.origin).pathname;
  const method = options.method || 'GET';
  const input = options.body ? JSON.parse(options.body) : {};
  const state = read();
  if (path === '/api/projects' && method === 'GET') return state.projects;
  if (path === '/api/experiments' && method === 'GET') return state.experiments;
  if (path === '/api/comparisons' && method === 'GET') return state.comparisons;
  if (path === '/api/projects' && method === 'POST') {
    if (!input.name?.trim()) throw new Error('Project name is required.');
    const project = {id:id(), name:input.name.trim().slice(0,200), description:String(input.description || '').slice(0,1000), createdAt:now()};
    state.projects.unshift(project); write(state); return project;
  }
  const project = path.match(/^\/api\/projects\/([^/]+)$/);
  if (project && method === 'PUT') {
    const item = state.projects.find(p => p.id === project[1]);
    if (!item || !input.name?.trim()) throw new Error('Project and name are required.');
    Object.assign(item, {name:input.name.trim().slice(0,200), description:String(input.description || '').slice(0,1000)});
    write(state); return item;
  }
  if (path === '/api/projects/organize-unassigned' && method === 'POST') {
    let moved = 0, created = 0;
    for (const run of state.experiments) {
      if (state.projects.some(p => p.id === run.projectId)) continue;
      const name = run.dataset.replace(/\s*\(fictional\)\s*$/i,'').trim() || run.name;
      let group = state.projects.find(p => p.name.toLowerCase() === name.toLowerCase());
      if (!group) { group = {id:id(), name, description:'', createdAt:now()}; state.projects.push(group); created++; }
      run.projectId = group.id; moved++;
    }
    write(state); return {moved, created};
  }
  if (path === '/api/experiments' && method === 'POST') {
    const fields = validate(input, state);
    const run = {...fields, id:id(), createdAt:now(), report:''};
    state.experiments.unshift(run); write(state); return run;
  }
  const runRoute = path.match(/^\/api\/experiments\/([^/]+)(\/document)?$/);
  if (runRoute) {
    const index = state.experiments.findIndex(r => r.id === runRoute[1]);
    if (index < 0) throw new Error('Experiment not found.');
    const run = state.experiments[index];
    if (runRoute[2] && method === 'POST') {
      const result = await remoteRequest('/api/local/document', {method:'POST', body:JSON.stringify(run)});
      run.report = result.report; write(state); return run;
    }
    if (!runRoute[2] && method === 'GET') return run;
    if (!runRoute[2] && method === 'PUT') {
      const fields = validate(input,state);
      const changed = Object.keys(fields).some(k => JSON.stringify(fields[k]) !== JSON.stringify(run[k]));
      Object.assign(run,fields); if (changed) run.report = '';
      write(state); return run;
    }
    if (!runRoute[2] && method === 'DELETE') {
      state.experiments.splice(index,1); write(state); return {deleted:true};
    }
  }
  if (path === '/api/comparisons/document' && method === 'POST') {
    if (!Array.isArray(input.ids) || input.ids.length < 2 || input.ids.length > 10 || new Set(input.ids).size !== input.ids.length)
      throw new Error('Select 2 to 10 different runs.');
    const runs = input.ids.map(runId => state.experiments.find(r => r.id === runId));
    if (runs.some(r => !r)) throw new Error('A selected run was not found.');
    const data = runs.map(snapshot), analysis = buildComparisonReport(data);
    const report = analysis.observations.join('\n\n');
    const comparison = {id:id(), name:'Comparison · ' + runs.map(r => r.name).join(' vs '), createdAt:now(),
      ids:input.ids, runs:data, report, analysis, kind:'comparison', source:'recorded-data'};
    state.comparisons.unshift(comparison); write(state); return comparison;
  }
  throw new Error('This operation is unavailable in the browser-local workspace.');
}

function validate(input, state) {
  const result = {};
  for (const field of ['name','model','dataset']) {
    if (typeof input[field] !== 'string' || !input[field].trim()) throw new Error(field + ' is required.');
    result[field] = input[field].trim().slice(0,200);
  }
  result.notes = String(input.notes || '').slice(0,5000);
  result.projectId = input.projectId || null;
  if (result.projectId && !state.projects.some(p => p.id === result.projectId)) throw new Error('Project group not found.');
  result.features = Array.isArray(input.features) ? [...new Set(input.features.filter(f => typeof f === 'string').map(f => f.trim().slice(0,100)).filter(Boolean))].slice(0,30) : [];
  result.evaluation = String(input.evaluation || '').trim().slice(0,200);
  result.parameters = input.parameters && typeof input.parameters === 'object' && !Array.isArray(input.parameters) ? input.parameters : {};
  result.metrics = {};
  for (const [name,value] of Object.entries(input.metrics || {})) {
    if (!name.trim() || typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Metrics must have a name and a finite numeric value.');
    result.metrics[name.slice(0,80)] = value;
  }
  return result;
}
