const themeButton=document.querySelector('#theme-toggle');
const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
let savedTheme;
try { savedTheme=localStorage.getItem('studio-color-theme'); } catch {}
let themeTimer;
function applyTheme(theme, animate = false) {
  if (animate) {
    document.documentElement.classList.add('theme-transitioning');
    clearTimeout(themeTimer);
    themeTimer=setTimeout(()=>document.documentElement.classList.remove('theme-transitioning'),750);
  }
  const dark=theme==='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  const label=dark?'Switch to light mode':'Switch to dark mode';
  themeButton.setAttribute('aria-label',label);
  themeButton.title=label;
}
applyTheme(savedTheme==='dark'||savedTheme==='light'?savedTheme:systemTheme.matches?'dark':'light');
themeButton.addEventListener('click',()=>{
  savedTheme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  try { localStorage.setItem('studio-color-theme',savedTheme); } catch {}
  applyTheme(savedTheme,true);
});
systemTheme.addEventListener('change',()=>{
  if (savedTheme!=='dark'&&savedTheme!=='light') applyTheme(systemTheme.matches?'dark':'light',true);
});
window.addEventListener('storage',event=>{
  if (event.key!=='studio-color-theme') return;
  savedTheme=event.newValue;
  applyTheme(savedTheme==='dark'||savedTheme==='light'?savedTheme:systemTheme.matches?'dark':'light',true);
});

const stage=document.querySelector('.aurora-stage');
const authCard=document.querySelector('.auth-card');
const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const canvas=document.querySelector('#aurora-stars');
let warpSpeed=1;

if (canvas && !reduceMotion.matches) {
  const ctx=canvas.getContext('2d');
  let w=0, h=0;
  const stars=Array.from({length:95},()=>({
    x:Math.random(), y:Math.random()*0.78,
    r:Math.random()*1.4+0.4,
    phase:Math.random()*Math.PI*2,
    speed:0.015+Math.random()*0.025
  }));
  let shooter=null;
  function resize() {
    const dpr=Math.min(window.devicePixelRatio||1,2);
    w=canvas.clientWidth; h=canvas.clientHeight;
    canvas.width=w*dpr; canvas.height=h*dpr;
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  resize();
  window.addEventListener('resize',resize);
  (function frame() {
    ctx.clearRect(0,0,w,h);
    for (const s of stars) {
      s.phase+=s.speed*warpSpeed;
      if (warpSpeed>1) s.y-=0.0025*warpSpeed;
      if (s.y<0) s.y=0.78;
      const alpha=0.3+0.65*(0.5+0.5*Math.sin(s.phase));
      ctx.fillStyle=`rgba(215, 240, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x*w,s.y*h,s.r,0,Math.PI*2);
      ctx.fill();
    }
    if (!shooter && Math.random()<0.006) {
      shooter={x:Math.random()*w*0.7, y:Math.random()*h*0.35, vx:6+Math.random()*4, vy:2.5+Math.random()*2, life:1};
    }
    if (shooter) {
      ctx.strokeStyle=`rgba(130, 245, 225, ${shooter.life.toFixed(2)})`;
      ctx.lineWidth=1.6;
      ctx.beginPath();
      ctx.moveTo(shooter.x,shooter.y);
      ctx.lineTo(shooter.x-shooter.vx*4,shooter.y-shooter.vy*4);
      ctx.stroke();
      shooter.x+=shooter.vx; shooter.y+=shooter.vy; shooter.life-=0.035;
      if (shooter.life<=0) shooter=null;
    }
    requestAnimationFrame(frame);
  })();
}

authCard?.addEventListener('pointermove',event=>{
  if (reduceMotion.matches) return;
  const rect=authCard.getBoundingClientRect();
  authCard.style.setProperty('--mx',(event.clientX-rect.left).toFixed(1)+'px');
  authCard.style.setProperty('--my',(event.clientY-rect.top).toFixed(1)+'px');
},{passive:true});

const form=document.querySelector('#login-form');
const error=document.querySelector('#login-error');
const loginMode=document.querySelector('#mode-login');
const registerMode=document.querySelector('#mode-register');
const title=document.querySelector('#auth-title');
const description=document.querySelector('#auth-description');
const password=form.elements.password;
const hint=document.querySelector('#password-hint');
const toggle=document.querySelector('#toggle-password');
const submit=document.querySelector('#submit-auth');
let registering=false;

const queryError=new URLSearchParams(location.search).get('error');
if (queryError) {
  error.textContent=queryError;
  error.hidden=false;
  history.replaceState(null,'',location.pathname);
}

function setMode(next) {
  registering=next;
  if (authCard && !reduceMotion.matches) {
    authCard.classList.remove('mode-swap');
    void authCard.offsetWidth;
    authCard.classList.add('mode-swap');
  }
  loginMode.setAttribute('aria-pressed',String(!next));
  registerMode.setAttribute('aria-pressed',String(next));
  title.textContent=next?'Create account':'Welcome back';
  description.textContent=next?'Set up a private workspace for your ML projects.':'Access your ML experiment workspace.';
  password.autocomplete=next?'new-password':'current-password';
  password.minLength=next?10:1;
  password.value='';
  password.type='password';
  toggle.textContent='Show';
  toggle.setAttribute('aria-label','Show password');
  toggle.setAttribute('aria-pressed','false');
  hint.hidden=!next;
  error.hidden=true;
  error.textContent='';
  submit.replaceChildren(document.createTextNode(next?'Create account ':'Sign in '));
  const arrow=document.createElement('span');
  arrow.setAttribute('aria-hidden','true');
  arrow.textContent='→';
  submit.append(arrow);
}
loginMode.addEventListener('click',()=>{if(registering) setMode(false);});
registerMode.addEventListener('click',()=>{if(!registering) setMode(true);});
toggle.addEventListener('click',()=>{
  const show=password.type==='password';
  password.type=show?'text':'password';
  toggle.textContent=show?'Hide':'Show';
  toggle.setAttribute('aria-label',show?'Hide password':'Show password');
  toggle.setAttribute('aria-pressed',String(show));
});

form.addEventListener('submit',async event=>{
  event.preventDefault();
  const fields=new FormData(form);
  submit.disabled=true;
  loginMode.disabled=true;
  registerMode.disabled=true;
  authCard?.classList.remove('is-error');
  error.hidden=true;
  error.textContent='';
  try {
    const response=await fetch(registering?'/api/session/register':'/api/session',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:fields.get('email'),password:fields.get('password')})
    });
    const result=await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not continue. Please try again.');
    warpSpeed=4.5;
    stage?.classList.add('is-success');
    setTimeout(()=>location.replace('/'),reduceMotion.matches?0:480);
  } catch (err) {
    error.textContent=err.message || 'Could not continue. Please try again.';
    error.hidden=false;
    if (authCard && !reduceMotion.matches) {
      authCard.classList.remove('is-error');
      void authCard.offsetWidth;
      authCard.classList.add('is-error');
    }
    submit.disabled=false;
    loginMode.disabled=false;
    registerMode.disabled=false;
  }
});
