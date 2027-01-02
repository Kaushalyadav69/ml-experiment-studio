import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRepository } from './repository.js';
import { createAuth, hashPassword, makeKey, userId } from './auth.js';
import { generateReport, localSuggestions } from './gemini.js';
import { buildComparisonReport } from './comparison-report.js';
import { createReportPdf } from './report-pdf.js';
import { openapi, docsPage } from './openapi.js';

const root = path.dirname(fileURLToPath(import.meta.url));
if (existsSync(path.join(root,'.env'))) process.loadEnvFile(path.join(root,'.env'));
// Preview deployments must explicitly select an isolated database.
const storageEnv = process.env.VERCEL_ENV === 'preview'
  ? {...process.env,DATABASE_URL:process.env.STUDIO_PREVIEW_DATABASE_URL} : process.env;
const repo = createRepository({env:storageEnv,directory:process.env.DATA_DIR || path.join(root,'data')});
const auth = createAuth(repo);
const fail = (message,status=400) => { throw Object.assign(new Error(message),{status}); };
const now = () => new Date().toISOString();
const staticFiles = {'/':['index.html','text/html'], '/app.js':['app.js','text/javascript'],
  '/style.css':['style.css','text/css'], '/comparison-report.js':['comparison-report.js','text/javascript'],
  '/local-workspace.js':['local-workspace.js','text/javascript'], '/magnet.js':['magnet.js','text/javascript']};

