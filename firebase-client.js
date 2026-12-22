import { valid,evaluate,winners } from './core.js';
import { availableSlot,slotIndex,ticketFor,CAPACITY } from './pool-allocator.js';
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
let sdk,db,uid,ticketUnsub,epoch=null,gameState=null,tickets={},myTicket=null,ticketLoaded=false,connected=false,change,playerOpen=null,registering=false;
const prefix='events/'+event+'/';
function path(s){return sdk.ref(db,prefix+s)}
function parseGame(raw){if(!raw||typeof raw.epoch!=='string')throw Error('Мероприятие не найдено. Проверьте ссылку.');const draws=JSON.parse(raw.draws);if(!Array.isArray(draws)||draws.some(n=>!Number.isInteger(n)||n<1||n>90)||new Set(draws).size!==draws.length)throw Error('Повреждены данные тиража.');return {...raw,draws}}
function ticketGrid(slot,e){return ticketFor(slot,event+':'+e)}
function cleanName(value){return typeof value==='string'?value.trim().replace(/\s+/g,' '):''}
function nameValid(value){return typeof value==='string'&&value.length>=1&&value.length<=50&&/^\S+( \S+)*$/u.test(value)&&!/[\u0000-\u001f\u007f]/u.test(value)}
function validProfile(p){return !!p&&nameValid(p.firstName)&&nameValid(p.lastName)}
function fullName(p){return p.lastName+' '+p.firstName}
function rows(){return Object.entries(tickets||{}).filter(([,t])=>validProfile(t)&&slotIndex(t.slot)>=0).map(([id,t])=>({grid:JSON.stringify(ticketGrid(t.slot,epoch)),code:id,label:fullName(t)}))}
export function playerUrl(){let u=new URL('./index.html',location.href);u.hash=event;return u.href}
export function connection(){return connected}
function subscribeTickets(e,onError){
  if(epoch===e)return;
  if(ticketUnsub)ticketUnsub();
  epoch=e;myTicket=null;ticketLoaded=false;tickets={};
  if(isHost){ticketUnsub=sdk.onValue(path('tickets/'+e),snap=>{if(epoch!==e)return;tickets=snap.val()||{};change()},onError)}
  else{ticketUnsub=sdk.onValue(path('tickets/'+e+'/'+uid),snap=>{if(epoch!==e)return;myTicket=snap.val();ticketLoaded=true;change()},onError)}
}
export async function connect(onChange,onError){
  if(!/^[a-f0-9]{32}$/.test(event||'')||(isHost&&!/^[a-f0-9]{64}$/.test(secret||'')))throw Error('Нужна полная ссылка от организатора. Не удаляйте её секретную часть после #.');
  change=onChange;
  const base='https://www.gstatic.com/firebasejs/13.5.1/';
  let [appMod,authMod,dbMod]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-database.js')]);
  sdk=dbMod;const app=appMod.initializeApp(config),auth=authMod.getAuth(app);db=sdk.getDatabase(app);
  await auth.authStateReady();if(!auth.currentUser)await authMod.signInAnonymously(auth);uid=auth.currentUser.uid;
  if(isHost){try{await sdk.set(path('claims/'+uid),secret)}catch{throw Error('Неверный ключ ведущего или не настроены правила базы. Проверить доступ.');}}
  sdk.onValue(sdk.ref(db,'.info/connected'),s=>{connected=s.val()===true;change()});
  if(isHost){
    sdk.onValue(path('game'),s=>{try{gameState=parseGame(s.val());subscribeTickets(gameState.epoch,onError);change()}catch(e){onError(e)}},onError);
  }else{
    // Игрок не подписывается на game/draws, game/revision или список других игроков.
    sdk.onValue(path('game/epoch'),s=>{const e=s.val();if(typeof e!=='string'){onError(Error('Мероприятие не найдено.'));return}subscribeTickets(e,onError);change()},onError);
    sdk.onValue(path('game/open'),s=>{playerOpen=s.val();change()},onError);
  }
}
function playerState(){
 if(!epoch||typeof playerOpen!=='boolean'||!ticketLoaded)throw Error('Подключение к тиражу…');
 const p=validProfile(myTicket)&&slotIndex(myTicket.slot)>=0?myTicket:null,grid=p?ticketGrid(p.slot,epoch):null;
 return {epoch,open:playerOpen,ticket:grid&&valid(grid)?{id:uid,slot:p.slot,firstName:p.firstName,lastName:p.lastName,name:fullName(p),grid}:null};
}
export async function api(endpoint,body){
 if(endpoint==='player')return playerState();
 if(endpoint==='register'){
   if(isHost)throw Error('Откройте ссылку игрока.');
   const s=playerState();
   if(s.ticket)return s;
   if(!connected)throw Error('Нет соединения с Firebase. Дождитесь восстановления связи.');
   if(!s.open||body.epoch!==s.epoch)throw Error('Тираж уже начался или сменился.');
   if(registering)throw Error('Регистрация уже выполняется.');
   const p={firstName:cleanName(body.firstName),lastName:cleanName(body.lastName)};
   if(!validProfile(p))throw Error('Введите имя и фамилию (до 50 символов каждое).');
   const e=s.epoch;registering=true;
   try{
     // Realtime Database multi-location update reserves the chosen slot and
     // registers the name together. Rules reject a slot taken concurrently.
     let failedSlot=null,attempts=0;
     while(attempts++<CAPACITY+5){
       if(epoch!==e||!playerOpen)throw Error('Тираж уже начался или сменился.');
       if(!connected)throw Error('Нет соединения с Firebase.');
       const current=await sdk.get(path('tickets/'+e+'/'+uid));
       if(validProfile(current.val())&&slotIndex(current.val().slot)>=0){myTicket=current.val();ticketLoaded=true;change();return playerState()}
       const slots=(await sdk.get(path('slots/'+e))).val()||{};
       const slot=availableSlot(slots);
       if(!slot)throw Error('Все '+CAPACITY+' билетов уже выданы.');
       if(slot===failedSlot)throw Error('Не удалось зарезервировать билет. Проверьте обновлённые правила Firebase.');
       const profile={...p,slot};
       try{
         await sdk.update(path(''),{['tickets/'+e+'/'+uid]:profile,['slots/'+e+'/'+slot]:true});
         if(epoch===e){myTicket=profile;ticketLoaded=true;change()}
         return playerState();
       }catch(err){failedSlot=slot;/* another player may have taken it: reload */}
     }
     throw Error('Не удалось получить билет. Попробуйте ещё раз.');
   }finally{registering=false}
   return playerState();
 }
 if(!isHost)throw Error('Недостаточно прав.');
 if(!gameState)throw Error('Подключение к тиражу…');
 let g=gameState;
 if(endpoint==='host'){const list=rows();return {...g,count:list.length,winners:winners(list,g.draws)};}
 if(endpoint==='draw'){
  if(!connected)throw Error('Нет соединения с Firebase. Дождитесь восстановления связи.');
  if(body.action==='reset'){
    if(typeof body.confirmation!=='string'||body.confirmation.toLocaleLowerCase('ru-RU')!=='новый тираж')throw Error('Для сброса введите фразу «Новый тираж».');
    if(g.revision!==body.rev)throw Error('Тираж изменился. Повторите действие.');
    const fresh={epoch:'r'+crypto.randomUUID().replaceAll('-',''),revision:g.revision+1,open:true,draws:'[]'};
    // One atomic request resets the draw AND deletes every historical registration
    // and pool reservation. Rules reject a stale revision or non-host deletion.
    try{await sdk.update(path(''),{game:fresh,tickets:null,slots:null});}
    catch(err){throw Error('Не удалось начать новый тираж. Проверьте соединение и правила Firebase, затем повторите.');}
    return {ok:true};
  }
  const result=await sdk.runTransaction(path('game'),raw=>{
    if(!raw||raw.revision!==body.rev)return;let s=parseGame(raw),draws=[...s.draws],open=s.open,epoch=s.epoch;
    if(body.action==='undo'){draws.pop()}
    else if(body.action==='toggle'&&Number.isInteger(body.n)&&body.n>=1&&body.n<=90){draws=draws.includes(body.n)?draws.filter(n=>n!==body.n):[...draws,body.n];open=false}
    else return;
    return {epoch,revision:s.revision+1,open,draws:JSON.stringify(draws)};
  },{applyLocally:false});
  if(!result.committed)throw Error('Тираж изменился. Повторите действие.');
  return {ok:true};
 }
 if(endpoint==='check'){const grid=body.grid;if(!valid(grid))throw Error('Билет не соответствует правилам лото.');const t=rows().find(t=>t.grid===JSON.stringify(grid));return {check:evaluate(grid,g.draws),registered:!!t,name:t?.label};}
 throw Error('Неизвестная операция');
}
