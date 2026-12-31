import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual, scrypt } from 'node:crypto';
import { connect as tlsConnect } from 'node:tls';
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
  const googleClientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const googleClientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
  const googleConfigured = Boolean(googleClientId && googleClientSecret);
  const disabled = env.STUDIO_AUTH_DISABLED === '1' && !env.VERCEL && env.NODE_ENV !== 'production';
  const configured = Boolean(email && password.length >= 16) || googleConfigured;
  const signingKey = createHash('sha256').update('experiment-studio-session-v1\0').update(password || googleClientSecret).digest();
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
    if (login === email && equal(supplied,password)) return {id:userId(email),role:'admin',email,method,scopes:['read','write','ai']};
    const user = await repo.identity('user',{email:login});
    if (user && await verifyPassword(supplied,user.passwordHash))
      return {id:user.id,role:user.role,email:user.email || login,method,scopes:['read','write','ai']};
    return null;
  }
  function sessionCookie(req,token='',maxAge=0) {
    const secure = cookieName.startsWith('__Host-') || Boolean(req.socket?.encrypted) || req.headers['x-forwarded-proto'] === 'https';
    return cookieName+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(secure?'; Secure':'');
  }
  function stateCookie(req,value='',maxAge=0) {
    const secure = cookieName.startsWith('__Host-') || Boolean(req.socket?.encrypted) || req.headers['x-forwarded-proto'] === 'https';
    return 'studio_oauth_state='+value+'; Path=/api/auth/google/callback; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(secure?'; Secure':'');
  }
  function googleRedirectUri(req) {
    const proto = req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : (req.socket?.encrypted ? 'https' : 'http');
    return proto+'://'+req.headers.host+'/api/auth/google/callback';
  }
  function googleAuthUrl(req) {
    if (!googleConfigured) throw denied('Google sign-in is not configured yet.',503);
    const state = randomBytes(24).toString('base64url');
    const signed = state+'.'+sign('oauth:'+state);
    const params = new URLSearchParams({
      client_id:googleClientId,
      redirect_uri:googleRedirectUri(req),
      response_type:'code',
      scope:'openid email profile',
      state,
      prompt:'select_account'
    });
    return {url:'https://accounts.google.com/o/oauth2/v2/auth?'+params.toString(), cookie:stateCookie(req,signed,600)};
  }
  async function googleCallback(req,reqUrl) {
    if (!googleConfigured) throw denied('Google sign-in is not configured yet.',503);
    await rate('login:'+ipFor(req),20,60);
    const err = reqUrl.searchParams.get('error');
    if (err) throw denied('Google sign-in was cancelled or denied.',401);
    const code = reqUrl.searchParams.get('code') || '';
    const state = reqUrl.searchParams.get('state') || '';
    const cookies = String(req.headers.cookie || '').split(';').map(s=>s.trim());
    const rawState = cookies.find(c=>c.startsWith('studio_oauth_state='))?.slice('studio_oauth_state='.length) || '';
    const [cookieState,sig] = rawState.split('.');
    if (!code || !state || !cookieState || !sig || state !== cookieState || !equal(sign('oauth:'+cookieState),sig))
      throw denied('Invalid or expired Google sign-in state. Please try again.',401);
    const tokenRes = await fetch('https://oauth2.googleapis.com/token',{
      method:'POST',
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({
        code,
        client_id:googleClientId,
        client_secret:googleClientSecret,
        redirect_uri:googleRedirectUri(req),
        grant_type:'authorization_code'
      })
    });
    const tokens = await tokenRes.json().catch(()=>({}));
    if (!tokenRes.ok || !tokens.id_token) throw denied('Could not complete Google sign-in.',401);
    const infoRes = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token='+encodeURIComponent(tokens.id_token));
    const info = await infoRes.json().catch(()=>({}));
    if (!infoRes.ok || info.aud !== googleClientId || (info.email_verified !== 'true' && info.email_verified !== true) || !info.email)
      throw denied('Google account email could not be verified.',401);
    const address = String(info.email).trim().toLowerCase();
    const displayName = typeof info.name === 'string' ? info.name.trim().slice(0, 80) : '';
    const role = address === email ? 'admin' : 'user';
    return {cookie:issueSession(req,{id:userId(address),role,email:address,name:displayName}),clearStateCookie:stateCookie(req,'',0)};
  }
  function issueSession(req,principal) {
    const payload = {id:principal.id,role:principal.role,exp:Date.now()+28800000};
    if (principal.email) payload.email = String(principal.email).trim().toLowerCase().slice(0, 254);
    if (principal.name) payload.name = String(principal.name).trim().slice(0, 80);
    const value = Buffer.from(JSON.stringify(payload)).toString('base64url');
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
      return {
        id:data.id,
        role:data.role,
        email:typeof data.email === 'string' ? data.email : undefined,
        name:typeof data.name === 'string' ? data.name : undefined,
        method:'session',
        scopes:['read','write','ai']
      };
    } catch { return null; }
  }
  async function rate(bucket, limit, seconds) {
    const start = Math.floor(Date.now() / (seconds*1000)) * seconds;
    const hits = await repo.identity('rate',{bucket:digest(bucket),start});
    if (hits > limit) throw denied('Too many requests. Try again later.',429);
  }
  async function authenticate(req,{optional=false,browserOnly=false}={}) {
    if (disabled) return {id:'local',role:'admin',email:'local@workspace',name:'Local Workspace',method:'local',scopes:['read','write','ai']};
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
  const rawOtpFrom = String(env.STUDIO_OTP_FROM || '').trim();
  const gmailPass = String(env.STUDIO_GMAIL_PASS || '').replace(/\s+/g, '');
  const gmailUser = String(env.STUDIO_GMAIL_USER || email || '').trim().toLowerCase();
  const gmailConfigured = Boolean(gmailPass && gmailUser && gmailUser.includes('@'));
  const brevoKey = String(env.BREVO_API_KEY || '').trim();
  const resendKey = String(env.RESEND_API_KEY || (rawOtpFrom.startsWith('re_') ? rawOtpFrom : '')).trim();
  const emailConfigured = Boolean(gmailConfigured || brevoKey || resendKey);
  const otpFrom = rawOtpFrom && !rawOtpFrom.startsWith('re_') ? rawOtpFrom : 'Experiment Studio <onboarding@resend.dev>';
  async function sendViaGmailSmtp(toAddr, subject, html) {
    const cleanTo = String(toAddr).replace(/[\r\n]/g, '');
    const bodyText = [
      `From: Experiment Studio <${gmailUser}>`,
      `To: <${cleanTo}>`,
      `Subject: ${subject.replace(/[\r\n]/g, '')}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=utf-8',
      '',
      html.replace(/\r?\n\./g, '\r\n..')
    ].join('\r\n');
    await new Promise((resolve, reject) => {
      let buf = '';
      let done = false;
      const sock = tlsConnect({ host: 'smtp.gmail.com', port: 465, servername: 'smtp.gmail.com', timeout: 10000 });
      const fail = msg => {
        if (done) return;
        done = true;
        sock.destroy();
        reject(denied(msg, 502));
      };
      const steps = [
        [220, () => `EHLO experiment-studio.local\r\n`],
        [250, () => `AUTH LOGIN\r\n`],
        [334, () => Buffer.from(gmailUser).toString('base64') + '\r\n'],
        [334, () => Buffer.from(gmailPass).toString('base64') + '\r\n'],
        [235, () => `MAIL FROM:<${gmailUser}>\r\n`],
        [250, () => `RCPT TO:<${cleanTo}>\r\n`],
        [250, () => `DATA\r\n`],
        [354, () => bodyText + '\r\n.\r\n'],
        [250, () => `QUIT\r\n`]
      ];
      let stepIdx = 0;
      sock.on('timeout', () => fail('Timed out connecting to Gmail SMTP.'));
      sock.on('error', err => fail('Gmail SMTP error: ' + (err?.message || 'connection failed')));
      sock.on('data', chunk => {
        buf += chunk.toString('utf8');
        while (true) {
          const nl = buf.indexOf('\n');
          if (nl < 0) break;
          const line = buf.slice(0, nl).replace(/\r$/, '');
          buf = buf.slice(nl + 1);
          if (/^\d{3}-/.test(line)) continue;
          const m = line.match(/^(\d{3})(?:\s(.*))?$/);
          if (!m) continue;
          const code = Number(m[1]);
          const current = steps[stepIdx];
          if (!current) {
            if (!done) { done = true; sock.end(); resolve(); }
            return;
          }
          if (code !== current[0]) {
            if (current[0] === 235) fail('Gmail authentication failed. Check STUDIO_GMAIL_USER and your 16-character STUDIO_GMAIL_PASS App Password.');
            else fail(`Gmail SMTP error (${code}): ${m[2] || ''}`);
            return;
          }
          const out = current[1]();
          stepIdx++;
          if (stepIdx >= steps.length) {
            if (!done) { done = true; sock.end(out); resolve(); }
            return;
          }
          sock.write(out);
        }
      });
    });
  }
  const maskEmail = addr => {
    const [u, d] = addr.split('@');
    return (u.length <= 2 ? u[0] + '*' : u.slice(0, 2) + '•'.repeat(Math.min(4, Math.max(2, u.length - 2)))) + '@' + d;
  };
  function makeCookie(req, name, pathStr, value = '', maxAge = 0) {
    const secure = Boolean(req.socket?.encrypted) || req.headers['x-forwarded-proto'] === 'https';
    return `${name}=${value}; Path=${pathStr}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }
  function packToken(purpose, payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return body + '.' + sign(purpose + ':' + body);
  }
  function unpackToken(req, name, purpose) {
    const cookies = String(req.headers.cookie || '').split(';').map(s => s.trim());
    const raw = cookies.find(c => c.startsWith(name + '='))?.slice(name.length + 1) || '';
    const [body, sig] = raw.split('.');
    if (!body || !sig || !equal(sign(purpose + ':' + body), sig)) return null;
    try {
      const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      return Number.isFinite(data.exp) && data.exp > Date.now() ? data : null;
    } catch { return null; }
  }
  function parseSender(str) {
    const m = String(str || '').match(/^(.*?)<([^>]+)>$/);
    return m ? { name: m[1].trim() || 'Experiment Studio', email: m[2].trim() } : { name: 'Experiment Studio', email: str || email || 'noreply@example.com' };
  }
  async function sendOtpEmail(address, code, purpose) {
    const action = purpose === 'reset' ? 'reset your password' : 'sign in to Experiment Studio';
    const subject = `${code} is your Experiment Studio verification code`;
    const html = `<div style="font-family:system-ui,sans-serif;padding:24px;background:#090908;color:#f2efe9;border-radius:12px"><p style="margin:0 0 12px;color:#b8b0a2">Use this 6-digit code to ${action}:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px;color:#e5a94c;margin:0 0 16px">${code}</p><p style="margin:0;font-size:12px;color:#8c867d">Expires in 5 minutes.</p></div>`;
    if (gmailConfigured) {
      await sendViaGmailSmtp(address, subject, html);
      return;
    }
    if (brevoKey) {
      const sender = parseSender(rawOtpFrom && !rawOtpFrom.startsWith('re_') ? rawOtpFrom : (email || 'onboarding@brevo.com'));
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': brevoKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sender, to: [{ email: address }], subject, htmlContent: html })
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw denied(err.message || 'Could not deliver verification email via Brevo.', 502);
      }
      return;
    }
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + resendKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: otpFrom, to: [address], subject, html })
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      const msg = String(err.message || '');
      if (r.status === 403 && /testing emails|verify a domain/i.test(msg)) {
        throw denied('Resend test mode only sends to your own email. Verify a domain on Resend or set BREVO_API_KEY to send to any email.', 502);
      }
      throw denied(msg || 'Could not deliver verification email. Check RESEND_API_KEY configuration.', 502);
    }
  }
  async function requestOtp(req, input) {
    if (!configured) throw denied('Workspace authentication is not configured.', 503);
    checkOrigin(req);
    await rate('otp-send:' + ipFor(req), 12, 60);
    const address = String(input.email || '').trim().toLowerCase();
    const purpose = input.purpose === 'reset' ? 'reset' : 'signin';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254)
      throw denied('Enter a valid email address.', 400);
    await rate('otp-email:' + address, 6, 300);
    if (purpose === 'reset' && address === email)
      throw denied('Admin password is set by server configuration. Use OTP sign-in instead.', 400);
    const code = String(randomInt(100000, 1000000));
    const exp = Date.now() + 300000;
    const salt = randomBytes(8).toString('hex');
    const otpHash = digest(`${code}:${exp}:${salt}:${purpose}:${address}`);
    if (emailConfigured) {
      await sendOtpEmail(address, code, purpose);
    } else if (env.VERCEL && env.STUDIO_OTP_PREVIEW !== '1') {
      throw denied('Email OTP delivery (BREVO_API_KEY or RESEND_API_KEY) is not configured on this server.', 503);
    }
    const token = packToken('otp', { email: address, purpose, exp, salt, otpHash, attemptsLeft: 3 });
    return {
      cookie: makeCookie(req, 'studio_otp', '/api/session', token, 300),
      delivery: emailConfigured ? 'email' : 'preview',
      maskedEmail: maskEmail(address),
      ...(emailConfigured ? {} : { previewCode: code })
    };
  }
  async function verifyOtp(req, input) {
    if (!configured) throw denied('Workspace authentication is not configured.', 503);
    checkOrigin(req);
    await rate('otp-verify:' + ipFor(req), 20, 60);
    const data = unpackToken(req, 'studio_otp', 'otp');
    if (!data || !Number.isInteger(data.attemptsLeft) || data.attemptsLeft <= 0)
      throw denied('Verification code expired or locked. Request a new code.', 401);
    const code = String(input.code || '').replace(/\D/g, '').slice(0, 6);
    const expectedHash = digest(`${code}:${data.exp}:${data.salt}:${data.purpose}:${data.email}`);
    if (code.length !== 6 || !equal(expectedHash, data.otpHash)) {
      const nextAttempts = data.attemptsLeft - 1;
      const cookie = nextAttempts > 0
        ? makeCookie(req, 'studio_otp', '/api/session', packToken('otp', { ...data, attemptsLeft: nextAttempts }), Math.max(10, Math.ceil((data.exp - Date.now()) / 1000)))
        : makeCookie(req, 'studio_otp', '/api/session', '', 0);
      return { ok: false, attemptsLeft: nextAttempts, cookie };
    }
    const clearOtp = makeCookie(req, 'studio_otp', '/api/session', '', 0);
    if (data.purpose === 'reset') {
      const resetTok = packToken('reset', { email: data.email, exp: Date.now() + 600000 });
      return { ok: true, purpose: 'reset', email: data.email, cookies: [clearOtp, makeCookie(req, 'studio_reset', '/api/session', resetTok, 600)] };
    }
    const role = data.email === email ? 'admin' : 'user';
    return { ok: true, purpose: 'signin', email: data.email, cookies: [clearOtp, issueSession(req, { id: userId(data.email), role, email: data.email })] };
  }
  async function resetPasswordWithOtp(req, input) {
    if (!configured) throw denied('Workspace authentication is not configured.', 503);
    checkOrigin(req);
    const data = unpackToken(req, 'studio_reset', 'reset');
    if (!data || !data.email) throw denied('Reset session expired. Verify a new code first.', 401);
    if (data.email === email) throw denied('Admin password cannot be overwritten here.', 400);
    const nextPassword = input.password;
    if (typeof nextPassword !== 'string' || nextPassword.length < 10 || nextPassword.length > 256)
      throw denied('Password must contain 10 to 256 characters.', 400);
    const passwordHash = await hashPassword(nextPassword);
    const updated = await repo.identity('updatePassword', { email: data.email, passwordHash });
    if (!updated) {
      await repo.identity('addUser', { id: userId(data.email), email: data.email, passwordHash, role: 'user' });
    }
    return {
      cookies: [
        makeCookie(req, 'studio_reset', '/api/session', '', 0),
        issueSession(req, { id: userId(data.email), role: 'user', email: data.email })
      ]
    };
  }
  return {authenticate,authorize,login,register,requestOtp,verifyOtp,resetPasswordWithOtp,logout:req=>{checkOrigin(req);return sessionCookie(req);},configured,disabled,email,googleConfigured,googleAuthUrl,googleCallback};
}
