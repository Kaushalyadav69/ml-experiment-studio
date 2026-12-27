import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('workspace authentication, ownership, API scopes, revocation and CSRF',async()=>{
  const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir=mkdtempSync(path.join(os.tmpdir(),'studio-auth-'));
  const admin='admin@example.test', password='test-admin-password-1234';
  const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:'0',DATA_DIR:dir,
    DATABASE_URL:'',VERCEL:'',NODE_ENV:'test',STUDIO_AUTH_DISABLED:'',STUDIO_ADMIN_EMAIL:admin,
    STUDIO_ADMIN_PASSWORD:password,GEMINI_API_KEY:''},stdio:['ignore','pipe','pipe']});
  try {
    const base=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Startup timeout')),10000);
      child.stdout.on('data',chunk=>{const m=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
        if(m){clearTimeout(timer);resolve(m[0]);}});
      child.on('error',reject); child.on('exit',code=>{clearTimeout(timer);reject(new Error('Exit '+code));});
    });
    const basic=(email,pass)=>'Basic '+Buffer.from(email+':'+pass).toString('base64');
    const call=(route,method='GET',authorization='',data,headers={})=>fetch(base+route,{method,
      headers:{authorization,'content-type':'application/json',...headers},body:data===undefined?undefined:JSON.stringify(data)});
    const a=basic(admin,password);
    const unauth=await call('/'); assert.equal(unauth.status,200);
    assert.match(await unauth.text(),/Sign in/);
    assert.equal((await call('/api/session','POST','',{email:admin,password:'wrong'})).status,401);
    assert.equal((await call('/api/session','POST','',{email:admin,password},{origin:'https://other.example'})).status,403);
    const login=await call('/api/session','POST','',{email:admin,password});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    assert.match(login.headers.get('set-cookie'),/HttpOnly/);
    assert.match(login.headers.get('set-cookie'),/SameSite=Strict/);
    const sessionCall=(route,method='GET',data,origin)=>fetch(base+route,{method,headers:{cookie,
      'content-type':'application/json',...(origin?{origin}:{})},body:data===undefined?undefined:JSON.stringify(data)});
    const home=await sessionCall('/'); assert.equal(home.status,200);
    assert.match(await home.text(),/Workspace navigation/);
    assert.equal((await sessionCall('/api/projects','POST',{name:'Blocked'},'https://other.example')).status,403);
    const logout=await sessionCall('/api/session/logout','POST');
    assert.equal(logout.status,200); assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
    const tooShort=await call('/api/session/register','POST','',{email:'short@example.test',password:'123456789'});
    assert.equal(tooShort.status,400);
    const registration=await call('/api/session/register','POST','',{email:'new@example.test',password:'1234567890'});
    assert.equal(registration.status,201);
    assert.equal((await call('/api/session','POST','',{email:'new@example.test',password:'1234567890'})).status,200);
    const newCookie=registration.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(base+'/api/projects',{headers:{cookie:newCookie}})).status,200);
    assert.equal((await call('/api/session/register','POST','',{email:admin,password})).status,409);
    assert.equal((await call('/api/session/register','POST','',{email:'new@example.test',password})).status,409);
    assert.equal((await call('/api/session/register','POST','',{email:'other@example.test',password},{origin:'https://other.example'})).status,403);
    assert.match(home.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    const user=await call('/api/users','POST',a,{email:'student@example.test',password:'test-student-password-1234'});
    assert.equal(user.status,201);
    const b=basic('student@example.test','test-student-password-1234');
    const project=await (await call('/api/projects','POST',a,{name:'Private project'})).json();
    assert.equal((await fetch(base+'/api/projects/'+project.id,{headers:{cookie:newCookie}})).status,404);
    assert.equal((await call('/api/projects/'+project.id,'GET',b)).status,404);
    assert.equal((await call('/api/projects','GET',b)).status,200);
    assert.equal((await call('/api/projects','POST',b,{name:'Bad'},{origin:'https://other.example'})).status,403);
    assert.equal((await call('/api/users','POST',b,{email:'x@example.test',password})).status,403);
    const issued=await (await call('/api/keys','POST',a,{label:'Reader',scopes:['read']})).json();
    const bearer='Bearer '+issued.key;
    assert.equal((await call('/api/projects','GET',bearer)).status,200);
    assert.equal((await call('/api/projects','POST',bearer,{name:'Denied'})).status,403);
    assert.equal((await call('/api/keys','GET',bearer)).status,403);
    assert.equal((await call('/api/keys/'+issued.id,'DELETE',a)).status,200);
    assert.equal((await call('/api/projects','GET',bearer)).status,401);
    const spec=await (await call('/api/openapi.json','GET',a)).json();
    assert.equal(spec.openapi,'3.1.0'); assert.ok(spec.paths['/api/experiments/{id}']);
    assert.equal((await call('/api/health','GET',a)).status,200);
  } finally {
    child.kill(); await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve));
    rmSync(dir,{recursive:true,force:true});
  }
});

test('google oauth login redirects to Google when configured',async()=>{
  const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir=mkdtempSync(path.join(os.tmpdir(),'studio-google-'));
  const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:'0',DATA_DIR:dir,
    DATABASE_URL:'',VERCEL:'',NODE_ENV:'test',STUDIO_AUTH_DISABLED:'',STUDIO_ADMIN_EMAIL:'',STUDIO_ADMIN_PASSWORD:'',
    GOOGLE_CLIENT_ID:'test-google-client-id.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'test-google-secret',
    GEMINI_API_KEY:''},stdio:['ignore','pipe','pipe']});
  try {
    const base=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Startup timeout')),10000);
      child.stdout.on('data',chunk=>{const m=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
        if(m){clearTimeout(timer);resolve(m[0]);}});
      child.on('error',reject); child.on('exit',code=>{clearTimeout(timer);reject(new Error('Exit '+code));});
    });
    const loginPage=await fetch(base+'/');
    assert.equal(loginPage.status,200);
    assert.match(await loginPage.text(),/Continue with Google/);

    const start=await fetch(base+'/api/auth/google',{redirect:'manual'});
    assert.equal(start.status,302);
    const location=start.headers.get('location') || '';
    assert.match(location,/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    assert.match(location,/client_id=test-google-client-id/);
    assert.match(start.headers.get('set-cookie') || '',/studio_oauth_state=/);
  } finally {
    child.kill(); await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve));
    rmSync(dir,{recursive:true,force:true});
  }
});