function secure(res) {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('Cache-Control','no-store');
}
function json(res,status,value) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
async function body(req) {
  const limit = 100000;
  if (Number(req.headers['content-length'] || 0) > limit) fail('Request is too large.',413);
  let value;
  if (req.body !== undefined) {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw) > limit) fail('Request is too large.',413);
    try { value = JSON.parse(raw); } catch { fail('Invalid JSON.'); }
  } else {
    const chunks = []; let length = 0;
    for await (const chunk of req) {
      length += Buffer.byteLength(chunk);
      if (length > limit) fail('Request is too large.',413);
      chunks.push(Buffer.from(chunk));
    }
    try { value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { fail('Invalid JSON.'); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Provide a JSON object.');
  return value;
}
async function validate(input,owner) {
  const record = {};
  for (const field of ['name','model','dataset']) {
    if (typeof input[field] !== 'string' || !input[field].trim()) fail(field+' is required.');
    record[field] = input[field].trim().slice(0,200);
  }
  record.notes = String(input.notes || '').slice(0,5000);
  record.projectId = input.projectId || null;
  if (record.projectId && !await repo.get('projects',owner,record.projectId)) fail('Project group not found.');
  record.features = Array.isArray(input.features) ? [...new Set(input.features.filter(f => typeof f === 'string')
    .map(f => f.trim().slice(0,100)).filter(Boolean))].slice(0,30) : [];
  record.evaluation = String(input.evaluation || '').trim().slice(0,200);
  record.parameters = input.parameters && typeof input.parameters === 'object' && !Array.isArray(input.parameters) ? input.parameters : {};
  record.metrics = {};
  if (input.metrics && (typeof input.metrics !== 'object' || Array.isArray(input.metrics))) fail('Metrics must be an object.');
  for (const [key,value] of Object.entries(input.metrics || {})) {
    if (!key.trim() || typeof value !== 'number' || !Number.isFinite(value) || ['__proto__','constructor','prototype'].includes(key))
      fail('Metrics must have a name and a finite numeric value.');
    Object.defineProperty(record.metrics,key.slice(0,80),{value,enumerable:true,configurable:true,writable:true});
  }
  return record;
}
async function requireRecord(type,owner,id) {
  const record = await repo.get(type,owner,id);
  if (!record) fail('Record not found.',404);
  return record;
}
function projectName(run) {
  const text = (run.dataset+' '+run.name).toLowerCase();
  if (/\b(student|exam|study hours)\b/.test(text) && /\b(marks|scores?|prediction)\b/.test(text)) return 'Student Marks Prediction';
  if (/\bspam\b/.test(text)) return 'Email Spam Detection';
  if (/\b(house|houses|home|homes)\b/.test(text) && /\b(price|prices)\b/.test(text)) return 'House Price Prediction';
  return run.dataset.replace(/\s*\(fictional\)\s*$/i,'').trim().slice(0,200) || run.name;
}
function comparisonRecord(runs,ids,analysis,report,kind='comparison',source='recorded-data') {
  return {id:randomUUID(),name:(kind === 'suggestions' ? 'Suggestions · ' : 'Comparison · ')+runs.map(r=>r.name).join(' vs '),
    createdAt:now(),ids,runs,report,analysis,kind,source};
}
function reportText(analysis) {
  return ['Comparison overview',...analysis.profiles.map(p=>p.label+' - '+p.name),
    'Experiment configuration',...analysis.profiles.map(p=>[p.label,'Model: '+p.model,'Dataset: '+p.dataset,
      'Inputs: '+p.features,'Evaluation: '+p.evaluation,'Parameters: '+p.parameters].join('\n')),
    'Evaluation metrics',...analysis.metrics.map(m=>m.name+'\n'+m.meaning+'\n'+m.observation),
    'Interpretation',...analysis.observations,'Limitations',...analysis.limitations,'Next steps',...analysis.nextSteps].join('\n\n');
}
export async function handleRequest(req,res) {
  secure(res);
  const url = new URL(req.url,'http://localhost'), route = url.pathname, method = req.method;
  const requestId = randomUUID(), started = Date.now();
  res.setHeader('X-Request-Id',requestId);
  res.once('finish',()=>{
    if (res.statusCode >= 500) console.error(JSON.stringify({event:'request_failed',requestId,method,
      route:route.startsWith('/api/') ? '/api/'+(route.split('/')[2] || 'unknown').replace(/[^a-z-]/gi,'_').slice(0,40) : '/',
      status:res.statusCode,durationMs:Date.now()-started}));
  });
  try {
    const publicFiles={'/login.js':['login.js','text/javascript'],'/otp-key.js':['otp-key.js','text/javascript'],'/welcome-lamp.js':['welcome-lamp.js','text/javascript'],'/auth.css':['auth.css','text/css'],'/style.css':['style.css','text/css'],'/magnet.js':['magnet.js','text/javascript']};
    if (method==='GET' && publicFiles[route]) {
      const [file,type]=publicFiles[route];
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});
      return res.end(readFileSync(path.join(root,'web',file)));
    }
    if (route==='/' && method==='GET') {
      const visitor=await auth.authenticate(req,{optional:true,browserOnly:true});
      if (!visitor) {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
        return res.end(readFileSync(path.join(root,'web','login.html')));
      }
    }
    if (route==='/api/auth/google' && method==='GET') {
      if (!auth.googleConfigured) {
        res.writeHead(302,{Location:'/?error='+encodeURIComponent('Google sign-in is not configured yet.')});
        return res.end();
      }
      const {url:redirectUrl,cookie}=auth.googleAuthUrl(req);
      res.writeHead(302,{'Set-Cookie':cookie,Location:redirectUrl});
      return res.end();
    }
    if (route==='/api/auth/google/callback' && method==='GET') {
      try {
        const {cookie,clearStateCookie}=await auth.googleCallback(req,url);
        res.writeHead(302,{'Set-Cookie':[cookie,clearStateCookie],Location:'/'});
        return res.end();
      } catch (err) {
        res.writeHead(302,{Location:'/?error='+encodeURIComponent(err.message || 'Google sign-in failed.')});
        return res.end();
      }
    }
    if (route==='/api/session' && method==='POST') {
      res.setHeader('Set-Cookie',await auth.login(req,await body(req)));
      return json(res,200,{authenticated:true});
    }
    if (route==='/api/session/register' && method==='POST') {
      res.setHeader('Set-Cookie',await auth.register(req,await body(req)));
      return json(res,201,{authenticated:true});
    }
    if (route==='/api/session/otp/request' && method==='POST') {
      const otp = await auth.requestOtp(req, await body(req));
      res.setHeader('Set-Cookie', otp.cookie);
      return json(res, 200, { ok: true, delivery: otp.delivery, maskedEmail: otp.maskedEmail, ...(otp.previewCode ? { previewCode: otp.previewCode } : {}) });
    }
    if (route==='/api/session/otp/verify' && method==='POST') {
      const verified = await auth.verifyOtp(req, await body(req));
      if (!verified.ok) {
        res.setHeader('Set-Cookie', verified.cookie);
        return json(res, 401, { ok: false, error: 'Wrong verification code.', attemptsLeft: verified.attemptsLeft });
      }
      res.setHeader('Set-Cookie', verified.cookies);
      return json(res, 200, { ok: true, purpose: verified.purpose, email: verified.email });
    }
    if (route==='/api/session/reset-password' && method==='POST') {
      const resetRes = await auth.resetPasswordWithOtp(req, await body(req));
      res.setHeader('Set-Cookie', resetRes.cookies);
      return json(res, 200, { authenticated: true });
    }
    const principal = await auth.authenticate(req), owner = principal.id;
    if (route==='/api/session/logout' && method==='POST') {
      res.setHeader('Set-Cookie',auth.logout(req));
      return json(res,200,{authenticated:false});
    }
    const scope = ['GET','HEAD'].includes(method) || route === '/api/local/pdf' ? 'read' :
      route === '/api/local/document' ? 'ai' : 'write';
    await auth.authorize(principal,scope);
    if (method === 'POST' && (/^\/api\/experiments\/[^/]+\/document$/.test(route) ||
      route === '/api/comparisons/suggestions')) await auth.authorize(principal,'ai');
    if (route.startsWith('/api/keys') || route === '/api/users') {
      if (principal.method === 'key') fail('Use a workspace login for key and user management.',403);
    }
    if (method === 'GET' && staticFiles[route]) {
      const [file,type] = staticFiles[route];
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});
      return res.end(readFileSync(path.join(root,'web',file)));
    }
    if (route === '/api/openapi.json' && method === 'GET') return json(res,200,openapi);
    if (route === '/api/docs' && method === 'GET') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); return res.end(docsPage());
    }
    if (['/api/status','/api/health'].includes(route) && method === 'GET') {
      const health = await repo.health();
      return json(res,200,{geminiConfigured:Boolean(process.env.GEMINI_API_KEY),storageConfigured:true,
        database:health.mode,databaseConnected:health.connected,
        user: principal.email ? { email: principal.email, name: principal.name || '', role: principal.role } : null});
    }
    if (route === '/api/users' && method === 'POST') {
      if (principal.role !== 'admin') fail('Administrator access required.',403);
      const input = await body(req), email = String(input.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || email === auth.email)
        fail('Provide a valid, unused email address.');
      if (typeof input.password !== 'string' || input.password.length < 10 || input.password.length > 256)
        fail('Password must contain 10 to 256 characters.');
      const user = {id:userId(email),email,passwordHash:await hashPassword(input.password),role:'user'};
      await repo.identity('addUser',user); return json(res,201,{id:user.id,email,role:user.role});
    }
    if (route === '/api/keys' && method === 'GET') return json(res,200,await repo.identity('keys',{owner}));
    if (route === '/api/keys' && method === 'POST') {
      const input = await body(req), label = String(input.label || '').trim().slice(0,100);
      const scopes = Array.isArray(input.scopes) ? [...new Set(input.scopes)] : ['read'];
      if (!label || !scopes.length || scopes.some(s=>!['read','write','ai'].includes(s))) fail('Provide a label and valid scopes.');
      const {key,record} = makeKey(owner,label,scopes);
      await repo.identity('addKey',record);
      return json(res,201,{id:record.id,label,scopes,key,warning:'Copy this key now. It is shown only once.'});
    }
    const keyMatch = route.match(/^\/api\/keys\/([^/]+)$/);
    if (keyMatch && method === 'DELETE') {
      if (!await repo.identity('revoke',{owner,id:keyMatch[1]})) fail('Key not found.',404);
      return json(res,200,{revoked:true});
    }
    if (route === '/api/local/pdf' && method === 'POST') {
      const input = await body(req);
      return await sendPdf(res,String(input.name || 'Report').slice(0,300),String(input.report || '').slice(0,50000),input.createdAt,input.analysis);
    }
    if (route === '/api/local/document' && method === 'POST') {
      const result = await generateReport(await body(req));
      return result.error ? json(res,result.status,{error:result.error}) : json(res,200,result);
    }
    if (route === '/api/projects/organize-unassigned' && method === 'POST') {
      const projects = await repo.list('projects',owner), runs = await repo.list('experiments',owner);
      let moved=0,created=0;
      for (const run of runs) {
        if (projects.some(p=>p.id===run.projectId)) continue;
        const name=projectName(run);
        let project=projects.find(p=>p.name.toLowerCase()===name.toLowerCase());
        if (!project) {
          project=await repo.put('projects',owner,{id:randomUUID(),name,description:'Experiments grouped by prediction topic.',createdAt:now()});
          projects.push(project); created++;
        }
        await repo.put('experiments',owner,{...run,projectId:project.id},run.version); moved++;
      }
      return json(res,200,{moved,created});
    }
    if (route === '/api/projects' && method === 'GET') return json(res,200,await repo.list('projects',owner));
    if (route === '/api/projects' && method === 'POST') {
      const input=await body(req);
      if (typeof input.name !== 'string' || !input.name.trim()) fail('Project name is required.');
      return json(res,201,await repo.put('projects',owner,{id:randomUUID(),name:input.name.trim().slice(0,200),
        description:String(input.description || '').slice(0,1000),createdAt:now()}));
    }
    const projectMatch=route.match(/^\/api\/projects\/([^/]+)$/);
    if (projectMatch) {
      const item=await requireRecord('projects',owner,projectMatch[1]);
      if (method === 'GET') return json(res,200,item);
      if (method === 'PUT') {
        const input=await body(req);
        if (!input.version) fail('A version is required. Reload before editing.',428);
        if (typeof input.name !== 'string' || !input.name.trim()) fail('Project name is required.');
        return json(res,200,await repo.put('projects',owner,{...item,name:input.name.trim().slice(0,200),
          description:String(input.description || '').slice(0,1000)},input.version));
      }
      if (method === 'DELETE') return json(res,200,{deleted:await repo.remove('projects',owner,item.id)});
    }
    if (route === '/api/experiments' && method === 'GET') {
      let records=await repo.list('experiments',owner);
      for (const field of ['projectId','model']) if (url.searchParams.has(field))
        records=records.filter(r=>r[field]===url.searchParams.get(field));
      if (url.searchParams.has('q')) {
        const q=url.searchParams.get('q').toLowerCase();
        records=records.filter(r=>[r.name,r.model,r.dataset].some(v=>v.toLowerCase().includes(q)));
      }
      return json(res,200,records);
    }
    if (route === '/api/experiments' && method === 'POST') {
      const record=await validate(await body(req),owner);
      return json(res,201,await repo.put('experiments',owner,{...record,id:randomUUID(),createdAt:now(),report:''}));
    }
    const exp=route.match(/^\/api\/experiments\/([^/]+)(\/document|\/pdf)?$/);
    if (exp) {
      const item=await requireRecord('experiments',owner,exp[1]);
      if (exp[2] === '/pdf' && method === 'GET') {
        if (!item.report) fail('Report not found.',404);
        return await sendPdf(res,item.name,item.report,item.createdAt);
      }
      if (exp[2] === '/document' && method === 'POST') {
        const result=await generateReport(item);
        if (result.error) return json(res,result.status,{error:result.error});
        return json(res,200,await repo.put('experiments',owner,{...item,report:result.report},item.version));
      }
      if (!exp[2] && method === 'GET') return json(res,200,item);
      if (!exp[2] && method === 'PUT') {
        const input=await body(req);
        if (!input.version) fail('A version is required. Reload before editing.',428);
        const updated=await validate(input,owner);
        const unchanged=Object.keys(updated).every(k=>JSON.stringify(item[k])===JSON.stringify(updated[k]));
        return json(res,200,await repo.put('experiments',owner,{...item,...updated,report:unchanged ? item.report : ''},input.version));
      }
      if (!exp[2] && method === 'DELETE') return json(res,200,{deleted:await repo.remove('experiments',owner,item.id)});
    }
    if (route === '/api/comparisons' && method === 'GET') return json(res,200,await repo.list('comparisons',owner));
    if (['/api/comparisons/document','/api/comparisons/suggestions'].includes(route) && method === 'POST') {
      const input=await body(req), ids=input.ids;
      if (!Array.isArray(ids) || ids.length<2 || ids.length>10 || new Set(ids).size!==ids.length)
        fail('Select 2 to 10 different runs.');
      const records=await Promise.all(ids.map(id=>repo.get('experiments',owner,id)));
      if (records.some(r=>!r)) fail('A selected run was not found.',404);
      const runs=records.map(({name,model,dataset,parameters,metrics,notes,features,evaluation})=>
        ({name,model,dataset,parameters,metrics,notes,features:features || [],evaluation:evaluation || ''}));
      const analysis=buildComparisonReport(runs);
      let result=comparisonRecord(runs,ids,analysis,reportText(analysis));
      if (route.endsWith('/suggestions')) {
        const generated=await generateReport({runs},'suggestions');
        if (generated.error && !generated.temporary) return json(res,generated.status,{error:generated.error});
        result=comparisonRecord(runs,ids,undefined,generated.report || localSuggestions(runs),'suggestions',generated.error?'local':'gemini');
      }
      return json(res,201,await repo.put('comparisons',owner,result));
    }
    const cmp=route.match(/^\/api\/comparisons\/([^/]+)(\/pdf)?$/);
    if (cmp) {
      const item=await requireRecord('comparisons',owner,cmp[1]);
      if (cmp[2] && method === 'GET') return await sendPdf(res,item.name,item.report,item.createdAt,item.analysis);
      if (!cmp[2] && method === 'GET') return json(res,200,item);
      if (!cmp[2] && method === 'DELETE') return json(res,200,{deleted:await repo.remove('comparisons',owner,item.id)});
    }
    return json(res,404,{error:'Route not found.'});
  } catch (error) {
    return json(res,error.status || 400,{error:error.message || 'Request failed.'});
  }
}
async function sendPdf(res,name,report,createdAt,analysis) {
  let pdf;
  try {
    const unicode=await import('./unicode-pdf.js');
    pdf=unicode.needsUnicode([name,report,analysis]) ?
      await unicode.createUnicodePdf(name,report,createdAt,analysis) : createReportPdf(name,report,createdAt,analysis);
  } catch { fail('Invalid report data.'); }
  res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="experiment-report.pdf"','Content-Length':pdf.length});
  res.end(pdf);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server=http.createServer(handleRequest), port=Number(process.env.PORT || 3000);
  server.listen(port,'127.0.0.1',()=>console.log('Experiment Studio running at http://127.0.0.1:'+server.address().port));
}
