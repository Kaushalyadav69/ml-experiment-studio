import { createHash, randomBytes, randomUUID, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { verifyToken } from '@clerk/backend';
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
function parseCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}
export function createAuth(repo, env = process.env) {
  const email = String(env.STUDIO_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(env.STUDIO_ADMIN_PASSWORD || '');
  const clerkPublishableKey = String(env.CLERK_PUBLISHABLE_KEY || '').trim();
  const clerkSecretKey = String(env.CLERK_SECRET_KEY || '').trim();
  const clerkConfigured = Boolean(clerkPublishableKey && clerkSecretKey);
  const disabled = env.STUDIO_AUTH_DISABLED === '1' && !env.VERCEL && env.NODE_ENV !== 'production';
  const configured = clerkConfigured || Boolean(email && password.length >= 16);
  async function rate(bucket, limit, seconds) {
    const start = Math.floor(Date.now() / (seconds*1000)) * seconds;
    const hits = await repo.identity('rate',{bucket:digest(bucket),start});
    if (hits > limit) throw denied('Too many requests. Try again later.',429);
  }
  async function authenticate(req) {
    if (disabled) return {id:'local',role:'admin',method:'local',scopes:['read','write','ai']};
    if (!configured) throw denied('Workspace authentication is not configured.',503);
    const header = String(req.headers.authorization || '');
    let principal;
    if (header.startsWith('Bearer es_') && header.length < 200) {
      const key = await repo.identity('key',{keyHash:digest(header.slice(7))});
      if (key) principal = {id:key.owner,role:'user',method:'key',scopes:key.scopes};
    } else if (clerkConfigured && (header.startsWith('Bearer ') || parseCookie(req.headers.cookie, '__session'))) {
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : parseCookie(req.headers.cookie, '__session');
      if (token) {
        try {
          const payload = await verifyToken(token, { secretKey: clerkSecretKey });
          if (payload?.sub) principal = {id:payload.sub,role:'user',method:'clerk',scopes:['read','write','ai']};
        } catch {
          // Invalid or expired Clerk token; fall through to 401
        }
      }
    } else if (email && password.length >= 16 && header.startsWith('Basic ') && header.length < 2048) {
      const decoded = Buffer.from(header.slice(6),'base64').toString('utf8');
      const split = decoded.indexOf(':');
      if (split > 0) {
        const login = decoded.slice(0,split).trim().toLowerCase(), supplied = decoded.slice(split+1);
        if (login === email && equal(supplied,password)) principal = {id:userId(email),role:'admin',method:'basic',scopes:['read','write','ai']};
        else {
          const user = await repo.identity('user',{email:login});
          if (user && await verifyPassword(supplied,user.passwordHash))
            principal = {id:user.id,role:user.role,method:'basic',scopes:['read','write','ai']};
        }
      }
    }
    if (!principal) {
      const ip = env.VERCEL ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : req.socket?.remoteAddress || 'local';
      await rate('failed-login:'+ip,30,60);
      throw denied('Authentication required.',401);
    }
    await rate('requests:'+principal.id,120,60);
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && principal.method === 'basic') {
      const origin = req.headers.origin;
      let validOrigin = true;
      if (origin) { try { validOrigin = new URL(origin).host === req.headers.host; } catch { validOrigin = false; } }
      if (!validOrigin || req.headers['sec-fetch-site'] === 'cross-site')
        throw denied('Cross-site requests are forbidden.',403);
    }
    return principal;
  }
  async function authorize(principal, scope) {
    if (!principal.scopes.includes(scope)) throw denied('Insufficient API key scope.',403);
    if (scope === 'ai') await rate('ai:'+principal.id,10,60);
  }
  return {authenticate,authorize,configured,disabled,email,clerkConfigured,clerkPublishableKey};
}
