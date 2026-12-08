import {config} from './config.js?v=044';
import {load,save,randomToken,hash} from './staff-session.js?v=1';
const $=id=>document.getElementById(id), status=s=>$('status').textContent=s;
const screens=['loading','welcome','login','mfa','register','ready','signed-in','problem'];
const key='tsg.till.device.v1', sessionKey='tsg.till.session.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, token=/^[0-9a-f]{64}$/;
let client=null,factor=null,busy=false,epoch=0;
function show(id,message=''){if(id!=='ready')$('staff-pin').value='';screens.forEach(s=>$(s).hidden=s!==id);$('retry').hidden=id!=='problem';$('cancel').hidden=!['login','mfa','register'].includes(id);status(message);}
function read(){const raw=localStorage.getItem(key);if(raw){const d=JSON.parse(raw);if(!uuid.test(d.deviceId)||!token.test(d.deviceToken))throw Error('Invalid storage');return d;}const old=load();return old?{deviceId:old.deviceId,deviceToken:old.deviceToken}:null;}
async function request(name,body,access){const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);try{const r=await fetch(`${config.url}/functions/v1/${name}`,{method:body?'POST':'GET',headers:{apikey:config.publishableKey,...(body?{'Content-Type':'application/json'}:{}),...(access?{Authorization:`Bearer ${access}`}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:c.signal});return {http:r.status,data:await r.json()};}finally{clearTimeout(timer);}}
async function run(fn){if(busy)return;busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);try{await fn();}catch{show('problem','Request or local storage unavailable. No access granted.');}finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}}
async function endManagement(){const c=client;client=null;factor=null;if(c){const {error}=await c.auth.signOut({scope:'local'});if(error)throw Error('Management sign-out unconfirmed');}}
async function verify(){const generation=epoch;show('loading');const d=read();if(!d){show('welcome');return;}const r=await request('tsg-device',{action:'verify',device_id:d.deviceId,device_token:d.deviceToken});if(generation!==epoch)return;if(r.http===200&&r.data.status==='ok'&&r.data.authorised===true&&r.data.device_id===d.deviceId){localStorage.setItem(key,JSON.stringify(d));await restore(d,generation);}else if(r.http===403&&r.data.status==='device_denied'){clearSession();show('welcome','Saved registration is no longer accepted. Management must authorise this device again.');}else show('problem','Device verification could not be completed.');}
$('start').onclick=()=>run(async()=>{await endManagement();show('login');});
$('login').onsubmit=e=>{e.preventDefault();run(async()=>{const password=$('password').value;$('password').value='';await endManagement();const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');client=createClient(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'tsg-till-setup-auth'}});const {error}=await client.auth.signInWithPassword({email:$('email').value.trim(),password});if(error){status('Sign-in unsuccessful.');return;}const f=await client.auth.mfa.listFactors();factor=f.data?.totp.find(x=>x.status==='verified')?.id;if(!factor){await endManagement();status('A verified authenticator is required. Set it up through the management login first.');return;}show('mfa');});};
$('mfa').onsubmit=e=>{e.preventDefault();run(async()=>{const code=$('otp').value;$('otp').value='';if(!client||!factor){show('login');return;}const {data,error}=await client.auth.mfa.challengeAndVerify({factorId:factor,code});if(error){status('Code rejected. Try again.');return;}const r=await request('tsg-management',null,data.access_token);if(r.http!==200||r.data.status!=='ok'){await endManagement();show('login','Management access not verified.');return;}show('register');});};
$('register').onsubmit=e=>{e.preventDefault();run(async()=>{if(!client){show('login');return;}const name=$('name').value.trim();if(!name){status('Enter a device name.');return;}const deviceToken=randomToken();const {data,error}=await client.rpc('tsg_authorise_device',{p_device_name:name,p_device_type:$('type').value,p_device_token_hash:await hash(deviceToken)});if(error||!uuid.test(data)){status('Authorisation unsuccessful. Check management permission or connection.');return;}try{localStorage.setItem(key,JSON.stringify({deviceId:data,deviceToken}));}catch{await client.rpc('tsg_revoke_device',{p_device_id:data});await endManagement();throw Error('Storage unavailable');}await endManagement();await verify();});};
$('cancel').onclick=()=>run(async()=>{await endManagement();await verify();});$('retry').onclick=()=>run(async()=>{await endManagement();await verify();});
let selected=null, activeSession=null, identity=null, lastActivity=0, pendingSignout=false;
function clearSession(){localStorage.removeItem(sessionKey);activeSession=null;identity=null;}
function savedSession(d){const raw=localStorage.getItem(sessionKey);if(!raw)return null;const x=JSON.parse(raw);if(x.device_id!==d.deviceId||typeof x.session_token!=='string'||!token.test(x.session_token)||typeof x.staff_id!=='string'||!uuid.test(x.staff_id)){clearSession();return null;}return {...x,device_token:d.deviceToken};}
function acceptSession(v,d,staffId){if(v.http!==200||v.data.status!=='ok'||v.data.device_id!==d.deviceId||v.data.staff_id!==staffId||typeof v.data.display_name!=='string'||!uuid.test(v.data.session_id)||!Number.isFinite(Date.parse(v.data.expires_at))||Date.parse(v.data.expires_at)<=Date.now())return false;identity=v.data;$('signed-name').textContent=identity.display_name;$('session-expiry').textContent='Session expires: '+new Date(identity.expires_at).toLocaleString();resetSelection();show('signed-in');return true;}
async function restore(d,generation){activeSession=savedSession(d);if(!activeSession){await listStaff(d,generation);return;}const {staff_id,...credentials}=activeSession;const v=await request('tsg-staff-session',{...credentials,action:'verify'});if(generation!==epoch)return;if(acceptSession(v,d,staff_id))return;if(v.http===403&&v.data.status==='session_denied'){clearSession();await listStaff(d,generation);return;}show('problem','Saved staff session could not be verified. Retry when connected.');}

function resetSelection(){selected=null;$('staff-pin').value='';$('pin-form').hidden=true;$('staff-list').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed','false'));}
async function listStaff(d,generation){
 resetSelection();$('staff-list').replaceChildren();
 const r=await request('tsg-device',{action:'list_staff',device_id:d.deviceId,device_token:d.deviceToken});
 if(generation!==epoch)return;
 if(r.http===403&&r.data.status==='device_denied'){show('welcome','Device registration no longer accepted.');return;}
 if(r.http!==200||r.data.status!=='ok'||r.data.device_id!==d.deviceId||!Array.isArray(r.data.staff)||!r.data.staff.every(x=>x&&typeof x.staff_id==='string'&&uuid.test(x.staff_id)&&typeof x.display_name==='string'&&x.display_name.trim())){show('problem','Staff list unavailable. Retry when connected.');return;}
 for(const profile of r.data.staff){const b=document.createElement('button');b.type='button';b.textContent=profile.display_name;b.setAttribute('aria-pressed','false');b.onclick=()=>{if(busy)return;resetSelection();selected=profile;b.setAttribute('aria-pressed','true');$('selected-name').textContent=profile.display_name;$('pin-form').hidden=false;$('staff-pin').focus();status('');};$('staff-list').append(b);}
 show('ready',r.data.staff.length?'':'No eligible staff. Ask management to configure a staff PIN.');
}
for(const k of ['1','2','3','4','5','6','7','8','9','Clear','0','⌫']){const b=document.createElement('button');b.type='button';b.textContent=k;if(k==='⌫')b.setAttribute('aria-label','Backspace');b.onclick=()=>{const input=$('staff-pin');input.value=k==='Clear'?'':k==='⌫'?input.value.slice(0,-1):input.value.length<4?input.value+k:input.value;};$('keypad').append(b);}
$('staff-pin').oninput=()=>{$('staff-pin').value=$('staff-pin').value.replace(/[^0-9]/g,'').slice(0,4);};
$('change-staff').onclick=()=>{resetSelection();status('');};
$('reload-staff').onclick=()=>run(verify);
$('pin-form').onsubmit=e=>{e.preventDefault();run(async()=>{
 const pin=$('staff-pin').value;$('staff-pin').value='';const profile=selected,d=read(),generation=epoch;
 if(!profile||!d||!/^\d{4}$/.test(pin))return;
 const r=await request('tsg-staff-pin-auth',{staff_id:profile.staff_id,device_id:d.deviceId,device_token:d.deviceToken,pin});
 if(r.http===200&&r.data.status==='ok'&&r.data.staff_id===profile.staff_id&&typeof r.data.session_token==='string'&&token.test(r.data.session_token)){
 const credentials={device_id:d.deviceId,device_token:d.deviceToken,session_token:r.data.session_token};
 if(generation!==epoch)return;
 activeSession={...credentials,staff_id:profile.staff_id};
 try{localStorage.setItem(sessionKey,JSON.stringify({device_id:d.deviceId,staff_id:profile.staff_id,session_token:r.data.session_token}));}catch{await endStaff();throw Error('Session storage unavailable');}
 await restore(d,generation);return;
 }
 if(generation!==epoch)return;
 if(r.data.status==='device_denied'){resetSelection();show('welcome','Device registration no longer accepted.');return;}
 if(r.data.status==='incorrect_pin'){status('Incorrect PIN. Try again.');return;}
 if(r.data.status==='login_unavailable'){status('Sign-in unavailable. Wait before retrying or contact management.');return;}
 if(r.http===409){status('Another attempt is in progress. Wait and try again.');return;}
 show('problem','Sign-in could not be confirmed. Retry when connected.');
 });};
async function endStaff(){if(!activeSession)return;const r=await request('tsg-staff-session',{...activeSession,action:'signout'});if(!(r.http===200&&r.data.session_ended===true)&&!(r.http===403&&r.data.status==='session_denied'))throw Error('Sign-out unconfirmed');clearSession();}
$('staff-signout').onclick=()=>run(async()=>{pendingSignout=true;show('loading');await endStaff();pendingSignout=false;await verify();});
$('retry').onclick=()=>run(async()=>{await endManagement();if(pendingSignout){await endStaff();pendingSignout=false;}await verify();});
function network(){$('network').textContent=navigator.onLine?'Network available':'Offline';}window.addEventListener('offline',()=>{epoch++;network();show('problem','Connection lost. Saved registration retained.');});window.addEventListener('online',()=>{network();});window.addEventListener('storage',e=>{if(e.key===sessionKey||e.key===key||e.key==='tsg.development.staff-session.v1'){epoch++;show('problem','Registration changed in another tab. Retry verification.');}});network();run(verify);

// Verify active sessions periodically; record activity only after actual interaction.
let interacted=false;
for(const event of ['pointerdown','keydown'])window.addEventListener(event,()=>{if(!$('signed-in').hidden)interacted=true;},{passive:true});
async function checkSession(){if(busy||$('signed-in').hidden||!activeSession)return;await run(async()=>{const d=read(),generation=epoch;const {staff_id,...credentials}=activeSession;const activity=interacted&&Date.now()-lastActivity>=300000;const v=await request('tsg-staff-session',{...credentials,action:activity?'activity':'verify'});if(generation!==epoch)return;if(acceptSession(v,d,staff_id)){if(activity){lastActivity=Date.now();interacted=false;}return;}if(v.http===403&&v.data.status==='session_denied'){clearSession();await verify();return;}show('problem','Staff session verification unavailable. Retry when connected.');});}
setInterval(checkSession,60000);
window.addEventListener('focus',checkSession);
