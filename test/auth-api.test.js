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
    const unauth=await call('/'); assert.equal(unauth.status,401);
    assert.match(unauth.headers.get('www-authenticate'),/Basic/);
    const home=await call('/','GET',a); assert.equal(home.status,200);
    assert.match(home.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    const user=await call('/api/users','POST',a,{email:'student@example.test',password:'test-student-password-1234'});
    assert.equal(user.status,201);
    const b=basic('student@example.test','test-student-password-1234');
    const project=await (await call('/api/projects','POST',a,{name:'Private project'})).json();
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

test('clerk authentication serves login page publicly and protects API routes',async()=>{
  const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir=mkdtempSync(path.join(os.tmpdir(),'studio-clerk-'));
  const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:'0',DATA_DIR:dir,
    DATABASE_URL:'',VERCEL:'',NODE_ENV:'test',STUDIO_AUTH_DISABLED:'',STUDIO_ADMIN_EMAIL:'',STUDIO_ADMIN_PASSWORD:'',
    CLERK_PUBLISHABLE_KEY:'pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk',CLERK_SECRET_KEY:'sk_test_dummy_secret_key',
    GEMINI_API_KEY:''},stdio:['ignore','pipe','pipe']});
  try {
    const base=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Startup timeout')),10000);
      child.stdout.on('data',chunk=>{const m=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
        if(m){clearTimeout(timer);resolve(m[0]);}});
      child.on('error',reject); child.on('exit',code=>{clearTimeout(timer);reject(new Error('Exit '+code));});
    });
    const configRes=await fetch(base+'/api/auth/config');
    assert.equal(configRes.status,200);
    const config=await configRes.json();
    assert.equal(config.clerkEnabled,true);
    assert.equal(config.publishableKey,'pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk');

    const loginPage=await fetch(base+'/login');
    assert.equal(loginPage.status,200);
    const html=await loginPage.text();
    assert.match(html,/id="clerk-sign-in"/);
    assert.match(loginPage.headers.get('content-security-policy'),/clerk\.accounts\.dev/);

    const apiUnauth=await fetch(base+'/api/experiments');
    assert.equal(apiUnauth.status,401);
  } finally {
    child.kill(); await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve));
    rmSync(dir,{recursive:true,force:true});
  }
});
