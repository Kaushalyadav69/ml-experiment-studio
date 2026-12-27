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
const particleCanvas=document.querySelector('#card-particles');
let warpSpeed=1;
let auroraTime=0;
let auroraEnergy=1;
let auroraError=0;

if (canvas) {
  const ctx=canvas.getContext('2d');
  let w=0, h=0;
  const stars=Array.from({length:130},()=>({
    x:Math.random(), y:Math.random()*0.74,
    r:Math.random()*1.6+0.4,
    phase:Math.random()*Math.PI*2,
    speed:0.015+Math.random()*0.025
  }));
  const curtains=[
    {yBase:0.30, amp:44, freq:0.0038, speed:0.42, height:200, c0:'rgba(62, 255, 210, 0.36)', c1:'rgba(46, 245, 200, 0.24)', c2:'rgba(53, 200, 255, 0.09)'},
    {yBase:0.22, amp:52, freq:0.0029, speed:-0.32, height:230, c0:'rgba(56, 224, 255, 0.30)', c1:'rgba(76, 178, 255, 0.22)', c2:'rgba(138, 108, 255, 0.09)'},
    {yBase:0.36, amp:34, freq:0.0052, speed:0.56, height:165, c0:'rgba(138, 118, 255, 0.28)', c1:'rgba(98, 240, 218, 0.16)', c2:'rgba(46, 245, 200, 0.04)'}
  ];
  const shootingStars=[];
  let nextStrikeAt=performance.now()+400;
  function spawnStrike(now) {
    const speed=14+Math.random()*7;
    const angle=Math.PI-0.36+(Math.random()-0.5)*0.14;
    shootingStars.push({
      x:w*(0.72+Math.random()*0.3),
      y:Math.random()*h*0.22,
      vx:Math.cos(angle)*speed,
      vy:Math.sin(angle)*speed,
      len:110+Math.random()*70,
      life:1
    });
    nextStrikeAt=now+1700+Math.random()*1200;
  }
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
    const horizonY=h*0.78;

    for (const s of stars) {
      s.phase+=s.speed*warpSpeed;
      if (warpSpeed>1) s.y-=0.003*warpSpeed;
      if (s.y<0) s.y=0.74;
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

    const now=performance.now();
    if (now>=nextStrikeAt && w>0) spawnStrike(now);
    for (let i=shootingStars.length-1; i>=0; i--) {
      const st=shootingStars[i];
      const mag=Math.hypot(st.vx,st.vy)||1;
      const tx=st.x-(st.vx/mag)*st.len;
      const ty=st.y-(st.vy/mag)*st.len;

      ctx.save();
      ctx.lineCap='round';
      const glow=ctx.createLinearGradient(tx,ty,st.x,st.y);
      glow.addColorStop(0,'rgba(56, 226, 199, 0)');
      glow.addColorStop(0.6,`rgba(110, 245, 255, ${(0.45*st.life).toFixed(2)})`);
      glow.addColorStop(1,`rgba(255, 255, 255, ${(0.95*st.life).toFixed(2)})`);
      ctx.strokeStyle=glow;
      ctx.lineWidth=6;
      ctx.beginPath();
      ctx.moveTo(tx,ty);
      ctx.lineTo(st.x,st.y);
      ctx.stroke();

      ctx.strokeStyle=`rgba(255, 255, 255, ${st.life.toFixed(2)})`;
      ctx.lineWidth=2.6;
      ctx.beginPath();
      ctx.moveTo(tx+(st.x-tx)*0.35,ty+(st.y-ty)*0.35);
      ctx.lineTo(st.x,st.y);
      ctx.stroke();

      ctx.fillStyle=`rgba(255, 255, 255, ${st.life.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(st.x,st.y,3.2,0,Math.PI*2);
      ctx.fill();
      ctx.restore();

      st.x+=st.vx*(warpSpeed>1 ? 1.5 : 1);
      st.y+=st.vy*(warpSpeed>1 ? 1.5 : 1);
      st.life-=0.02;
      if (st.life<=0 || st.y>horizonY) shootingStars.splice(i,1);
    }

    // Water surface & reflections below horizonY
    ctx.save();
    ctx.beginPath();
    ctx.rect(0,horizonY,w,h-horizonY);
    ctx.clip();
    const waterGrad=ctx.createLinearGradient(0,horizonY,0,h);
    waterGrad.addColorStop(0,'rgba(8, 22, 48, 0.92)');
    waterGrad.addColorStop(1,'rgba(3, 8, 20, 0.98)');
    ctx.fillStyle=waterGrad;
    ctx.fillRect(0,horizonY,w,h-horizonY);

    ctx.globalCompositeOperation='screen';
    const wStep=Math.max(8,Math.floor(w/110));
    for (let x=0; x<=w; x+=wStep) {
      const ripple=Math.sin(x*0.02+auroraTime*2.4)*10;
      const refAlpha=0.18+0.12*Math.sin(x*0.015-auroraTime*1.3);
      const refColor=auroraError>0.15
        ? `rgba(255, 76, 108, ${(refAlpha*auroraError*1.3).toFixed(2)})`
        : `rgba(62, 238, 212, ${(refAlpha*Math.min(auroraEnergy,1.5)).toFixed(2)})`;
      const rg=ctx.createLinearGradient(x,horizonY,x,h);
      rg.addColorStop(0,refColor);
      rg.addColorStop(0.5,'rgba(110, 155, 255, 0.08)');
      rg.addColorStop(1,'rgba(0,0,0,0)');
      ctx.fillStyle=rg;
      ctx.fillRect(x+ripple*0.25,horizonY+2,wStep+1,h-horizonY);
    }
    // Reflected snow-mountain silhouette & lightning stars
    ctx.fillStyle='rgba(190, 222, 255, 0.1)';
    for (let y=horizonY+6; y<h; y+=9) {
      const waveOffset=Math.sin(y*0.25+auroraTime*3.2)*16;
      ctx.fillRect(w*0.1+waveOffset,y,w*0.8,1.2);
    }
    for (const st of shootingStars) {
      const ry=horizonY+(horizonY-st.y)*0.32;
      if (ry>horizonY && ry<h) {
        const rtx=st.x-(st.vx/16)*st.len*0.6;
        const rty=horizonY+(horizonY-tyRef(st))*0.32;
        ctx.strokeStyle=`rgba(140, 245, 255, ${(0.42*st.life).toFixed(2)})`;
        ctx.lineWidth=3.5;
        ctx.beginPath();
        ctx.moveTo(rtx,rty);
        ctx.lineTo(st.x,ry);
        ctx.stroke();
      }
    }
    ctx.restore();

    requestAnimationFrame(frame);
  })();
  function tyRef(st) {
    const mag=Math.hypot(st.vx,st.vy)||1;
    return st.y-(st.vy/mag)*st.len;
  }
}

let triggerDisperse=()=>{};
if (particleCanvas && authCard) {
  const pCtx=particleCanvas.getContext('2d');
  let pw=0, ph=0;
  let particles=[];
  let mode='assemble';
  function pResize() {
    const dpr=Math.min(window.devicePixelRatio||1,2);
    pw=particleCanvas.clientWidth; ph=particleCanvas.clientHeight;
    particleCanvas.width=pw*dpr; particleCanvas.height=ph*dpr;
    pCtx.setTransform(dpr,0,0,dpr,0,0);
  }
  pResize();
  window.addEventListener('resize',pResize);

  const rect=authCard.getBoundingClientRect();
  const colors=['#7cf7e4','#9ee7ff','#b9a6ff','#ffffff'];
  for (let i=0; i<220; i++) {
    const tx=rect.left+Math.random()*rect.width;
    const ty=rect.top+Math.random()*rect.height;
    const edge=Math.random();
    const sx=edge<0.5 ? Math.random()*pw : (Math.random()<0.5 ? -20 : pw+20);
    const sy=edge<0.5 ? (Math.random()<0.5 ? -20 : ph*0.6) : Math.random()*ph*0.7;
    particles.push({
      x:sx, y:sy, tx, ty,
      vx:(Math.random()-0.5)*2, vy:(Math.random()-0.5)*2,
      r:Math.random()*2+0.8,
      color:colors[i%colors.length],
      alpha:0.95
    });
  }
  triggerDisperse=()=>{
    const r=authCard.getBoundingClientRect();
    mode='disperse';
    particles=Array.from({length:260},(_,i)=>{
      const x=r.left+Math.random()*r.width;
      const y=r.top+Math.random()*r.height;
      const ang=Math.atan2(y-(r.top+r.height/2),x-(r.left+r.width/2))+(Math.random()-0.5)*0.7;
      const spd=2.5+Math.random()*6.5;
      return {
        x, y,
        vx:Math.cos(ang)*spd,
        vy:Math.sin(ang)*spd-1.5,
        r:Math.random()*2.4+0.8,
        color:colors[i%colors.length],
        alpha:1
      };
    });
  };
  (function pFrame() {
    pCtx.clearRect(0,0,pw,ph);
    for (let i=particles.length-1; i>=0; i--) {
      const p=particles[i];
      if (mode==='assemble') {
        p.x+=(p.tx-p.x)*0.055;
        p.y+=(p.ty-p.y)*0.055;
        p.alpha*=0.982;
      } else {
        p.x+=p.vx;
        p.y+=p.vy;
        p.vy-=0.04;
        p.alpha*=0.972;
      }
      if (p.alpha<0.02) { particles.splice(i,1); continue; }
      pCtx.globalAlpha=p.alpha;
      pCtx.fillStyle=p.color;
      pCtx.beginPath();
      pCtx.arc(p.x,p.y,p.r,0,Math.PI*2);
      pCtx.fill();
    }
    pCtx.globalAlpha=1;
    requestAnimationFrame(pFrame);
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

let typingTimer;
form.addEventListener('focusin',()=>{ clearTimeout(typingTimer); authCard?.classList.add('is-typing'); });
form.addEventListener('input',()=>{
  clearTimeout(typingTimer);
  authCard?.classList.add('is-typing');
  typingTimer=setTimeout(()=>authCard?.classList.remove('is-typing'),1400);
});
form.addEventListener('focusout',()=>{
  clearTimeout(typingTimer);
  typingTimer=setTimeout(()=>authCard?.classList.remove('is-typing'),300);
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
    authCard?.classList.remove('is-typing');
    warpSpeed=4.5;
    auroraEnergy=1.8;
    triggerDisperse();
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
