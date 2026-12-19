import { generate,valid,evaluate,winners } from './core.js';
const config = {
  apiKey: "AIzaSyACUTzK2A7FSyCKAkcNexSZRKwHwg2w0BQ",
  authDomain: "lotto-26-27.firebaseapp.com",
  databaseURL: "https://lotto-26-27-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "lotto-26-27",
  storageBucket: "lotto-26-27.firebasestorage.app",
  messagingSenderId: "1068220585075",
  appId: "1:1068220585075:web:44e9de0df1d9bf4ed60606"
};
const [event,secret]=location.hash.slice(1).split(':');
const isHost=location.pathname.endsWith('/host.html');
let sdk,db,uid,gameUnsub,ticketUnsub,epoch=null,gameState=null,tickets={},myTicket=null,connected=false,change,readOnly=false;
const prefix='events/'+event+'/';
function path(s){return sdk.ref(db,prefix+s)}
function parseGame(raw){if(!raw||typeof raw.epoch!=='string')throw Error('Мероприятие не найдено. Проверьте ссылку.');const draws=JSON.parse(raw.draws);if(!Array.isArray(draws)||draws.some(n=>!Number.isInteger(n)||n<1||n>90)||new Set(draws).size!==draws.length)throw Error('Повреждены данные тиража.');return {...raw,draws}}
function ticketGrid(id,e){return generate(event+':'+e+':'+id)}
function rows(){return Object.entries(tickets||{}).filter(([,t])=>t===true).map(([id])=>({grid:JSON.stringify(ticketGrid(id,epoch)),code:id.slice(0,12).toUpperCase(),label:'Билет'}))}
export function playerUrl(){let u=new URL('./index.html',location.href);u.hash=event;return u.href}
export function connection(){return connected}
export async function connect(onChange,onError){
  if(!/^[a-f0-9]{32}$/.test(event||'')||(isHost&&!/^[a-f0-9]{64}$/.test(secret||'')))throw Error('Нужна полная ссылка от организатора. Не удаляйте её секретную часть после #.');
  change=onChange;
  const base='https://www.gstatic.com/firebasejs/13.5.1/';
  let [appMod,authMod,dbMod]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-database.js')]);
  sdk=dbMod;const app=appMod.initializeApp(config),auth=authMod.getAuth(app);db=sdk.getDatabase(app);
  await auth.authStateReady();if(!auth.currentUser)await authMod.signInAnonymously(auth);uid=auth.currentUser.uid;
  if(isHost){try{await sdk.set(path('claims/'+uid),secret)}catch{throw Error('Неверный ключ ведущего или не настроены правила базы. Проверить доступ.');}}
  sdk.onValue(sdk.ref(db,'.info/connected'),s=>{connected=s.val()===true;change()});
  gameUnsub=sdk.onValue(path('game'),s=>{
    try{gameState=parseGame(s.val());if(epoch!==gameState.epoch){epoch=gameState.epoch;myTicket=null;tickets={};if(ticketUnsub)ticketUnsub();if(isHost){ticketUnsub=sdk.onValue(path('tickets/'+epoch),snap=>{tickets=snap.val()||{};change()},onError)}else{ticketUnsub=sdk.onValue(path('tickets/'+epoch+'/'+uid),snap=>{myTicket=snap.val();change()},onError)}}change()}catch(e){onError(e)}
  },onError);
}
let registering=null;
export async function api(endpoint,body){
 if(!gameState)throw Error('Подключение к тиражу…');
 let g=gameState,e=g.epoch;
 if(endpoint==='player'){
  if(!myTicket&&g.open&&connected){
   if(!registering){registering=sdk.set(path('tickets/'+e+'/'+uid),true).then(()=>{if(epoch===e&&!myTicket)myTicket=true}).catch(async()=>{try{const s=await sdk.get(path('tickets/'+e+'/'+uid));if(epoch===e&&s.exists())myTicket=s.val()}catch{}}).finally(()=>{registering=null});}
   await registering;
  }
  g=gameState;let grid=myTicket===true?ticketGrid(uid,g.epoch):null;return {...g,ticket:grid&&valid(grid)?{code:uid.slice(0,12).toUpperCase(),grid}:null,host:false}
 }
 if(!isHost)throw Error('Недостаточно прав.');
 if(endpoint==='host'){const list=rows();return {...g,count:list.length,winners:winners(list,g.draws)};}
 if(endpoint==='draw'){
  if(!connected)throw Error('Нет соединения с Firebase. Дождитесь восстановления связи.');
  const result=await sdk.runTransaction(path('game'),raw=>{
    if(!raw||raw.revision!==body.rev)return;let s=parseGame(raw),draws=[...s.draws],open=s.open,epoch=s.epoch;
    if(body.action==='reset'){epoch='r'+crypto.randomUUID().replaceAll('-','');draws=[];open=true}
    else if(body.action==='undo'){draws.pop()}
    else if(body.action==='toggle'&&Number.isInteger(body.n)&&body.n>=1&&body.n<=90){draws=draws.includes(body.n)?draws.filter(n=>n!==body.n):[...draws,body.n];open=false}
    else return;
    return {epoch,revision:s.revision+1,open,draws:JSON.stringify(draws)};
  },{applyLocally:false});
  if(!result.committed)throw Error('Тираж изменился. Повторите действие.');
  return {ok:true};
 }
 if(endpoint==='check'){const grid=body.grid;if(!valid(grid))throw Error('Билет не соответствует правилам лото.');const t=rows().find(t=>t.grid===JSON.stringify(grid));return {check:evaluate(grid,g.draws),registered:!!t,code:t?.code};}
 throw Error('Неизвестная операция');
}
