import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
export const digest = value => createHash('sha256').update(value).digest('hex');
export const userId = email => 'user_' + digest(email.trim().toLowerCase());
const equal = (a,b) => timingSafeEqual(Buffer.from(digest(a),'hex'),Buffer.from(digest(b),'hex'));
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password,salt,64)).toString('hex');
}
async function verifyPassword(password, hash) {
  const [salt,expected] = String(hash || '').split(':');
  if (!salt || !expected) return false;
  return equal((await derive(password,salt,64)).toString('hex'),expected);
}
export function makeKey(owner,label,scopes) {
  const key = 'es_' + randomBytes(32).toString('base64url');
  return {key,record:{id:randomUUID(),owner,label,scopes,keyHash:digest(key)}};
}
const denied = (message,status) => Object.assign(new Error(message),{status});
export function createAuth(repo, env = process.env) {
  const email = String(env.STUDIO_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(env.STUDIO_ADMIN_PASSWORD || '');
  const disabled = env.STUDIO_AUTH_DISABLED === '1' && !env.VERCEL && env.NODE_ENV !== 'production';
  const configured = Boolean(email && password.length >= 16);
  const signingKey = createHash('sha256').update('experiment-studio-session-v1\0').update(password).digest();
  const cookieName = env.VERCEL || env.NODE_ENV === 'production' ? '__Host-studio_session' : 'studio_session';
  const sign = value => createHmac('sha256',signingKey).update(value).digest('base64url');
  const ipFor = req => env.VERCEL ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : req.socket?.remoteAddress || 'local';
  function checkOrigin(req) {
    const origin = req.headers.origin;
    let valid = true;
    if (origin) { try { valid = new URL(origin).host === req.headers.host; } catch { valid = false; } }
    if (!valid || req.headers['sec-fetch-site'] === 'cross-site') throw denied('Cross-site requests are forbidden.',403);
  }
  async function credentials(login,supplied,method) {
    if (login === email && equal(supplied,password)) return {id:userId(email),role:'admin',method,scopes:['read','write','ai']};
    const user = await repo.identity('user',{email:login});
    if (user && await verifyPassword(supplied,user.passwordHash))
      return {id:user.id,role:user.role,method,scopes:['read','write','ai']};
    return null;
  }
  function sessionCookie(req,token='',maxAge=0) {
    const secure = cookieName.startsWith('__Host-') || Boolean(req.socket?.encrypted) || req.headers['x-forwarded-proto'] === 'https';
    return cookieName+'='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secure?'; Secure':'');
  }
  function issueSession(req,principal) {
    const value = Buffer.from(JSON.stringify({id:principal.id,role:principal.role,exp:Date.now()+28800000})).toString('base64url');
    return sessionCookie(req,value+'.'+sign(value),28800);
  }
  async function login(req,input) {
    if (!configured) throw denied('Workspace authentication is not configured.',503);
    checkOrigin(req);
    await rate('login:'+ipFor(req),10,60);
    const address = String(input.email || '').trim().toLowerCase(), supplied = input.password;
    if (address.length > 254 || typeof supplied !== 'string' || supplied.length > 256)
      throw denied('Email or password is incorrect.',401);
    const principal = await credentials(address,supplied,'session');
    if (!principal) throw denied('Email or password is incorrect.',401);
    return issueSession(req,principal);
  }
  async function register(req,input) {
    if (!configured) throw denied('Workspace authentication is not configured.',503);
    checkOrigin(req);
    await rate('register:'+ipFor(req),5,600);
    const address=String(input.email || '').trim().toLowerCase(), supplied=input.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length>254 ||
        typeof supplied!=='string' || supplied.length<10 || supplied.length>256)
      throw denied('Enter a valid email and a password of 10 to 256 characters.',400);
    if (address===email) throw denied('Unable to create this account. Try signing in.',409);
    const user={id:userId(address),email:address,passwordHash:await hashPassword(supplied),role:'user'};
    await repo.identity('addUser',user);
    return issueSession(req,user);
  }
  function readSession(req) {
    const cookies = String(req.headers.cookie || '').split(';').map(s=>s.trim());
    const token = cookies.find(c=>c.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if (!token || token.length > 2048) return null;
    const parts=token.split('.');
    if (parts.length!==2 || !equal(sign(parts[0]),parts[1])) return null;
    try {
      const data=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
      if (!/^user_[a-f0-9]{64}$/.test(data.id) || !['admin','user'].includes(data.role) || !Number.isFinite(data.exp) || data.exp<=Date.now()) return null;
      return {id:data.id,role:data.role,method:'session',scopes:['read','write','ai']};
    } catch { return null; }
  }
  async function rate(bucket, limit, seconds) {
    const start = Math.floor(Date.now() / (seconds*1000)) * seconds;
    const hits = await repo.identity('rate',{bucket:digest(bucket),start});
    if (hits > limit) throw denied('Too many requests. Try again later.',429);
  }
  async function authenticate(req,{optional=false,browserOnly=false}={}) {
    if (disabled) return {id:'local',role:'admin',method:'local',scopes:['read','write','ai']};
    if (!configured) throw denied('Workspace authentication is not configured.',503);
    const header = browserOnly ? '' : String(req.headers.authorization || '');
    let principal;
    if (header.startsWith('Bearer ') && header.length < 200) {
      const key = await repo.identity('key',{keyHash:digest(header.slice(7))});
      if (key) principal = {id:key.owner,role:'user',method:'key',scopes:key.scopes};
    } else if (header.startsWith('Basic ') && header.length < 2048) {
      const decoded = Buffer.from(header.slice(6),'base64').toString('utf8');
      const split = decoded.indexOf(':');
      if (split > 0) {
        const login = decoded.slice(0,split).trim().toLowerCase(), supplied = decoded.slice(split+1);
        if (supplied.length <= 256) principal = await credentials(login,supplied,'basic');
      }
    } else if (!header) principal = readSession(req);
    if (!principal) {
      if (optional) return null;
      await rate('failed-login:'+ipFor(req),30,60);
      throw denied('Authentication required.',401);
    }
    await rate('requests:'+principal.id,120,60);
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && ['basic','session'].includes(principal.method)) checkOrigin(req);
    return principal;
  }
  async function authorize(principal, scope) {
    if (!principal.scopes.includes(scope)) throw denied('Insufficient API key scope.',403);
    if (scope === 'ai') await rate('ai:'+principal.id,10,60);
  }
  return {authenticate,authorize,login,register,logout:req=>{checkOrigin(req);return sessionCookie(req);},configured,disabled,email};
}
