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
const authCard=document.querySelector('.auth-card');
const previewArt=document.querySelector('.preview-art');
const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
let registering=false;

const queryError=new URLSearchParams(location.search).get('error');
if (queryError) {
  error.textContent=queryError;
  error.hidden=false;
  history.replaceState(null,'',location.pathname);
}

authCard?.addEventListener('pointermove',event=>{
  if (reduceMotion.matches) return;
  const rect=authCard.getBoundingClientRect();
  authCard.style.setProperty('--mx',(event.clientX-rect.left).toFixed(1)+'px');
  authCard.style.setProperty('--my',(event.clientY-rect.top).toFixed(1)+'px');
},{passive:true});

previewArt?.addEventListener('pointermove',event=>{
  if (reduceMotion.matches) return;
  const rect=previewArt.getBoundingClientRect();
  const px=(event.clientX-rect.left)/rect.width;
  const py=(event.clientY-rect.top)/rect.height;
  previewArt.style.setProperty('--rx',((0.5-py)*10).toFixed(2)+'deg');
  previewArt.style.setProperty('--ry',((px-0.5)*12).toFixed(2)+'deg');
  previewArt.style.setProperty('--hx',(px*100).toFixed(1)+'%');
  previewArt.style.setProperty('--hy',(py*100).toFixed(1)+'%');
},{passive:true});
previewArt?.addEventListener('pointerleave',()=>{
  previewArt.style.removeProperty('--rx');
  previewArt.style.removeProperty('--ry');
  previewArt.style.removeProperty('--hx');
  previewArt.style.removeProperty('--hy');
});

function setMode(next) {
  registering=next;
  if (authCard && !reduceMotion.matches) {
    authCard.classList.remove('mode-swap');
    void authCard.offsetWidth;
    authCard.classList.add('mode-swap');
  }
  loginMode.setAttribute('aria-pressed',String(!next));
  registerMode.setAttribute('aria-pressed',String(next));
  title.textContent=next?'Create your account':'Sign in';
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
  error.hidden=true;
  error.textContent='';
  try {
    const response=await fetch(registering?'/api/session/register':'/api/session',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:fields.get('email'),password:fields.get('password')})
    });
    const result=await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not continue. Please try again.');
    location.replace('/');
  } catch (err) {
    error.textContent=err.message || 'Could not continue. Please try again.';
    error.hidden=false;
  } finally {
    submit.disabled=false;
    loginMode.disabled=false;
    registerMode.disabled=false;
  }
});
