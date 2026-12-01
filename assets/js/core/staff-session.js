import {config} from './config.js?v=044';
const KEY='tsg.development.staff-session.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, token=/^[0-9a-f]{64}$/;
export function load(){const raw=localStorage.getItem(KEY);if(!raw)return null;const d=JSON.parse(raw);if(!uuid.test(d.deviceId)||!token.test(d.deviceToken)||!uuid.test(d.staffId)||(d.sessionToken!=null&&!token.test(d.sessionToken)))throw Error('Invalid saved credentials');return d;}
export function save(d){localStorage.setItem(KEY,JSON.stringify(d));}
export function clear(){localStorage.removeItem(KEY);}
export const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
export async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');}
async function request(name,body){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);try{const r=await fetch(`${config.url}/functions/v1/${name}`,{method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:controller.signal});return {http:r.status,data:await r.json()};}finally{clearTimeout(timer);}}
export async function authenticate(d,pin){const r=await request('tsg-staff-pin-auth',{staff_id:d.staffId,device_id:d.deviceId,device_token:d.deviceToken,pin});if(r.http===200&&r.data.status==='ok'){if(!token.test(r.data.session_token)||r.data.staff_id!==d.staffId)throw Error('Invalid session response');save({...d,sessionToken:r.data.session_token});}return r;}
export async function session(d,action='verify'){return request('tsg-staff-session',{action,device_id:d.deviceId,device_token:d.deviceToken,session_token:d.sessionToken});}
