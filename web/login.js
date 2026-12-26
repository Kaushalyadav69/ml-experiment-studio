const form=document.querySelector('#login-form');
const error=document.querySelector('#login-error');
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button'), fields=new FormData(form);
  button.disabled=true; error.textContent='';
  try {
    const response=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:fields.get('email'),password:fields.get('password')})});
    const result=await response.json();
    if (!response.ok) throw new Error(result.error || 'Sign in failed.');
    location.replace('/');
  } catch (err) { error.textContent=err.message || 'Sign in failed. Please try again.'; }
  finally { button.disabled=false; }
});
