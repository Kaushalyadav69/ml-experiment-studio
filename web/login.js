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
const welcomeOverlay=document.querySelector('#welcome-overlay');
const canvas=document.querySelector('#aurora-stars');
let warpSpeed=1;
let auroraTime=0;
let auroraEnergy=1;
let auroraError=0;

if (canvas) {
  const ctx=canvas.getContext('2d');
  let w=0, h=0;
  const stars=Array.from({length:115},()=>({
    x:Math.random(), y:Math.random()*0.78,
    r:Math.random()*1.5+0.4,
    phase:Math.random()*Math.PI*2,
    speed:0.015+Math.random()*0.025
  }));
  const curtains=[
    {yBase:0.33, amp:44, freq:0.0038, speed:0.42, height:210, c0:'rgba(62, 255, 210, 0.34)', c1:'rgba(46, 245, 200, 0.24)', c2:'rgba(53, 200, 255, 0.08)'},
    {yBase:0.25, amp:52, freq:0.0029, speed:-0.32, height:240, c0:'rgba(56, 224, 255, 0.28)', c1:'rgba(76, 178, 255, 0.2)', c2:'rgba(138, 108, 255, 0.09)'},
    {yBase:0.4, amp:34, freq:0.0052, speed:0.56, height:175, c0:'rgba(138, 118, 255, 0.26)', c1:'rgba(98, 240, 218, 0.16)', c2:'rgba(46, 245, 200, 0.04)'}
  ];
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
    auroraTime+=0.016*(0.8+0.4*auroraEnergy);

    for (const s of stars) {
      s.phase+=s.speed*warpSpeed;
      if (warpSpeed>1) s.y-=0.003*warpSpeed;
      if (s.y<0) s.y=0.78;
      const alpha=0.28+0.68*(0.5+0.5*Math.sin(s.phase));
      ctx.fillStyle=`rgba(220, 244, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x*w,s.y*h,s.r,0,Math.PI*2);
      ctx.fill();
    }

    ctx.save();
    ctx.globalCompositeOperation='screen';
    if (auroraError>0.01) auroraError*=0.985;
    else auroraError=0;
    const step=Math.max(5,Math.floor(w/160));
    for (const c of curtains) {
      const baseY=h*c.yBase;
      const ribbonH=c.height*Math.min(auroraEnergy+auroraError*0.45,1.7);
      const col0=auroraError>0.15 ? `rgba(255, 64, 96, ${(0.36*auroraError).toFixed(2)})` : c.c0;
      const col1=auroraError>0.15 ? `rgba(255, 92, 122, ${(0.26*auroraError).toFixed(2)})` : c.c1;
      const col2=auroraError>0.15 ? `rgba(210, 40, 80, ${(0.12*auroraError).toFixed(2)})` : c.c2;
      for (let x=0; x<=w; x+=step) {
        const wave=Math.sin(x*c.freq+auroraTime*c.speed)*c.amp + Math.cos(x*c.freq*0.55-auroraTime*c.speed*1.35)*(c.amp*0.55);
        const y=baseY+wave;
        const shimmer=0.65+0.35*Math.sin(x*0.028+auroraTime*2.1)*Math.cos(x*0.011-auroraTime*0.9);
        const rayH=ribbonH*(0.72+0.34*shimmer);
        const grad=ctx.createLinearGradient(x,y-rayH,x,y+rayH*0.28);
        grad.addColorStop(0,'rgba(0,0,0,0)');
        grad.addColorStop(0.45,col2);
        grad.addColorStop(0.75,col1);
        grad.addColorStop(0.88,col0);
        grad.addColorStop(1,'rgba(0,0,0,0)');
        ctx.fillStyle=grad;
        ctx.fillRect(x,y-rayH,step+1,rayH*1.28);
      }
    }
    ctx.restore();

    if (!shooter && Math.random()<0.008) {
      shooter={x:Math.random()*w*0.7, y:Math.random()*h*0.35, vx:6+Math.random()*4, vy:2.5+Math.random()*2, life:1};
    }
    if (shooter) {
      ctx.strokeStyle=`rgba(130, 245, 225, ${shooter.life.toFixed(2)})`;
      ctx.lineWidth=1.8;
      ctx.beginPath();
      ctx.moveTo(shooter.x,shooter.y);
      ctx.lineTo(shooter.x-shooter.vx*4.5,shooter.y-shooter.vy*4.5);
      ctx.stroke();
      shooter.x+=shooter.vx; shooter.y+=shooter.vy; shooter.life-=0.032;
      if (shooter.life<=0) shooter=null;
    }
    requestAnimationFrame(frame);
  })();
}

authCard?.addEventListener('pointermove',event=>{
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
  if (authCard) {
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
    auroraError=0;
    stage?.classList.remove('is-error');
    warpSpeed=4.5;
    auroraEnergy=1.8;
    stage?.classList.add('is-vanishing');
    setTimeout(()=>{
      if (authCard) authCard.hidden=true;
      if (welcomeOverlay) welcomeOverlay.hidden=false;
      requestAnimationFrame(()=>stage?.classList.add('is-welcoming'));
    },1100);
    setTimeout(()=>location.replace('/'),3100);
  } catch (err) {
    error.textContent=err.message || 'Could not continue. Please try again.';
    error.hidden=false;
    auroraError=1;
    stage?.classList.add('is-error');
    setTimeout(()=>stage?.classList.remove('is-error'),1600);
    if (authCard) {
      authCard.classList.remove('is-error');
      void authCard.offsetWidth;
      authCard.classList.add('is-error');
    }
    submit.disabled=false;
    loginMode.disabled=false;
    registerMode.disabled=false;
  }
});
