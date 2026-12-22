import {connect,api,playerUrl,connection} from './firebase-client.js?v=5';

const host=location.pathname.endsWith('/host.html'),app=document.getElementById('app');document.getElementById('subtitle').textContent=host?'Пульт ведущего':'Ваш счастливый билет';if(host)app.classList.add('hostShell');
let state=null,marks=new Set(),history=[],key='',online=false,busy=false,checking=false;const el=(id)=>document.getElementById(id);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function status(){return '<div class="status"><span id="connection"><i class="dot"></i> Синхронизация</span><span id="ticketInfo"></span></div>'}
function conn(){let c=el('connection');if(c){c.className=online?'':'offline';c.innerHTML='<i class="dot"></i> '+(online?'На связи':'Нет связи · повторяем…')}}
function ticketText(t){return 'ЛОТО '+t.name+'\n'+t.grid.map((f,i)=>'Поле '+(i+1)+'\n'+f.map(r=>r.join(' ')).join('\n')).join('\n')}
function storeMarks(){try{localStorage.setItem(key,JSON.stringify({marks:[...marks],history}))}catch{}}
let nameDraft={firstName:'',lastName:''},registering=false;
try{nameDraft=JSON.parse(localStorage.getItem('loto-profile-'+location.hash.slice(1)))||nameDraft}catch{}
function playerInit(){
  app.innerHTML='<div class="card dark">'+status()+'</div><div id="playerBody"></div>';
  let t=state.ticket;
  if(!t){
    if(!state.open){el('playerBody').innerHTML='<div class="card alert">Тираж уже начался. Выдача билетов закрыта.</div>';return}
    el('playerBody').innerHTML='<div class="card registration"><h2>Получите билет</h2><form id="registerForm"><label for="lastName">Фамилия</label><input id="lastName" name="lastName" autocomplete="family-name" maxlength="50" required placeholder="Иванов"><label for="firstName">Имя</label><input id="firstName" name="firstName" autocomplete="given-name" maxlength="50" required placeholder="Иван"><button class="btn" type="submit" id="getTicket">Получить билет</button><p class="notice" id="registrationNotice" role="status"></p></form></div>';
    for(let n of ['lastName','firstName']){el(n).value=nameDraft[n]||'';el(n).oninput=()=>{nameDraft[n]=el(n).value}}
    el('registerForm').onsubmit=async e=>{
      e.preventDefault();if(registering)return;
      registering=true;updatePlayer();
      try{
        const result=await api('register',{epoch:state.epoch,firstName:el('firstName').value,lastName:el('lastName').value});
        if(result.ticket){nameDraft={firstName:result.ticket.firstName,lastName:result.ticket.lastName};try{localStorage.setItem('loto-profile-'+location.hash.slice(1),JSON.stringify(nameDraft))}catch{}}
        await refresh();
      }catch(err){if(el('registrationNotice'))el('registrationNotice').textContent=err.message;await refresh()}
      finally{registering=false;if(el('getTicket'))updatePlayer()}
    };
    return;
  }
  nameDraft={firstName:t.firstName,lastName:t.lastName};
  try{localStorage.setItem('loto-profile-'+location.hash.slice(1),JSON.stringify(nameDraft))}catch{}
  el('playerBody').innerHTML='<div class="card ticketCard"><div class="rowbetween" style="margin:3px 3px 12px"><h2 class="player-name" style="margin:0">'+esc(t.name)+'</h2><span class="pill" id="markCount"></span></div><div id="ticketFields"></div><div class="bar"><button class="btn secondary" id="undoMark">Отменить отметку</button><button class="btn" id="copy">Копировать билет</button></div><p class="notice" id="notice">Нажимайте на числа, чтобы зачеркнуть их.</p></div>';
  key='loto-marks-'+state.epoch+'-'+t.id+'-'+t.slot;marks=new Set();history=[];try{let s=JSON.parse(localStorage.getItem(key));if(s){marks=new Set(s.marks);history=s.history||[]}}catch{}
  el('undoMark').onclick=()=>{let n=history.pop();if(n!==undefined){marks.delete(n);storeMarks();renderCells()}};
  el('copy').onclick=async()=>{let txt=ticketText(t);try{await navigator.clipboard.writeText(txt);el('notice').textContent='Билет скопирован — отправьте его ведущему.'}catch{let box=document.createElement('textarea');box.value=txt;el('notice').replaceChildren(box);box.select()}};
  renderCells();
}
function renderCells(){let t=state.ticket;if(!t||!el('ticketFields'))return;el('ticketFields').innerHTML=t.grid.map((f,fi)=>'<div class="ticket"><div class="ticket-head"><span>Поле '+(fi+1)+'</span><span>'+f.flat().filter(n=>marks.has(n)).length+'/15</span></div><div class="grid">'+f.flat().map(n=>n?'<button class="cell '+(marks.has(n)?'marked ':'')+'" data-n="'+n+'" aria-pressed="'+marks.has(n)+'">'+n+'</button>':'<span class="cell empty"></span>').join('')+'</div></div>').join('');el('ticketFields').querySelectorAll('button').forEach(b=>b.onclick=()=>{let n=Number(b.dataset.n);if(marks.has(n)){marks.delete(n);history=history.filter(x=>x!==n)}else{marks.add(n);history.push(n)}storeMarks();renderCells()});el('markCount').textContent=marks.size+'/30';el('undoMark').disabled=!history.length}
function drawList(d){return d.length?d.map((n,i)=>'<span title="Бочонок '+(i+1)+'">'+n+'</span>').join(''):'<span>Пока нет бочонков</span>'}
function lastBall(d){return '<div class="latest"><span class="ball">'+(d.length?d.at(-1):'—')+'</span><div><div class="muted">Последний бочонок</div><strong>'+(d.length?'Выпал номер '+d.at(-1):'Ожидаем начало тиража')+'</strong></div></div>'}
function updatePlayer(){
  el('ticketInfo').textContent=state.ticket?'Билет зарегистрирован':state.open?'Получение билета':'Тираж начался';
  const btn=el('getTicket');if(btn){btn.disabled=registering||!online;btn.textContent=registering?'Получаем билет…':'Получить билет'}
}
function validResetPhrase(value){return typeof value==='string'&&value.toLocaleLowerCase('ru-RU')==='новый тираж'}
function openResetConfirmation(){
  if(!host||busy||el('resetDialog'))return;
  const dialog=document.createElement('dialog');
  dialog.id='resetDialog';dialog.className='reset-dialog';dialog.setAttribute('aria-labelledby','resetTitle');
  dialog.innerHTML='<h2 id="resetTitle">Начать новый тираж?</h2><p>Все выданные билеты, резервы и выпавшие бочонки будут безвозвратно удалены.</p><label for="resetPhrase">Введите <strong>Новый тираж</strong> для подтверждения</label><input id="resetPhrase" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Новый тираж"><div class="bar reset-actions"><button class="btn secondary" id="resetCancel" type="button">Отмена</button><button class="btn danger" id="resetOK" type="button" disabled>OK</button></div>';
  document.body.appendChild(dialog);
  const input=el('resetPhrase'),ok=el('resetOK');
  input.addEventListener('input',()=>{ok.disabled=!validResetPhrase(input.value)});
  const cancel=()=>{dialog.close();dialog.remove();el('reset')?.focus()};
  el('resetCancel').onclick=cancel;
  dialog.addEventListener('cancel',e=>{e.preventDefault();cancel()});
  ok.onclick=()=>{if(ok.disabled||!validResetPhrase(input.value)||busy)return;const phrase=input.value;cancel();draw('reset',undefined,phrase)};
  dialog.showModal();input.focus();
}
function hostInit(){app.innerHTML='<div class="card dark">'+status()+'</div><div class="hostLayout"><section><div class="card"><div class="rowbetween"><h2>Бочонки</h2><span class="pill" id="count"></span></div><div class="numbers" id="numbers"></div><div class="bar" style="margin-top:14px"><button class="btn secondary" id="undoDraw">Отменить последний</button><button class="btn danger" id="reset">Новый тираж</button></div><p class="notice" id="notice">Нажмите на выпавший номер. Повторное нажатие снимает его.</p></div><div class="card"><h2>Порядок выпадения</h2><div class="drawlist" id="drawlist"></div></div></section><section><div class="card dark" id="hostDraw"></div><div class="card"><h2>Победители</h2><div id="winners"></div><p class="muted">Первое закрытие каждой категории. Если несколько билетов закрылись на одном бочонке, показаны все.</p></div><div class="card"><h2>Ручная проверка</h2><p class="muted">Вставьте скопированный билет игрока. Проверка по выпавшим бочонкам.</p><textarea id="checkInput" placeholder="ЛОТО …"></textarea><button class="btn" id="check" style="margin-top:8px">Проверить билет</button><div id="checkResult"></div></div><div class="card"><h3>Ссылка игрока</h3><button class="btn secondary" id="share">Копировать ссылку</button></div></section></div>';el('undoDraw').onclick=()=>draw('undo');el('reset').onclick=openResetConfirmation;el('share').onclick=async()=>{try{await navigator.clipboard.writeText(playerUrl());el('share').textContent='Ссылка скопирована'}catch{prompt('Ссылка игрока',playerUrl())}};el('check').onclick=checkTicket}
function updateHost(){let d=state.draws;el('ticketInfo').textContent='Участников: '+state.count;el('count').textContent=d.length+'/90';el('hostDraw').innerHTML=lastBall(d);el('drawlist').innerHTML=drawList(d);el('numbers').innerHTML=Array.from({length:90},(_,i)=>'<button class="num '+(d.at(-1)===i+1?'last':d.includes(i+1)?'on':'')+'" data-n="'+(i+1)+'" aria-pressed="'+d.includes(i+1)+'">'+(i+1)+'</button>').join('');el('numbers').querySelectorAll('button').forEach(b=>b.onclick=()=>draw('toggle',Number(b.dataset.n)));el('undoDraw').disabled=!d.length;el('winners').innerHTML=[['row','Строка'],['field','Поле'],['full','Весь билет']].map(([k,label])=>{let a=state.winners[k];return '<div class="win '+(a.length?'active':'')+'"><strong>'+label+'</strong><div class="winner">'+(a.length?a.map(x=>esc(x.label)+(x.field?' · поле '+x.field:'')+(x.row?' · строка '+x.row:'')+' · бочонок '+d[x.at-1]).join('<br>'):'Пока нет победителей')+'</div></div>'}).join('')}
async function draw(action,n,confirmation){if(busy||(action==='reset'&&!validResetPhrase(confirmation)))return;busy=true;try{await api('draw',{action,n,confirmation,rev:state.revision});await refresh();el('notice').textContent='Тираж обновлён.';if(el('checkResult'))el('checkResult').innerHTML=''}catch(e){if(el('notice'))el('notice').textContent=e.message;await refresh()}finally{busy=false}}
async function checkTicket(){if(checking)return;checking=true;let out=el('checkResult');try{let lines=el('checkInput').value.trim().split(/\r?\n/).map(x=>x.trim()).filter(x=>/^\d/.test(x));if(lines.length!==6)throw Error('Нужно шесть строк чисел из скопированного билета.');let g=[lines.slice(0,3),lines.slice(3)].map(f=>f.map(r=>r.split(/\s+/).map(Number)));let a=await api('check',{grid:g}),c=a.check;out.innerHTML='<div class="alert"><strong>'+(a.registered?'Зарегистрированный билет: '+esc(a.name):'Билет не найден среди участников')+'</strong><br>Закрытые строки: '+(c.rows.map(r=>'поле '+r.field+', строка '+r.row).join('; ')||'нет')+'<br>Закрытые поля: '+(c.fields.map(r=>r.field).join(', ')||'нет')+'<br>Весь билет: '+(c.full?'да':'нет')+'</div>'}catch(e){out.innerHTML='<div class="alert">'+esc(e.message)+'</div>'}finally{checking=false}}
let polling=false,pending=false;async function refresh(){if(polling){pending=true;return}polling=true;try{let next=await api(host?'host':'player'),old=state;state=next;online=connection();if(host){if(!old)hostInit();if(!old||old.revision!==next.revision||old.count!==next.count||old.epoch!==next.epoch)updateHost()}else{if(!old||old.epoch!==next.epoch||old.open!==next.open||old.ticket?.id!==next.ticket?.id)playerInit();updatePlayer()}conn()}catch(e){online=false;conn();if(!state)app.innerHTML='<div class="card alert">'+esc(e.message)+'<p>Проверьте ссылку и подключение к интернету.</p></div>'}finally{polling=false;if(pending){pending=false;refresh()}}}
function showError(e){online=false;conn();if(!state)app.innerHTML='<div class="card alert">'+esc(e.message||e)+'</div>'}
async function start(){await connect(()=>{if(!connection()){online=false;conn()}refresh()},showError)}
start().catch(showError);
