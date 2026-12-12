'use strict';
document.querySelector('#login-form').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget,button=form.querySelector('button'),error=document.querySelector('#login-error');button.disabled=true;button.textContent='Signing in…';error.hidden=true;
  try{
    const response=await fetch('/api/auth/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:form.elements.email.value,password:form.elements.password.value})});
    const data=await response.json();if(!response.ok)throw new Error(data.error||'Sign-in failed.');
    form.elements.password.value='';try{localStorage.setItem('businessengine-account-change',Date.now()+':'+Math.random());}catch{}location.replace(data.redirectTo==='/admin'?'/admin':'/app');
  }catch(failure){error.textContent=failure.message||'The server could not be reached.';error.hidden=false;button.disabled=false;button.textContent='Sign in';}
});
