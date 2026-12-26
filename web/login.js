const form=document.querySelector('#login-form');
const error=document.querySelector('#login-error');
const switchMode=document.querySelector('#switch-mode');
const title=document.querySelector('#login-title');
const description=document.querySelector('#login-description');
let registering=false;
switchMode.addEventListener('click',()=>{
  registering=!registering;
  title.textContent=registering?'Create account':'Sign in';
  description.textContent=registering?'Create your own ML experiment workspace.':'Access your ML experiment workspace.';
  form.querySelector('button').textContent=registering?'Create account':'Sign in';
  form.elements.password.autocomplete=registering?'new-password':'current-password';
  form.elements.password.minLength=registering?16:1;
  form.elements.password.value='';
  switchMode.textContent=registering?'Already have an account? Sign in':'New here? Create an account';
  error.textContent='';
});
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button'), fields=new FormData(form);
  button.disabled=true; error.textContent='';
  try {
    const response=await fetch(registering?'/api/session/register':'/api/session',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:fields.get('email'),password:fields.get('password')})});
    const result=await response.json();
    if (!response.ok) throw new Error(result.error || 'Sign in failed.');
    location.replace('/');
  } catch (err) { error.textContent=err.message || 'Sign in failed. Please try again.'; }
  finally { button.disabled=false; }
});
