/* TIPON Federation Queue — TV display, staff console, setup (v6).
   Bundled QRCode.js renders QR without third-party image services. */
(()=>{'use strict';
const C=window.TIPON_CONFIG||{}, $=id=>document.getElementById(id);
const office=window.office;
$('officeLabel').textContent=office.name+' · '+office.coop+' · '+office.platform;
$('adminBack').hidden=!office.admin;
if(!office.admin){
 const style=document.createElement('style')
 style.textContent='[data-v="setup"],#setup,#addWin,[data-edit-win],[data-delete-win],#staffListHeader p,#adminBack{display:none!important}'
 document.head.appendChild(style)
}
$('exitOffice').onclick=async()=>{
 const r=await fetch('/logout',{method:'POST',headers:{'Content-Type':'application/json','X-Tawag':'1'},body:'{}'})
 if(r.ok)location.replace('/')
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const REQUIRED='federation-v14',PRECHECK_TRANSFER_VERSIONS=new Set(['federation-v13','federation-v14']),COMPATIBLE=new Set(['federation-v7','federation-v8','federation-v9','federation-v10','federation-v11','federation-v12','federation-v13','federation-v14']),DEFAULT='Please keep your queue number until called.',DEFAULT_GUIDE='Hello, mga ka-miyembro! Sa mga bagong dating na wala pang queuing number, i-scan ang QR code na nakikita sa screen. Piliin ang inyong service. Para sa Recruitment, ilagay ang First Name, Last Name, Recruitment Transaction at Position. Pagkatapos, pindutin ang Get Queue Number. Para sa Member Concern, ilagay ang First Name, Last Name at Type of Concern, pagkatapos ay pindutin ang Get Queue Number. Kapag may queue number na, please keep your queue number until called.';
let S={windowCount:0,maxWindowCount:20,windows:{},waiting:[],precheckDone:[],transactions:[],transactionTypes:[],assignments:{},announcement:DEFAULT,queueGuide:DEFAULT_GUIDE,queueGuideCue:'',completed:[],recruiters:{}};
let connectionHealthy=false;
 let seq=0,loading=false,queuedRefresh=false,hasLoaded=false,writePending=0,writeSerial=0,pollTimer=null,refreshFailures=0,activeWindowActions=new Set(),tableSignature={wait:'',precheckDone:'',completed:''},qrUrl='',qrObj=null,initialized=false,last={},page='display',dirty=false,staffSignature='',windowSignature='';
let lastGuideCue=null,guideDirty=false;let armed=localStorage.getItem('tqSound')==='1',audio=null,waitPage=0,precheckDonePage=0,completedPage=0,editWindow=0,editTxCode='',editWindowTxs=[],activeStaffWindow=Number(new URLSearchParams(location.search).get('window'))||0;
let remarksTimer=null,remarksSaveQueue=Promise.resolve(),remarksDraft={ticketId:'',value:''},remarksSaved={ticketId:'',value:''},remarksQueued={ticketId:'',value:''};
let onlineApplications=[],onlineQueueLoading=false,onlineQueueLastLoaded=0,onlineQueueError='';
const tiponFormSaved=new Map(),tiponFormChecks=new Set();
const completedPdfStatus=new Map(),completedPdfSelection=new Set();
let completedFilterDate='',completedFilterTransaction='',pdfStatusRequest='';
let pdfTemplateRevision=0;
let pdfTemplates=[],pdfTemplatesLoadedAt=0,pdfTemplatesLoadPromise=null;
const queueBoards={};
for(const [stage,prefix,emptyText] of [
  ['precheck','precheckQueue','No queues waiting for pre-checking.'],
  ['ready','readyQueue','No pre-checked queues waiting.']
])queueBoards[stage]=window.TiponQueueDisplay.createBoard({
  numbers:$(prefix+'Numbers'),count:$(prefix+'Count'),page:$(prefix+'Page'),rotation:$(prefix+'Rotation'),emptyText
});

let localTvChannel=null,lastLocalTvSeen=0;
try{
 if(typeof BroadcastChannel!=='undefined'){
  localTvChannel=new BroadcastChannel('tipon-tawag-queue-voice-'+office.id);
  localTvChannel.onmessage=event=>{
   const msg=event.data||{};
   if(msg.type==='tv-present'){lastLocalTvSeen=Date.now();return}
   if(msg.type==='tv-probe'&&page==='display'){
     localTvChannel.postMessage({type:'tv-present'});return;
   }
   if(msg.type==='play-instructions'&&page==='display'&&armed&&
      Number.isFinite(Number(msg.sentAt))&&Date.now()-Number(msg.sentAt)<30000){
     speakQueueInstructions(String(msg.text||DEFAULT_GUIDE));
   }
  };
  // Presence only: no personal queue data, images, or document fields cross tabs.
  setInterval(()=>{
   if(page==='display')localTvChannel.postMessage({type:'tv-present'});
  },6000);
  localTvChannel.postMessage({type:'tv-probe'});
 }
}catch{localTvChannel=null}

function url(){return C.backendUrl}
function valid(endpoint){return endpoint===C.backendUrl}
function normalizeAssignment(value){
 if(value===undefined||value===null||value==='')return 'ALL';
 let entries=value;
 if(typeof entries==='string'){
  const raw=entries.trim();
  if(!raw||raw.toUpperCase()==='ALL')return 'ALL';
  if(raw[0]==='['){try{entries=JSON.parse(raw)}catch{entries=raw.split(/[;,|]/)}}
  else entries=raw.split(/[;,|]/);
 }
 if(!Array.isArray(entries))entries=[entries];
 const codes=[...new Set(entries.map(x=>String(x||'').trim().toUpperCase()).filter(Boolean))];
 if(!codes.length||codes.includes('ALL'))return 'ALL';
 return codes.length===1?codes[0]:codes;
}
function assignmentList(value){const normalized=normalizeAssignment(value);return normalized==='ALL'?'ALL':Array.isArray(normalized)?normalized:[normalized]}
function assignmentIncludes(value,code){const list=assignmentList(value);return list==='ALL'||list.includes(String(code||'').toUpperCase())}
function assignmentLabel(value){
 const list=assignmentList(value);
 return list==='ALL'?'Any transaction':list.map(code=>(S.transactions||[]).find(x=>x.code===code)?.name||code).join(', ');
}
function isPrecheckingCode(code){
 const tx=(S.transactions||[]).find(x=>x.code===code);
 return code==='PC'||/pre[\s-]*checking/i.test(tx?.name||'');
}
function isPrecheckingWindow(i){
 const list=assignmentList(S.assignments?.[String(i)]||'ALL');
 return list!=='ALL'&&list.some(isPrecheckingCode);
}
function transferDestinations(source,ticket){
 const allowed=['MC','NH','RH','TR'],original=String(ticket?.transaction||'').toUpperCase(),targets=[];
 for(let i=1;i<=Number(S.windowCount||0);i++){
  if(i===source||isPrecheckingWindow(i))continue;
  const assigned=assignmentList(S.assignments?.[String(i)]||'ALL');
  const matches=allowed.includes(original)&&(assigned==='ALL'||assigned.includes(original));
  const transaction=matches?(S.transactions||[]).find(tx=>tx.code===original)||null:null;
  targets.push({window:i,transaction,available:!win(i),matches});
 }
 return targets;
}
function status(t,k=''){
 const e=$('setupAlert');e.textContent=t;e.className='status '+k;
 if(k==='err'&&page==='staff')staffMessage(t,'err');
}
function staffMessage(t,k='ok'){
 const a=$('staffAlert');if(!a)return;
 a.textContent=t;a.className='status staff-alert '+k;
}
function clearStaffMessage(){const a=$('staffAlert');if(a){a.textContent='';a.className='status staff-alert hide'}}

function view(v){
  if(!office.admin&&v==='setup')v='display';
  if(!['display','staff','setup'].includes(v))v='display';
  const previous=page;
  page=v;
  // URL and session state both preserve the active tab after F5/Ctrl+R.
  try{
    sessionStorage.setItem('tqLastView',v);
    const locationUrl=new URL(window.location.href);
    if(v==='display')locationUrl.searchParams.delete('view');
    else locationUrl.searchParams.set('view',v);
    history.replaceState(history.state,'',locationUrl.pathname+locationUrl.search+locationUrl.hash);
  }catch(e){/* Browser storage may be disabled; current tab still works. */}
  ['display','staff','setup'].forEach(x=>$(x).classList.toggle('hide',x!==v));
  document.querySelectorAll('[data-v]').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
  $('fullscreen').classList.toggle('hide',v!=='display');
  if(v==='display')renderWaitingBoards();
  if(v==='setup')setupTables();
  if(previous!==v&&hasLoaded)void refresh(true);
}
function error(e){let t=String(e?.message||e||'Unknown error');
 if(t.includes('Unknown action'))t='MySQL service needs a backend update. Check the Code.gs deployment in Setup.';
 if(t.includes('timed out'))t='The queue server did not confirm in time. Rechecking the latest queue status; do not repeat the action until the result is visible.';
 status(t,'err'); /* Never redirect staff away from the active service window. */
}
document.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>view(b.dataset.v));
async function jp(action,params={}){
 const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Tawag':'1'},body:JSON.stringify({...params,action,office:office.id}),signal:AbortSignal.timeout(30000)})
 if(response.status===401){location.replace('/');throw Error('Session expired.')}
 if(response.status===429)throw Error('Please wait a moment before retrying.')
 return response.json()
}
function ready(){if(connectionHealthy&&COMPATIBLE.has(S.version))return true;error(Error('MySQL service is disconnected or outdated. Restore connectivity before changing queues.'));return false}
function joinURL(){
 const u=new URL('join.html',C.pagesUrl||location.href);u.searchParams.set('office',office.id);
 // Prefer the short, stable public QR URL. Preserve an explicitly changed
 // backend URL only when it differs from the published site configuration.
 // The QR renderer below falls back to Q/M for long URLs that overflow at H.
 const configured=url();
 if(valid(configured)&&configured!==String(C.backendUrl||''))u.searchParams.set('api',configured);
 return u.href;
}
function qr(){
 const link=joinURL(),holder=$('qr'),setupLink=$('getQueueSetup');
 setupLink.href=link;
 if(link===qrUrl&&holder.querySelector('canvas,img,svg,table'))return;
 qrUrl='';
 holder.replaceChildren();
 if(typeof QRCode==='undefined'){
   const a=document.createElement('a');a.href=link;a.textContent='Open Get Queue Page';holder.appendChild(a);
   status('QR generator was not loaded. Reload this page to restore the QR code.','err');
   return;
 }
 let lastError=null;
 const errorCorrection=[
   QRCode.CorrectLevel.H,
   QRCode.CorrectLevel.Q,
   QRCode.CorrectLevel.M
 ];
 for(const correctionLevel of errorCorrection){
   try{
     holder.replaceChildren();
     qrObj=new QRCode(holder,{
       text:link,width:640,height:640,colorDark:'#102f45',colorLight:'#ffffff',
       correctLevel:correctionLevel
     });
     if(!holder.querySelector('canvas,img,svg,table'))
       throw Error('QR renderer produced no image');
     qrUrl=link;
     return;
   }catch(err){lastError=err;holder.replaceChildren()}
 }
 const fallback=document.createElement('a');
 fallback.href=link;fallback.textContent='Open Get Queue Page';holder.appendChild(fallback);
 status('QR generation failed: '+String(lastError?.message||'Unknown error'),'err');
}
function win(i){return S.windows?.[String(i)]||null}
function renderWaitingBoards(){
  if(page!=='display')return;
  const groups=window.TiponQueueDisplay.splitWaitingQueues(S),now=Date.now();
  queueBoards.precheck.update(groups.precheck,now);
  queueBoards.ready.update(groups.ready,now);
}
function tv(){
  const count=Number(S.windowCount||0),indexes=Array.from({length:count},(_,i)=>i+1);
  $('wins').style.setProperty('--window-count',String(Math.max(1,Math.min(count,5))));
  const signature=JSON.stringify({windows:S.windows,count});
  if(signature!==windowSignature){
    windowSignature=signature;
    $('wins').innerHTML=indexes.map(i=>{const t=win(i);
      return '<div class="window '+(t?'window-serving':'window-empty')+'"><span class="window-label">WINDOW '+i+'</span>'+
       (t?'<div class="queue-no" style="--queue-font:'+Math.min(22,140/Math.max(1,String(t.queueNo).length))+'cqw">'+esc(t.queueNo)+'</div><strong>'+esc(t.name)+'</strong><small>'+esc(t.transactionName)+'</small>':
       '<div class="queue-no idle">—</div><small>READY FOR NEXT</small>')+'</div>'
    }).join('');
  }
  renderWaitingBoards();
  const announcement=String(S.announcement||DEFAULT);
  const ticker=$('ann');
  if(ticker.textContent!==announcement){
    ticker.textContent=announcement;
    ticker.style.animationDuration=Math.max(18,announcement.length*.23)+'s';
    ticker.classList.remove('announcement-ticker');
    void ticker.offsetWidth;
    ticker.classList.add('announcement-ticker');
  }
  const cue=String(S.queueGuideCue||'');
  if(lastGuideCue===null)lastGuideCue=cue;
  else if(cue&&cue!==lastGuideCue&&page==='display'){
    lastGuideCue=cue;
    const commandTime=Number(cue.split('-')[0]);
    if(armed&&Number.isFinite(commandTime)&&Date.now()-commandTime<120000)
      speakQueueInstructions(String(S.queueGuide||DEFAULT_GUIDE));
  }
  if(initialized){
    for(const i of indexes){const t=win(i),key=t?t.ticketId+'|'+t.calledAt:'';
      if(key&&key!==last[i]&&page==='display')announce(t,i);
      last[i]=key;
    }
  }else if(COMPATIBLE.has(S.version)){
    indexes.forEach(i=>{const t=win(i);last[i]=t?t.ticketId+'|'+t.calledAt:''});initialized=true;
  }
}
function announceEditor(){const e=$('announcementInput');if(!dirty&&document.activeElement!==e)e.value=S.announcement||DEFAULT;$('announcementCount').textContent=e.value.length.toLocaleString('en-US')+' / 2,500 characters'}
function currentQueueGuide(){
 if(S.queueGuideSupported===true)return String(S.queueGuide||DEFAULT_GUIDE);
 try{return String(localStorage.getItem('tqQueueGuideLocalDraft')||S.queueGuide||DEFAULT_GUIDE)}
 catch{return String(S.queueGuide||DEFAULT_GUIDE)}
}
function guideEditor(){
 if(!guideDirty&&document.activeElement!==$('guideText'))$('guideText').value=currentQueueGuide();
}
function metrics(){
  $('metricWindows').textContent=connectionHealthy?String(S.windowCount||0):'—';
  $('metricWait').textContent=connectionHealthy?String((S.waiting||[]).length):'—';
  $('metricServing').textContent=connectionHealthy?String(Array.from({length:Number(S.windowCount||0)},(_,i)=>win(i+1)).filter(Boolean).length):'—';
}
function updateStaffWindowRoute(value){
 try{
  const next=new URL(window.location.href);
  if(value)next.searchParams.set('window',String(value));else next.searchParams.delete('window');
  history.replaceState(history.state,'',next.pathname+next.search+next.hash);
 }catch{}
}
function openStaffWindow(i){
 activeStaffWindow=Number(i)||0;updateStaffWindowRoute(activeStaffWindow);
 $('windowEditor').classList.add('hide');$('editWindowTxMenu').classList.add('hide');editWindow=0;
 waitPage=0;precheckDonePage=0;completedPage=0;tableSignature={wait:'',precheckDone:'',completed:''};staffSignature='';
 staff();queueTables();window.scrollTo({top:0,behavior:'smooth'});
}
function onlineQueueDate(value,withTime=false){
  if(!value)return '—';
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return String(value);
  const options=withTime?{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'}:{dateStyle:'medium',timeZone:'Asia/Manila'};
  return new Intl.DateTimeFormat('en-PH',options).format(date);
}
function onlineQueueStage(value){
  return value==='Queued'?'Waiting for office check-in':value==='Arrived'?'Arrived at office':value==='Ready to book'?'Ready to book':value||'—';
}
function renderOnlineQueueRows(){
  const body=$('onlineQueueBody'),count=$('onlineQueueShowing'),statusNode=$('onlineStaffStatus');
  if(!body)return;
  const rows=(Array.isArray(onlineApplications)?onlineApplications:[]).filter(row=>!row.onsiteDone&&!['Deleted','Completed'].includes(row.stage));
  body.innerHTML=rows.length?rows.map(row=>{
    const files=Array.isArray(row.files)?row.files:[];
    const rawAppointment=String(row.appointment||'');
    const appointment=rawAppointment?onlineQueueDate(rawAppointment.length===16?rawAppointment+':00+08:00':rawAppointment,rawAppointment.length>10):'—';
    return '<tr><td>'+esc(onlineQueueDate(row.date,true))+'</td><td><b>'+esc(row.number||'—')+'</b></td><td><b>'+esc(row.name||'—')+'</b></td><td>'+esc(row.transaction==='NH'?'New Hire':row.transaction==='RH'?'Rehire':row.transaction||'—')+'</td><td>'+esc(onlineQueueStage(row.stage))+'</td><td><div class="online-queue-actions"><button class="btn sm ghost" type="button" data-online-view="'+esc(row.id)+'">View</button><span class="small-muted">'+files.length+' file(s)</span></div></td></tr>';
  }).join(''):'<tr><td colspan="6" class="empty">No online applicants waiting to check in.</td></tr>';
  if(count)count.textContent='Showing '+(rows.length?1:0)+'–'+rows.length+' of '+rows.length;
  if(statusNode){
    if(onlineQueueError)statusNode.textContent='Online Queue connection issue: '+onlineQueueError;
    else if(onlineQueueLoading)statusNode.textContent='Refreshing Online Queue…';
    else statusNode.textContent='Live application list • Last synced '+new Date(onlineQueueLastLoaded||Date.now()).toLocaleTimeString('en-PH',{timeZone:'Asia/Manila'});
  }
}
async function refreshOnlineQueue(force=false){
  if(page!=='staff'||onlineQueueLoading)return;
  if(!force&&Date.now()-onlineQueueLastLoaded<4500)return;
  if(typeof window.onlineRequest!=='function'){
    onlineQueueError='The GitHub Online Queue bridge has not loaded. Reload this page.';
    renderOnlineQueueRows();return;
  }
  onlineQueueLoading=true;onlineQueueError='';renderOnlineQueueRows();
  try{
    const result=await window.onlineRequest('list',{});
    if(!Array.isArray(result))throw Error('The Online Queue service returned an invalid applicant list.');
    onlineApplications=result;
    onlineQueueLastLoaded=Date.now();
  }catch(error){
    onlineQueueError=String(error?.message||error||'Unable to load applicants.');
  }finally{
    onlineQueueLoading=false;renderOnlineQueueRows();
  }
}
function onlineQueueCard(){
  const card=$('queueOnlineCard'),link=$('onlineStaffLink');
  if(!card)return;
  card.classList.toggle('hide',page!=='staff');
  const endpoint=C.onlineBackendUrl;
  const applicantButton=$('onlineGetQueueSetup');
  if(applicantButton){
    applicantButton.disabled=!endpoint;
    if(endpoint)applicantButton.onclick=()=>{
      const applicantUrl=new URL('online.html',C.pagesUrl||location.href);
      window.open(applicantUrl.href,'_blank','noopener');
    };
  }
  if(link){
    const fullUrl=new URL('online-staff.html',C.pagesUrl||location.href);
    link.href=fullUrl.href;link.hidden=false;
  }
  renderOnlineQueueRows();
  if(page==='staff'&&!onlineQueueLoading&&Date.now()-onlineQueueLastLoaded>4500)void refreshOnlineQueue();
}
function staff(){
  const n=Number(S.windowCount||0);
  if(hasLoaded&&activeStaffWindow>n){activeStaffWindow=0;updateStaffWindowRoute(0)}
  const isOpen=activeStaffWindow>0;
  const signature=JSON.stringify({isOpen,activeStaffWindow,n,max:S.maxWindowCount,version:S.version,windows:S.windows,tx:S.transactions,assignments:S.assignments,waiting:S.waiting,recruiters:S.recruiters,connectionHealthy,actions:[...activeWindowActions]});
  $('wc').textContent=n+' WINDOWS';
  $('addWin').disabled=!COMPATIBLE.has(S.version)||n>=Number(S.maxWindowCount||20);
  $('staffMetrics').classList.toggle('hide',isOpen);
  $('staffListHeader').classList.toggle('hide',isOpen);
  $('windowConsoleHeader').classList.toggle('hide',!isOpen);
  $('queuePrecheckDoneCard').classList.remove('hide');
  $('queueWaitingCard').classList.remove('hide');
  $('queueCompletedCard').classList.remove('hide');
  $('staffPageHint').textContent=isOpen?'Window '+activeStaffWindow+' console. Queue history is shared across all service windows.':'Select Open to manage a service window. All queues are listed below.';
  $('waitingQueueDescription').textContent='Applicants and members waiting across all service windows.';
  $('precheckDoneDescription').textContent='Applicants and members checked at Pre Checking who are waiting for an available service window.';
  $('completedQueueDescription').textContent='Completed transactions across all service windows, newest first.';
  if(signature===staffSignature)return;
  staffSignature=signature;
  if(!isOpen){
    const windows=S.windows||{},recruiters=S.recruiters||{};
    const canDeleteWindow=i=>!Object.entries(windows).some(([number,ticket])=>Boolean(ticket)&&Number(number)>=i);
    const rows=Array.from({length:n},(_,idx)=>{
      const i=idx+1,t=windows[String(i)]||null,assigned=assignmentLabel(S.assignments?.[String(i)]||'ALL'),recruiter=recruiters[String(i)]||'—',canDelete=canDeleteWindow(i);
      return '<tr><td><b>Window '+i+'</b></td><td>'+esc(assigned)+'</td><td>'+esc(recruiter)+'</td><td>'+(t?'Serving '+esc(t.queueNo):'Available')+'</td><td class="actions-cell staff-window-actions">'+
        '<button class="btn sm primary" data-open-window="'+i+'" type="button">Open</button>'+
        '<button class="btn sm" data-edit-win="'+i+'" type="button"'+(!COMPATIBLE.has(S.version)?' disabled':'')+'>Edit</button>'+
        '<button class="btn sm danger" data-delete-win="'+i+'" type="button"'+(!COMPATIBLE.has(S.version)||!canDelete||n<=1?' disabled':'')+' title="'+(!canDelete?'Complete this or later active windows first':'Delete window immediately')+'">Delete</button></td></tr>';
    }).join('');
    $('staffWins').innerHTML='<div class="table-wrap"><table><thead><tr><th>Window</th><th>Assigned transaction</th><th>Recruiter</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+(
      rows||'<tr><td colspan="5" class="empty">'+(connectionHealthy?'No windows available. Add a window in Staff Console.':'Waiting for saved service windows from MySQL service.')+'</td></tr>'
    )+'</tbody></table></div>';
    document.querySelectorAll('[data-open-window]').forEach(button=>button.onclick=()=>openStaffWindow(button.dataset.openWindow));
    document.querySelectorAll('[data-edit-win]').forEach(button=>button.onclick=()=>openWindowEditor(Number(button.dataset.editWin)));
    document.querySelectorAll('[data-delete-win]').forEach(button=>button.onclick=async()=>{
      if(button.disabled)return;
      button.disabled=true;button.textContent='Deleting…';
      const result=await operate('deleteWindow',{window:Number(button.dataset.deleteWin)});
      if(!result){staffSignature='';staff()}
    });
    return;
  }
  const i=activeStaffWindow,t=win(i),selected=S.assignments?.[String(i)]||'ALL',
    txName=assignmentLabel(selected),recruiter=S.recruiters?.[String(i)]||'Unassigned',prechecking=isPrecheckingWindow(i),hasPrechecking=Object.keys(S.assignments||{}).some(window=>isPrecheckingWindow(Number(window)));
  const canCallNext=prechecking
    ? (S.waiting||[]).some(ticket=>['MC','NH','RH','TR'].includes(String(ticket.transaction||'').toUpperCase()))
    : hasPrechecking
      ? (S.precheckDone||[]).some(ticket=>assignmentIncludes(selected,ticket.transaction))
      : (S.waiting||[]).some(ticket=>assignmentIncludes(selected,ticket.transaction));
  const callNextDisabled=Boolean(t)||!connectionHealthy||!canCallNext||activeWindowActions.has(String(i));
  const callNextTitle=!canCallNext?(prechecking?'No unchecked queue is waiting.':hasPrechecking?'No matching Done Pre-check queue is waiting.':'No matching queue is waiting.'):'';
  const activeTicketId=String(t?.ticketId||'');
  if(remarksDraft.ticketId!==activeTicketId){
    remarksDraft={ticketId:activeTicketId,value:String(t?.remarks||'')};
    remarksSaved={ticketId:activeTicketId,value:String(t?.remarks||'')};
    remarksQueued={ticketId:'',value:''};
  }else if(t&&!remarksQueued.ticketId&&!remarksTimer&&remarksDraft.value===String(t.remarks||'')){
    remarksSaved={ticketId:activeTicketId,value:String(t.remarks||'')};
  }
  const remarksValue=t&&remarksDraft.ticketId===activeTicketId?remarksDraft.value:String(t?.remarks||'');
  const remarksStatus=remarksValue===String(t?.remarks||'')?'Saved':'Unsaved';
  const destinations=prechecking?transferDestinations(i,t):[];
  const transferButtons=destinations.map(destination=>{
    const transaction=destination.transaction,sourceBusy=activeWindowActions.has(String(i)),targetBusy=activeWindowActions.has(String(destination.window));
    const ready=Boolean(t&&destination.available&&transaction),disabled=!ready||!connectionHealthy||!PRECHECK_TRANSFER_VERSIONS.has(S.version)||sourceBusy||targetBusy;
    const title=!t?'Call a queue in Pre Checking first.':!transaction?'This window is not assigned to the transaction for this queue number.':!destination.available?'This window is currently serving a ticket.':'Transfer the checked ticket to this window.';
    return '<button class="btn '+(ready?'success window-available':'primary window-busy')+' precheck-window-button" data-transfer-from="'+i+'" data-transfer-target="'+destination.window+'" data-transfer-code="'+esc(transaction?.code||'')+'" type="button"'+(disabled?' disabled':'')+' title="'+esc(title)+'"><b>Window '+destination.window+'</b></button>';
  }).join('');
  const transferHint=!t?'Call a queue to enable the destination window buttons.':!PRECHECK_TRANSFER_VERSIONS.has(S.version)?'Deploy Federation v13 MySQL service to enable transfers.':destinations.some(x=>x.available&&x.transaction)?'Choose an idle window button to transfer the checked ticket.':'No available window is assigned to this queue transaction. Use Done Pre-check to wait, or Complete to close this queue.';
  const transferPanel=prechecking?'<div class="precheck-transfer"><b class="transfer-title">Transfer to window</b><div class="precheck-window-buttons">'+(transferButtons||'<small class="transfer-hint">Add a service window to create a destination button.</small>')+'</div><small class="transfer-hint">'+esc(transferHint)+'</small></div>':'';
  const remarksPanel='<label class="field window-remarks" for="windowRemarks"><span class="remarks-head"><b>Remarks</b><small id="remarksStatus">'+esc(remarksStatus)+'</small></span><textarea id="windowRemarks" maxlength="500" rows="3" placeholder="Add remarks for this applicant or member."'+(!t||!connectionHealthy?' disabled':'')+'>'+esc(remarksValue)+'</textarea></label>';
  const hasAvailableDestination=destinations.some(destination=>destination.available&&destination.transaction);
  const donePrecheckDisabled=!t||hasAvailableDestination||!connectionHealthy||!PRECHECK_TRANSFER_VERSIONS.has(S.version)||activeWindowActions.has(String(i));
  const donePrecheckTitle=!t?'Call a queue in Pre Checking first.':hasAvailableDestination?'A destination window is available. Transfer the ticket directly.':!connectionHealthy?'Connect to MySQL service to update the queue.':!PRECHECK_TRANSFER_VERSIONS.has(S.version)?'Deploy Federation v13 MySQL service.':'Save this checked ticket to Done Pre-check until a matching window becomes available.';
  const completePrecheckDisabled=!t||!connectionHealthy||S.version!==REQUIRED||activeWindowActions.has(String(i));
  const completePrecheckTitle=!t?'Call a queue in Pre Checking first.':!connectionHealthy?'Connect to MySQL service to update the queue.':S.version!==REQUIRED?'Deploy Federation v14 MySQL service to enable direct completion.':'Complete the queue directly from Pre Checking without transferring it to another window.';
  ensureTiponFormStatus(i,t);
  const tiponVisible=!prechecking&&tiponAssignedWindow(selected),tiponEnabled=Boolean(t&&tiponEligibleTransaction(t)&&connectionHealthy&&!activeWindowActions.has(String(i)));
  const tiponState=t&&tiponEligibleTransaction(t)?(tiponFormSaved.get(String(t.ticketId))||'checking'):'saved';
  const completeDisabled=!t||!connectionHealthy||activeWindowActions.has(String(i))||(tiponEligibleTransaction(t)&&tiponState!=='saved');
  const completeTitle=!t?'Call a queue first.':!connectionHealthy?'Connect to MySQL service to update the queue.':tiponEligibleTransaction(t)&&tiponState==='checking'?'Checking whether the Tipon Form has been saved.':tiponEligibleTransaction(t)&&tiponState!=='saved'?'Save the Tipon Form, including the applicant photo and signature, first.':'Complete this transaction.';
  const tiponButton=tiponVisible?'<button class="btn ghost" data-action="tiponForm" data-win="'+i+'" type="button"'+(tiponEnabled?'':' disabled')+' title="'+esc(tiponEnabled?'Open the Tipon applicant information form.':!t?'Call a New Hire, Rehire, or Transfer queue first.':'Available for New Hire, Rehire, and Transfer tickets only.')+'">Tipon Form</button>':'';
  $('staffWins').innerHTML='<div class="window-grid"><div class="window-card"><div class="split"><h3>Window '+i+'</h3><span class="pill">'+esc(txName)+'</span></div>'+
    '<div class="current">'+(t?'<b class="current-no">'+esc(t.queueNo)+'</b><strong>'+esc(t.name)+'</strong><small>'+esc(t.transactionName)+'</small>':'<small class="muted">No active applicant or member</small>')+'</div>'+
    '<p class="recruiter-label"><b>Recruiter:</b> '+esc(recruiter)+'</p>'+
    '<div class="window-actions '+(prechecking?'prechecking':'standard')+'"><button class="btn primary" data-action="call" data-win="'+i+'" type="button"'+(callNextDisabled?' disabled':'')+(callNextTitle?' title="'+esc(callNextTitle)+'"':'')+'>Call Next</button>'+
    '<button class="btn ghost" data-action="recall" data-win="'+i+'" type="button"'+(!t||!connectionHealthy?' disabled':'')+'>Recall</button>'+
    (prechecking?'<button class="btn success" data-action="donePrecheck" data-win="'+i+'" type="button"'+(donePrecheckDisabled?' disabled':'')+' title="'+esc(donePrecheckTitle)+'">Done Pre-check</button><button class="btn success" data-action="completePrecheck" data-win="'+i+'" type="button"'+(completePrecheckDisabled?' disabled':'')+' title="'+esc(completePrecheckTitle)+'">Complete</button>':'<button class="btn success" data-action="complete" data-win="'+i+'" type="button"'+(completeDisabled?' disabled':'')+' title="'+esc(completeTitle)+'">Complete</button>')+tiponButton+'</div>'+
    (prechecking?transferPanel+remarksPanel:remarksPanel)+'</div></div>';
  document.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>queueAction(button.dataset.action,+button.dataset.win));
  const remarksInput=$('windowRemarks');
  if(remarksInput){
    remarksInput.oninput=()=>{
      const value=remarksInput.value.slice(0,500),ticketId=String(t?.ticketId||'');
      remarksDraft={ticketId,value};
      const status=$('remarksStatus');if(status)status.textContent='Unsaved';
      if(remarksTimer)clearTimeout(remarksTimer);
      if(ticketId)remarksTimer=setTimeout(()=>{remarksTimer=null;void queueRemarksSave(i,ticketId,value)},650);
    };
    remarksInput.onblur=()=>{
      if(remarksTimer)clearTimeout(remarksTimer);
      remarksTimer=null;
      const ticketId=String(t?.ticketId||'');
      if(ticketId)void queueRemarksSave(i,ticketId,remarksInput.value);
    };
  }
  document.querySelectorAll('[data-transfer-target]').forEach(button=>button.onclick=()=>{
    const source=Number(button.dataset.transferFrom),target=Number(button.dataset.transferTarget),transaction=button.dataset.transferCode;
    if(source&&target&&transaction)void transferTicket(source,target,transaction);
  });
}
function dateDisplay(x){
  const raw=String(x.date||x.createdAt||'').slice(0,10);
  const parts=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return parts?parts[2]+'/'+parts[3]+'/'+parts[1]:raw||'—';
}
function queueTables(){
  if(page!=='staff')return;
  const make=(list,page,key,bodyId)=>{
    const size=10,count=list.length,lastPage=Math.max(0,Math.ceil(count/size)-1),p=Math.max(0,Math.min(page,lastPage)),rows=list.slice(p*size,p*size+size);
    const signature=JSON.stringify({rows:list,page:p,count});
    if(tableSignature[key]===signature)return p;
    tableSignature[key]=signature;
    const label=key==='wait'?'wait':key==='done'?'precheckDone':'completed';
    const cells=rows.map(x=>{
      const base='<td>'+esc(dateDisplay(x))+'</td><td><b>'+esc(x.queueNo)+'</b></td><td>'+esc(x.name)+'</td><td>'+esc(x.transactionName)+'</td><td>'+esc(x.position)+'</td>';
      const pdf=completedPdfStatus.get(String(x.ticketId))||{status:isPdfEligible(x)?'Checking…':'Not eligible',available:false};
      const selectable=key==='completed'&&isPdfEligible(x)&&pdf.available;
      const extra=key==='done'?'<td>'+esc(x.precheckedBy||'—')+'</td>':
        key==='completed'?'<td>'+esc(x.precheckedBy||'—')+'</td><td>'+esc(x.recruiter||'—')+'</td><td class="completed-remarks">'+esc(x.remarks||'—')+'</td><td><button type="button" class="btn sm ghost" data-doc-upload="'+esc(x.ticketId)+'">Upload</button></td><td class="pdf-select-cell"><input type="checkbox" data-pdf-select value="'+esc(x.ticketId)+'" aria-label="Select '+esc(x.queueNo)+' for PDF"'+(selectable?'':' disabled')+(completedPdfSelection.has(String(x.ticketId))?' checked':'')+'></td><td>'+(pdf.url?'<a href="'+esc(pdf.url)+'" target="_blank" rel="noopener">Generated</a>':esc(pdf.status))+'</td>':'';
      return '<tr>'+base+extra+'</tr>';
    }).join('');
    const columns=key==='completed'?11:key==='done'?6:5;
    const emptyText=key==='wait'?'waiting':key==='done'?'done Pre-check':'completed';
    $(bodyId).innerHTML=rows.length?cells:'<tr><td colspan="'+columns+'" class="empty">No '+emptyText+' applicants or members.</td></tr>';
    $(label+'Showing').textContent='Showing '+(count?p*size+1:0)+'–'+Math.min((p+1)*size,count)+' of '+count;
    $(label+'Page').textContent='Page '+(p+1)+' of '+(lastPage+1);
    $(label+'Prev').disabled=p===0;$(label+'Next').disabled=p===lastPage;return p;
  };
  waitPage=make(S.waiting||[],waitPage,'wait','wt');
  precheckDonePage=make(S.precheckDone||[],precheckDonePage,'done','precheckDoneBody');
  const allCompleted=S.completed||[];
  const filtered=allCompleted.filter(ticket=>(!completedFilterDate||String(ticket.date||ticket.createdAt||'').slice(0,10)===completedFilterDate)&&(!completedFilterTransaction||String(ticket.transaction||'').toUpperCase()===completedFilterTransaction));
  completedPage=make(filtered,completedPage,'completed','ct');
  requestCompletedPdfStatuses(filtered);
  bindCompletedPdfControls(filtered);
}
function filteredCompleted(){return(S.completed||[]).filter(ticket=>(!completedFilterDate||String(ticket.date||ticket.createdAt||'').slice(0,10)===completedFilterDate)&&(!completedFilterTransaction||String(ticket.transaction||'').toUpperCase()===completedFilterTransaction))}
function isPdfEligible(ticket){return ['NH','RH'].includes(String(ticket?.transaction||'').toUpperCase())&&new RegExp('^(?:OL)?'+String(ticket.transaction).toUpperCase()+'[-_]').test(String(ticket?.queueNo||''))}
async function requestCompletedPdfStatuses(tickets){
 const eligible=tickets.filter(isPdfEligible),signature=JSON.stringify(eligible.map(ticket=>ticket.ticketId));
 if(!eligible.length||signature===pdfStatusRequest||typeof window.onlineRequest!=='function')return;
 pdfStatusRequest=signature;
 try{const result=await window.onlineRequest('getPdfStatuses',{tickets:eligible.map(ticket=>({ticketId:ticket.ticketId,queueNo:ticket.queueNo,transaction:ticket.transaction}))});
  Object.entries(result||{}).forEach(([id,value])=>completedPdfStatus.set(id,value));
  tableSignature.completed='';queueTables();
 }catch(error){pdfStatusRequest='';const status=$('completedPdfStatus');if(status)status.textContent='PDF status could not be refreshed: '+String(error?.message||error)}
}
function bindCompletedPdfControls(filtered){
 const all=$('completedSelectAll'),generate=$('generateCompletedPdfs');if(!all||!generate)return;
 const eligible=filtered.filter(ticket=>isPdfEligible(ticket)&&completedPdfStatus.get(String(ticket.ticketId))?.available);
 all.checked=Boolean(eligible.length&&eligible.every(ticket=>completedPdfSelection.has(String(ticket.ticketId))));
 all.disabled=!eligible.length;
 generate.disabled=!completedPdfSelection.size||!connectionHealthy;
 all.onchange=()=>{eligible.forEach(ticket=>all.checked?completedPdfSelection.add(String(ticket.ticketId)):completedPdfSelection.delete(String(ticket.ticketId)));tableSignature.completed='';queueTables()};
 generate.onclick=async()=>{
  const tickets=(S.completed||[]).filter(ticket=>completedPdfSelection.has(String(ticket.ticketId)));
  if(!tickets.length)return;
  generate.disabled=true;generate.textContent='Generating…';$('completedPdfStatus').textContent='Generating PDFs in Google Drive…';
  try{const result=await window.onlineRequest('generatePdfs',{tickets:tickets.map(ticket=>({ticketId:ticket.ticketId,queueNo:ticket.queueNo,transaction:ticket.transaction}))});
   (result?.generated||[]).forEach(item=>{completedPdfStatus.set(item.ticketId,{status:'Generated',url:item.url,available:false});completedPdfSelection.delete(item.ticketId)});
   $('completedPdfStatus').textContent=(result?.generated||[]).length+' PDF(s) generated and saved to Google Drive.';tableSignature.completed='';queueTables();
  }catch(error){$('completedPdfStatus').textContent=String(error?.message||error||'PDF generation failed.');}
  finally{generate.textContent='Generate PDF';generate.disabled=!completedPdfSelection.size||!connectionHealthy}
 };
}
function setupTables(){
  const connected=Boolean(S.version),writable=COMPATIBLE.has(S.version);
  const list=(Array.isArray(S.transactionTypes)&&S.transactionTypes.length?S.transactionTypes:Array.isArray(S.transactions)?S.transactions:[]).filter(x=>x.active!==false);
  $('addTx').disabled=!writable;
  $('openAddTx').disabled=!writable;
  if(page==='setup'){
    if(Date.now()-pdfTemplatesLoadedAt>60000)void loadPdfTemplates();
    bindPdfTemplateControls();
  }
  $('setupTx').innerHTML=list.length?list.map(x=>{
    return '<tr><td><b>'+esc(x.code)+'</b></td><td>'+esc(x.name)+'</td><td>Active</td><td class="actions-cell">'+
      '<button class="btn sm" type="button" data-edit-tx="'+esc(x.code)+'"'+(!writable?' disabled':'')+'>Edit</button>'+
      '<button class="btn sm danger" type="button" data-delete-tx="'+esc(x.code)+'"'+(!writable?' disabled':'')+'>Delete</button></td></tr>';
  }).join(''):'<tr><td colspan="4" class="empty">'+(connected?'No active transaction types. Add one above.':'Waiting for saved transaction types from MySQL service.')+'</td></tr>';
  document.querySelectorAll('[data-edit-tx]').forEach(b=>b.onclick=()=>openTxEditor(b.dataset.editTx));
  document.querySelectorAll('[data-delete-tx]').forEach(b=>b.onclick=async()=>{
    if(b.disabled)return;
    const code=b.dataset.deleteTx;
    b.disabled=true;b.textContent='Deleting…';
    // Backend uses a history-safe soft delete; the inactive row disappears from Setup.
    const result=await operate('deleteTx',{code},()=>{
      S.transactionTypes=(S.transactionTypes||[]).filter(t=>t.code!==code);
      S.transactions=(S.transactions||[]).filter(t=>t.code!==code);
      for(const k of Object.keys(S.assignments||{}))if(S.assignments[k]===code)S.assignments[k]='ALL';
      if(editTxCode===code){$('txEditor').classList.add('hide');editTxCode=''}
      staffSignature='';render();
    });
    if(!result)setupTables();
    else status('Transaction '+code+' removed from active services. Previous queue records remain preserved.','ok');
  });
}
async function loadPdfTemplates(force=false){
 if(typeof window.onlineRequest!=='function')return;
 if(!force&&Date.now()-pdfTemplatesLoadedAt<60000)return;
 if(pdfTemplatesLoadPromise)return pdfTemplatesLoadPromise;
 const revision=pdfTemplateRevision;
 const host=$('pdfTemplateRows');if(host&&!pdfTemplates.length)host.innerHTML='<tr><td colspan="4" class="empty">Loading PDF templates…</td></tr>';
 pdfTemplatesLoadPromise=(async()=>{
  try{const templates=await window.onlineRequest('listPdfTemplates',{});if(revision!==pdfTemplateRevision)return;pdfTemplates=templates;pdfTemplatesLoadedAt=Date.now();renderPdfTemplates();$('pdfTemplateSetupStatus').textContent=''}
  catch(error){if(revision!==pdfTemplateRevision)return;if(host&&!pdfTemplates.length){host.innerHTML='<tr><td colspan="4"><button type="button" class="btn sm">Retry loading templates</button></td></tr>';host.querySelector('button').onclick=()=>loadPdfTemplates(true)}const status=$('pdfTemplateSetupStatus');if(status)status.textContent='Unable to load templates: '+String(error?.message||error)}
  finally{pdfTemplatesLoadPromise=null}
 })();
 return pdfTemplatesLoadPromise;
}
function renderPdfTemplates(){
 const host=$('pdfTemplateRows');if(!host)return;
 host.innerHTML=pdfTemplates.length?pdfTemplates.map(item=>'<tr><td><b>'+esc(item.code)+'</b></td><td>'+esc(item.namingConvention||'—')+'</td><td>'+esc(item.name)+'</td><td><button class="btn sm danger" type="button" data-pdf-delete="'+esc(item.code)+'" data-file-id="'+esc(item.fileId||'')+'">Delete</button></td></tr>').join(''):'<tr><td colspan="4" class="empty">No Word template configured.</td></tr>';
 host.querySelectorAll('[data-pdf-delete]').forEach(button=>button.onclick=async()=>{
  button.disabled=true;button.textContent='Updating…';
  try{await window.onlineRequest('deletePdfTemplate',{code:button.dataset.pdfDelete,fileId:button.dataset.fileId});pdfTemplateRevision++;pdfTemplates=pdfTemplates.filter(item=>item.code!==button.dataset.pdfDelete);pdfTemplatesLoadedAt=Date.now();renderPdfTemplates();$('pdfTemplateSetupStatus').textContent='Template deleted.'}
  catch(error){button.disabled=false;button.textContent='Delete';$('pdfTemplateSetupStatus').textContent=String(error?.message||error)}
 });
}
function bindPdfTemplateControls(){
 const save=$('savePdfTemplate');if(!save||save.dataset.bound)return;save.dataset.bound='1';
 save.onclick=async()=>{
  const file=$('pdfTemplateFile').files?.[0],code=$('pdfTemplateCode').value.trim(),namingConvention=$('pdfTemplateNaming').value.trim();
  if(!code||!namingConvention||!file){ $('pdfTemplateSetupStatus').textContent='Enter the pre-employment requirements and naming convention, then choose a Word template.';return }
  save.disabled=true;save.textContent='Adding…';$('pdfTemplateSetupStatus').textContent='Uploading and preparing the Word template…';
  try{
   const payload={code,namingConvention,templateType:'BOTH',filename:file.name};
   if(file){const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(Error('Could not read the selected Word file.'));reader.readAsDataURL(file)});payload.fileData=dataUrl.split(',')[1];payload.fileMime=file.type||(/\.docx$/i.test(file.name)?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'application/msword')}
   const result=await window.onlineRequest('savePdfTemplate',payload);
   $('pdfTemplateCode').value='';$('pdfTemplateNaming').value='';$('pdfTemplateFile').value='';
   pdfTemplateRevision++;
   const saved=result.template;
   pdfTemplates=[...pdfTemplates.filter(item=>item.code!==saved.code),{...saved,name:saved.name||file.name,namingConvention:saved.namingConvention||namingConvention}];
   if(pdfTemplatesLoadedAt)pdfTemplatesLoadedAt=Date.now();
   renderPdfTemplates();$('pdfTemplateSetupStatus').textContent='Template '+result.template.code+' saved.';
  }catch(error){$('pdfTemplateSetupStatus').textContent=String(error?.message||error||'Unable to save the template.')}
  finally{save.disabled=false;save.textContent='Add Template'}
 };
}
function updateWindowAssignmentDropdown(){
  const menu=$('editWindowTxMenu');
  if(!menu)return;
  menu.querySelectorAll('[data-window-tx]').forEach(input=>input.checked=editWindowTxs.includes(input.value));
  const label=editWindowTxs.includes('ALL')?'Any transaction':editWindowTxs.length?editWindowTxs.map(code=>(S.transactions||[]).find(x=>x.code===code)?.name||code).join(', '):'Select transactions';
  $('editWindowTxLabel').textContent=label;
}
function toggleWindowAssignment(code){
  if(code==='ALL')editWindowTxs=editWindowTxs.includes('ALL')?[]:['ALL'];
  else{
    const selected=editWindowTxs.includes(code);
    editWindowTxs=editWindowTxs.filter(x=>x!=='ALL');
    editWindowTxs=selected?editWindowTxs.filter(x=>x!==code):[...editWindowTxs,code];
  }
  updateWindowAssignmentDropdown();
}
function openWindowEditor(i){
  editWindow=i;$('windowEditorTitle').textContent='Edit Window '+i;
  const selected=assignmentList(S.assignments?.[String(i)]||'ALL');
  editWindowTxs=selected==='ALL'?['ALL']:selected.slice();
  $('editWindowTxMenu').innerHTML='<label class="assignment-option"><input type="checkbox" data-window-tx="ALL" value="ALL"> Any transaction</label>'+
    (S.transactions||[]).map(x=>'<label class="assignment-option"><input type="checkbox" data-window-tx="'+esc(x.code)+'" value="'+esc(x.code)+'"> '+esc(x.code+' · '+x.name)+'</label>').join('');
  $('editWindowTxMenu').querySelectorAll('[data-window-tx]').forEach(input=>input.onchange=()=>toggleWindowAssignment(input.value));
  updateWindowAssignmentDropdown();
  $('editRecruiter').value=S.recruiters?.[String(i)]||'';
  $('editWindowTxMenu').classList.add('hide');$('editWindowTxToggle').setAttribute('aria-expanded','false');
  $('windowEditor').classList.remove('hide');$('windowEditor').scrollIntoView({behavior:'smooth',block:'nearest'});
}
function openTxEditor(code){
  editTxCode=code;$('txEditorTitle').textContent='Edit '+code;
  $('editTxName').value=(S.transactionTypes||S.transactions||[]).find(x=>x.code===code)?.name||'';
  $('txEditor').classList.remove('hide');$('txEditor').scrollIntoView({behavior:'smooth',block:'nearest'});
}
function render(){tv();metrics();staff();onlineQueueCard();queueTables();if(page==='setup')setupTables();announceEditor();guideEditor();qr()}
/* 
 * Near-real-time updates via serialized, adaptive polling.
 * GitHub Pages + Google MySQL service cannot push updates to other devices,
 * so we poll active TV/staff screens frequently without overlapping calls.
 */
function nextPollDelay(){
  const base=page==='setup'?6500:document.fullscreenElement===$('display')?2000:2500;
  return Math.min(24000,base*Math.pow(2,Math.min(refreshFailures,3)));
}
function schedulePoll(delay=nextPollDelay()){
  if(pollTimer!==null)clearTimeout(pollTimer);
  pollTimer=null;
  if(document.hidden)return;
  pollTimer=setTimeout(()=>{pollTimer=null;void refresh(true)},delay);
}
function pollOnResume(){
  if(document.hidden)return;
  if(loading||writePending>0){queuedRefresh=true;return}
  if(pollTimer!==null){clearTimeout(pollTimer);pollTimer=null}
  void refresh(true);
}
async function refresh(silent=false){
  if(writePending>0||loading){queuedRefresh=true;return}
  if(pollTimer!==null){clearTimeout(pollTimer);pollTimer=null}
  loading=true;
  const serial=writeSerial,requestedView=page;let requestedUrl=url();
  try{
    if(!valid(requestedUrl)){
      if(!silent)status('No backend configured. Add an MySQL service /exec URL in Setup.','err');
      render();
      return;
    }
    let response;
    try{response=await jp('state',{view:requestedView},requestedUrl)}
    catch(originalError){
      const fallback=String(C.backendUrl||'');
      if(!valid(fallback)||fallback===requestedUrl)throw originalError;
      response=await jp('state',{view:requestedView},fallback);
      if(!response.ok)throw Error(response.error||'Official queue backend did not respond.');
      localStorage.removeItem('tqApi');
      try{const u=new URL(window.location.href);u.searchParams.delete('api');history.replaceState(null,'',u.pathname+u.search+u.hash)}catch{}
      requestedUrl=fallback;
    }
    if(!response.ok)throw Error(response.error||'Failed to fetch queue.');
    if(serial!==writeSerial||requestedView!==page||requestedUrl!==url()){
      queuedRefresh=true;return; // Drop an obsolete result from before an edit or navigation.
    }
    refreshFailures=0;connectionHealthy=true;
    S={...S,...response.state,
       transactions:Array.isArray(response.state?.transactions)?response.state.transactions:[],
       transactionTypes:response.state?.transactionTypes||response.state?.transactions||[],
       precheckDone:Array.isArray(response.state?.precheckDone)?response.state.precheckDone:[],
       queueGuideSupported:response.state?.queueGuideSupported===true,
       };
    hasLoaded=true;
    render();
    // A timed-out write can still have completed on MySQL service. Clear its warning
    // only after a fresh state response has rendered the authoritative queue state.
    const staffAlert=$('staffAlert');
    if(page==='staff'&&staffAlert?.textContent.includes('did not confirm in time'))clearStaffMessage();
    if(!COMPATIBLE.has(S.version))
      status('Backend version is outdated. Check the MySQL service deployment.','err');
    else if(S.version!==REQUIRED)
      status('Connected to '+S.version+'. Deploy Federation v14 Code.gs to enable direct completion from Pre Checking.','err');
    else status('Connected to tipón TAWAG • '+S.version+' • Synced '+new Date().toLocaleTimeString('en-PH',{timeZone:'Asia/Manila'}),'ok');
  }catch(e){
    connectionHealthy=false;
    refreshFailures=Math.min(refreshFailures+1,4);
    staffSignature='';if(page==='staff'){metrics();staff();}
    if(!silent||page==='setup'||page==='staff')error(e);
  }finally{
    loading=false;
    if(writePending>0){queuedRefresh=true;return}
    const urgent=queuedRefresh;
    queuedRefresh=false;
    schedulePoll(urgent?150:nextPollDelay());
  }
}
function ding(){try{const A=window.AudioContext||window.webkitAudioContext;audio=audio||new A();audio.resume?.();
 const t=audio.currentTime;[[660,0],[880,.18]].forEach(([f,offset])=>{const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=f;g.gain.setValueAtTime(.001,t+offset);g.gain.exponentialRampToValueAtTime(.2,t+offset+.03);g.gain.exponentialRampToValueAtTime(.001,t+offset+.25);o.connect(g);g.connect(audio.destination);o.start(t+offset);o.stop(t+offset+.27)})}catch{}}
function speakQueueInstructions(message){
 if(!armed||!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined')return false;
 try{
   speechSynthesis.cancel();
   ding();
   const content=String(message||DEFAULT_GUIDE).trim();
   if(!content)return false;
   // Short utterances avoid browsers dropping long Taglish announcements.
   const segments=content.match(/[^.!?]+[.!?]?/g)||[content];
   const voices=speechSynthesis.getVoices?speechSynthesis.getVoices():[];
   const filipino=voices.find(v=>/^(fil|tl)(-|_)/i.test(v.lang));
   const fallback=voices.find(v=>/^en[-_]PH/i.test(v.lang));
   for(const sentence of segments){
     const text=sentence.trim();if(!text)continue;
     const u=new SpeechSynthesisUtterance(text);
     u.lang=filipino?.lang||fallback?.lang||'fil-PH';
     if(filipino||fallback)u.voice=filipino||fallback;
     u.rate=.91;u.pitch=1;
     speechSynthesis.speak(u);
   }
   return true;
 }catch(e){return false}
}
function announce(ticket,i){
 if(!armed)return;
 const number=String(ticket.queueNo||'').trim().replace(/-/g,' ').replace(/([0-9])/g,'$1 ');
 const line=number.trim()+', '+String(ticket.name||'')+', please proceed to Window '+i+'.';
 const triple=[line,line,line].join(' ... ');
 ding();
 if('speechSynthesis' in window){
  try{
   speechSynthesis.cancel();
   const u=new SpeechSynthesisUtterance(triple);
   u.rate=.9;u.pitch=1;u.lang='en-PH';
   speechSynthesis.speak(u);
  }catch(e){/* If speech synthesis is blocked, the device chime still works. */}
 }
}
async function operate(action,params={},after){
 if(!ready())return null;
 writePending++;writeSerial++;
 try{
  const result=await jp(action,params);
  if(!result.ok)throw Error(result.error||'Request failed.');
  if(after){
    try{after(result)}catch(uiError){
      // A frontend rendering error must not be presented as a failed backend write.
      console.warn('Local UI update will be retried on refresh',uiError);
    }
  }
  return result;
 }catch(e){
  error(e);return null;
 }finally{
  writePending--;
  if(writePending===0){queuedRefresh=false;void refresh(true)}
 }
}
function queueRemarksSave(i,ticketId,value){
 const clean=String(value??'').replace(/[\u0000-\u001F\u007F]/g,' ').replace(/\s+/g,' ').trim().slice(0,500);
 if(!ticketId)return Promise.resolve(false);
 if(remarksDraft.ticketId===ticketId)remarksDraft.value=clean;
 if(remarksSaved.ticketId===ticketId&&remarksSaved.value===clean)return Promise.resolve(true);
 if(remarksQueued.ticketId===ticketId&&remarksQueued.value===clean)return remarksSaveQueue;
 remarksQueued={ticketId,value:clean};
 remarksSaveQueue=remarksSaveQueue.catch(()=>false).then(async()=>{
  if(remarksSaved.ticketId===ticketId&&remarksSaved.value===clean)return true;
  const result=await operate('saveRemarks',{window:i,ticketId,remarks:clean},()=>{
   const active=win(i);
   if(active&&active.ticketId===ticketId)S.windows={...(S.windows||{}),[String(i)]:{...active,remarks:clean}};
   staffSignature='';windowSignature='';render();
  });
  if(result){
   remarksSaved={ticketId,value:clean};
   if(remarksQueued.ticketId===ticketId&&remarksQueued.value===clean)remarksQueued={ticketId:'',value:''};
   const status=$('remarksStatus');if(status&&remarksDraft.ticketId===ticketId&&remarksDraft.value===clean)status.textContent='Saved';
   return true;
  }
  if(remarksQueued.ticketId===ticketId&&remarksQueued.value===clean)remarksQueued={ticketId:'',value:''};
  const status=$('remarksStatus');if(status)status.textContent='Not saved';
  return false;
 });
 return remarksSaveQueue;
}
let tiponFormWindow=0,tiponFormTicket=null,tiponFormBusy=false,tiponPhotoData='',tiponSignatureDirty=false,tiponSignatureDrawing=false;
function tiponEligibleTransaction(ticket){const code=String(ticket?.transaction||'').toUpperCase(),number=String(ticket?.queueNo||'').toUpperCase();return ['NH','RH','TR'].includes(code)||/^OL(?:NH|RH)\d/.test(number)}
let pendingTiponRead;
let lastPreparedTicket='';
function readTiponForm(i,id){
 const key=JSON.stringify([url(),Number(i),String(id)]);
 if(pendingTiponRead?.key===key&&Date.now()<pendingTiponRead.expires)return pendingTiponRead.promise;
 const entry={key,expires:Infinity};
 entry.promise=window.onlineRequest('getTiponForm',{id,window:i}).then(form=>{
  if(!Array.isArray(form?.fields))throw Error('Unable to load applicant fields.');
  entry.expires=Date.now()+60000;
  return form;
 }).catch(error=>{
  if(pendingTiponRead===entry)pendingTiponRead=null;
  throw error;
 });
 pendingTiponRead=entry;
 return entry.promise;
}
function ensureTiponFormStatus(i,ticket){
 const id=String(ticket?.ticketId||'');
 if(!id||!tiponEligibleTransaction(ticket))return;
 if(Number(activeStaffWindow)===Number(i)&&connectionHealthy&&typeof window.onlineRequest==='function'){
  const key=JSON.stringify([url(),Number(i),id]);
  if(lastPreparedTicket!==key){
   lastPreparedTicket=key;
   readTiponForm(i,id).catch(()=>{});
  }
 }
 if(tiponFormSaved.has(id)||tiponFormChecks.has(id))return;
 if(typeof window.onlineRequest!=='function'){tiponFormSaved.set(id,'required');return}
 tiponFormSaved.set(id,'checking');tiponFormChecks.add(id);
 (Number(activeStaffWindow)===Number(i)?readTiponForm(i,id).then(form=>({saved:Boolean(form.answers?.['Photo URL']&&form.answers?.['Signature URL'])})):window.onlineRequest('tiponFormStatus',{id,window:i})).then(result=>{
  tiponFormSaved.set(id,result?.saved?'saved':'required');
 }).catch(()=>tiponFormSaved.set(id,'required')).finally(()=>{
  tiponFormChecks.delete(id);
  if(String(win(i)?.ticketId||'')===id){staffSignature='';staff();}
 });
}
function tiponAssignedWindow(value){const list=assignmentList(value);return list!=='ALL'&&list.some(code=>['NH','RH','TR'].includes(String(code).toUpperCase()))}
function tiponStatus(message,error=false){const el=$('tiponFormStatus');if(!el)return;el.textContent=message;el.classList.remove('hide');el.classList.toggle('err',error)}
function arrangeTiponFields(host) {
 const byTitle=new Map(Array.from(host.querySelectorAll('[data-tipon-title]'),el=>[el.dataset.tiponTitle,el]));
 const parts=['House No. / Street / Subdivision','Barangay','Municipality / City','Province'];
 const groups=[['Applicant Type','Client / Assignment Area'],['Position','Employment Status','Satellite Office'],['Application Date','Date Started'],['Last Name','First Name','Middle Name','Suffix'],['Date of Birth','Place of Birth (City/Province)','Nationality'],['Gender','Civil Status','Religion'],['Blood Type','Height (cm)','Weight (kg)'],...['Present','Permanent'].flatMap(prefix=>(prefix==='Present'?[[parts[0],parts[3]],[parts[2],parts[1]]]:[parts.slice(0,2),parts.slice(2)]).map(pair=>pair.map(x=>prefix+' '+x))),['Mobile Number','Email / Gmail Address'],['SSS No.','PhilHealth No.'],['Pag-IBIG No.','TIN'],
  ["Father's Name\n(Last Name, First Name Middle Name)","Father's Mobile Number/ Email","Father's Address"],
  ["Mother's Maiden Name\n(Last Name, First Name Middle Name)","Mother's  Mobile Number/ Email","Mother's Address"],
  ["Spouse's Name\n(Last Name, First Name Middle Name)","Spouse's  Mobile Number/ Email","Spouse's Address"],
  ["Emergency Contact Person\n(Last Name, First Name Middle Name)","Emergency Contact Relationship","Emergency Mobile Number"],
  ["Emergency Contact Address"]];
 groups.push(
  ["Dependent 1 - Name\n(Last Name, First Name Middle Name)","Dependent 1 - Relationship","Dependent 1 - Date of Birth"],
  ["Dependent 2 - Name\n(Last Name, First Name Middle Name)","Dependent 2 - Relationship","Dependent 2 - Date of Birth"],
  ["Dependent 3 - Name\n(Last Name, First Name Middle Name)","Dependent 3 - Relationship","Dependent 3 - Date of Birth"],
  ["Elementary - Name of School","Elementary - Address","Elementary - From","Elementary - To"],
  ["High School - Name of School","High School - Address","High School - From","High School - To"],
  ["College - Name of School","College - Address","College - From","College - To"],
  ["Post Graduate / Vocational - Name of School","Post Graduate / Vocational - Address","Post Graduate / Vocational - From","Post Graduate / Vocational - To"],
  ["Work 1 -  Address"],
  ["Work 1 - Tel. No.","Work 1 -  From","Work 1 -  To"],
  ["Work 2 - Address"],
  ["Work 2 - Tel. No.","Work 2 - From","Work 2 - To"],
  ["Work 3 - Address"],
  ["Work 3 - Tel. No.","Work 3 - From","Work 3 - To"]
 );
 for(const titles of groups){
  const labels=titles.map(t=>byTitle.get(t)?.closest('.tipon-question')).filter(Boolean);
  if(!labels.length)continue;
  const row=document.createElement('div');row.className='tipon-field-row';row.style.setProperty('--count',labels.length);
  if(titles[0]==='Emergency Contact Address')row.classList.add('tipon-emergency-address');
  if(titles[0].endsWith(' - Name of School'))row.classList.add('tipon-school-row');
  if(/^Work \d+ -\s+Address$/.test(titles[0]))row.classList.add('tipon-emergency-address');
  labels[0].before(row);row.append(...labels);
 }
 const same=[...byTitle].find(([key])=>key.startsWith('Is your permanent address'))?.[1];
 const sync=()=>{if(!/^yes\b/i.test(same?.value||''))return;for(const part of parts){
  const from=byTitle.get('Present '+part),to=byTitle.get('Permanent '+part);
  if(!from||!to)continue;
  if(to.tagName==='SELECT'&&from.value&&![...to.options].some(o=>o.value===from.value))to.add(new Option(from.value,from.value));
  to.value=from.value;
 }};
 const refresh=()=>{for(const part of parts){const row=byTitle.get('Permanent '+part)?.closest('.tipon-field-row');if(row)row.hidden=!/^no\b/i.test(same?.value||'')}sync()};
 for(const prefix of ['Permanent'])for(const [part,endpoint] of [['Province','provinces'],['Municipality / City','cities-municipalities'],['Barangay','barangays']]){
  const key=prefix+' '+part,old=byTitle.get(key);if(!old)continue;
  const select=document.createElement('select');select.dataset.tiponTitle=key;select.name=old.name;select.required=old.required;
  select.add(new Option('Select '+part.toLowerCase(),''));if(old.value)select.add(new Option(old.value,old.value,true,true));
  old.replaceWith(select);byTitle.set(key,select);
  async function fill(){
   if(select.dataset.busy)return;
   select.dataset.busy='true';
   try{
    let path=endpoint;
    if(endpoint==='barangays'){
     const city=byTitle.get(prefix+' Municipality / City');
     const cities=await tiponLocations('cities-municipalities');
     const match=cities.filter(c=>c.name===city?.value);
     if(match.length===1)path='cities-municipalities/'+match[0].code+'/barangays';
    }
    const locations=await tiponLocations(path);
    if(select.dataset.path===path)return;
    const current=select.value,names=[...new Set(locations.map(x=>x.name))].sort();
    if(endpoint==='provinces'&&!names.includes('Metro Manila'))names.push('Metro Manila');
    if(current&&!names.includes(current))names.unshift(current);
    const frag=document.createDocumentFragment();for(const n of names)frag.append(new Option(n,n,false,n===current));
    select.length=1;select.append(frag);select.dataset.path=path;
   }catch{tiponStatus('Address list unavailable. Focus the field again to retry.',true)}finally{delete select.dataset.busy}
  }
  select.addEventListener('focus',fill);
  if(endpoint==='barangays')byTitle.get(prefix+' Municipality / City')?.addEventListener('change',()=>{select.value='';select.length=1;delete select.dataset.path});
 }
 const addressKeys=['Province','Municipality / City','Barangay'];
 const presentControls=addressKeys.map(part=>{
  const key='Present '+part,old=byTitle.get(key),select=document.createElement('select');
  select.dataset.tiponTitle=key;select.name=old.name;select.required=old.required;
  select.add(new Option('Select '+part.toLowerCase(),''));
  if(old.value)select.add(new Option(old.value,old.value,true,true));
  old.replaceWith(select);byTitle.set(key,select);return select;
 });
 const [provinceSelect,citySelect,barangaySelect]=presentControls;
 let localities;
 const locationName=v=>String(v||'').trim().toLocaleLowerCase().replace(/^city of | city$/g,'');
 function options(select,values,current=''){
  const unique=[...new Set(values)].sort((a,b)=>a.localeCompare(b));
  const saved=unique.find(v=>locationName(v)===locationName(current))||current;
  if(saved&&!unique.includes(saved))unique.unshift(saved);
  select.length=1;
  const fragment=document.createDocumentFragment();
  for(const value of unique)fragment.append(new Option(value,value,false,value===saved));
  select.append(fragment);select.value=saved;
 }
 function cityRows(){return localities.filter(row=>locationName(row[0])===locationName(provinceSelect.value))}
 function setBarangays(current=''){
  const matches=cityRows().filter(row=>locationName(row[1])===locationName(citySelect.value));
  options(barangaySelect,matches.flatMap(row=>row[2]),current);
  barangaySelect.disabled=!citySelect.value;
 }
 function setCities(current='',barangay=''){
  options(citySelect,cityRows().map(row=>row[1]),current);
  citySelect.disabled=!provinceSelect.value;setBarangays(barangay);
 }
 async function loadPresent(){
  if(localities)return;
  try{
   tiponLocalities??=fetch('./address-localities.json').then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>data.rows).catch(error=>{tiponLocalities=null;throw error});
   localities=await tiponLocalities;
   options(provinceSelect,localities.map(row=>row[0]),provinceSelect.value);
   setCities(citySelect.value,barangaySelect.value);
   provinceSelect.dispatchEvent(new Event('input'));
   barangaySelect.dispatchEvent(new Event('change'));
  }catch{tiponStatus('Address directory unavailable. Select Province to retry.',true)}
 }
 provinceSelect.addEventListener('focus',loadPresent);
 provinceSelect.addEventListener('change',()=>{if(localities){setCities();sync()}});
 citySelect.addEventListener('change',()=>{if(localities){setBarangays();sync()}});
 loadPresent();
 if(same){
  const question=same.closest('.tipon-question');
  const row=document.createElement('div');
  row.className='tipon-field-row';row.style.setProperty('--count',2);
  const label=document.createElement('label');label.className='field tipon-question';
  label.textContent='Present ZIP Code';
  const zip=document.createElement('input');zip.readOnly=true;zip.dataset.tiponTitle='Present ZIP Code';
  label.append(zip);question.before(row);row.append(label,question);
  const controls=['Province','Municipality / City','Barangay'].map(part=>byTitle.get('Present '+part));
  async function updateZip(){
   const [province,city,barangay]=controls.map(el=>el?.value||'');
   zip.value='';zip.placeholder='Select the province and city';
   if(!province||!city)return;
   zip.placeholder='Looking up ZIP code…';
   try{
    if(!tiponPostalDirectory)tiponPostalDirectory=fetch('./postal-directory.json').then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>data.rows).catch(error=>{tiponPostalDirectory=null;throw error});
    const rows=await tiponPostalDirectory;
    if(controls.some((el,i)=>el?.value!==[province,city,barangay][i]))return;
    zip.value=resolveTiponZip(rows,province,city,barangay);
    zip.placeholder=zip.value?'':barangay?'No verified match':'Select a barangay';
   }catch{zip.placeholder='ZIP lookup unavailable'}
  }
  controls.forEach(el=>el?.addEventListener('change',updateZip));updateZip();
 }
 same?.addEventListener('change',()=>{
  if(/^no\b/i.test(same.value)){
   for(const part of parts){
    const field=byTitle.get('Permanent '+part);
    if(field)field.value='';
   }
  }
  refresh();
 });
 for(const part of parts)byTitle.get('Present '+part)?.addEventListener('input',sync);
 refresh();
}
let tiponLocalities,tiponPostalDirectory;
function resolveTiponZip(rows,province,city,barangay){
 const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\([^)]*\)/g,'').replace(/\b(city of|city|municipality of|barangay|brgy)\b/g,'').replace(/[^a-z0-9]/g,'');
 const p=norm(province),c=norm(city),b=norm(barangay);
 const candidates=rows.filter(row=>norm(row[0])===p&&norm(row[1])===c);
 const specific=b?candidates.filter(row=>row[2]&&norm(row[2])===b):[];
 const codes=new Set((specific.length?specific:candidates).map(row=>row[3]));
 return codes.size===1?[...codes][0]:'';
}
const tiponLocationCache=new Map();
function tiponLocations(path){
 if(!tiponLocationCache.has(path))tiponLocationCache.set(path,fetch('https://psgc.gitlab.io/api/'+path+'/').then(r=>{if(!r.ok)throw Error();return r.json()}).catch(e=>{tiponLocationCache.delete(path);throw e}));
 return tiponLocationCache.get(path);
}
function tiponRenderFields(fields,answers){
 const host=$('tiponFormFields');if(!host)return;
 host.innerHTML=(fields||[]).map(field=>{
  if(!field.id)return '<div class="tipon-section">'+esc(/^Recruiter Information/i.test(field.title)?'Application and Assignment Control':field.title)+'</div>';
  const value=answers?.[field.title],required=field.required?' required':'',star=field.required?' <span class="required-star">*</span>':'';
  let control='';
  if(field.type==='LIST'||field.type==='MULTIPLE_CHOICE'){
   control='<select name="tipon_'+esc(field.id)+'" data-tipon-title="'+esc(field.title)+'"'+required+'><option value="">Select an option</option>'+(field.choices||[]).map(choice=>'<option value="'+esc(choice)+'"'+(String(value||'')===String(choice)?' selected':'')+'>'+esc(choice)+'</option>').join('')+(field.other?'<option value="__OTHER__"'+(value&&!field.choices.includes(value)?' selected':'')+'>Other</option>':'')+'</select>'+(field.other?'<input class="tipon-other" data-tipon-other="'+esc(field.id)+'" placeholder="Please specify" value="'+(value&&!field.choices.includes(value)?esc(value):'')+'" '+(value&&!field.choices.includes(value)?'':'hidden')+'>':'');
  }else if(field.type==='CHECKBOX'){
   const selected=Array.isArray(value)?value:value?[value]:[];
   control='<div class="tipon-choice-list">'+(field.choices||[]).map(choice=>'<label><input type="checkbox" data-tipon-title="'+esc(field.title)+'" value="'+esc(choice)+'"'+(selected.includes(choice)?' checked':'')+'> '+esc(choice)+'</label>').join('')+(field.other?'<label><input type="checkbox" data-tipon-other-check="'+esc(field.id)+'" '+(selected.some(x=>!field.choices.includes(x))?'checked':'')+'> Other</label><input class="tipon-other" data-tipon-other="'+esc(field.id)+'" placeholder="Please specify" value="'+esc(selected.find(x=>!field.choices.includes(x))||'')+'" '+(selected.some(x=>!field.choices.includes(x))?'':'hidden')+'>':'')+'</div>';
  }else{const type=field.type==='DATE'?'date':field.type==='TIME'?'time':field.type==='DATETIME'?'datetime-local':'text';control=field.type==='PARAGRAPH_TEXT'?'<textarea data-tipon-title="'+esc(field.title)+'" rows="3"'+required+'>'+esc(value||'')+'</textarea>':'<input type="'+type+'" data-tipon-title="'+esc(field.title)+'" value="'+esc(value||'')+'"'+required+'>'}
  const tag=field.type==='CHECKBOX'?'div':'label',end=field.type==='CHECKBOX'?'div':'label';
  return '<'+tag+' class="field tipon-question'+(['PARAGRAPH_TEXT','CHECKBOX'].includes(field.type)?' wide':'')+(field.title.toLowerCase()==='certification'?' tipon-certification-question':'')+'"'+(field.required?' data-required="true"':'')+'><span>'+esc(field.title)+star+'</span>'+control+(field.help?'<small>'+esc(field.help)+'</small>':'')+'</'+end+'>';
 }).join('');
 arrangeTiponFields(host);
 let card=null;
 for(const node of Array.from(host.children)){
  if(node.classList.contains('tipon-section')){
   card=null;
   if(!/^[A-G]\.|^Application and Assignment Control/i.test(node.textContent.trim()))continue;
   card=document.createElement('fieldset');
   card.className='tipon-section-card';
   const legend=document.createElement('legend');legend.textContent=node.textContent;
   node.replaceWith(card);card.append(legend);
  }else if(node.classList.contains('tipon-certification-question'))card=null;
  else if(card)card.append(node);
 }
 host.querySelectorAll('select').forEach(el=>el.onchange=()=>{const other=host.querySelector('[data-tipon-other="'+el.name.slice(6)+'"]');if(other){other.hidden=el.value!=='__OTHER__';if(el.value!=='__OTHER__')other.value=''}});
 host.querySelectorAll('[data-tipon-other-check]').forEach(el=>el.onchange=()=>{const other=host.querySelector('[data-tipon-other="'+el.dataset.tiponOtherCheck+'"]');if(other)other.hidden=!el.checked});
}
async function openTiponForm(i){
 const ticket=win(i);if(!tiponAssignedWindow(S.assignments?.[String(i)]||'ALL')){staffMessage('Tipon Form is available only for windows assigned to New Hire, Rehire, or Transfer.','err');return}
 if(!ticket||!tiponEligibleTransaction(ticket)){staffMessage('Call a New Hire, Rehire, or Transfer queue first to open the Tipon Form.','err');return}
 if(!connectionHealthy||typeof window.onlineRequest!=='function'){staffMessage('Connect to the Online Queue MySQL service before opening Tipon Form.','err');return}
 tiponFormWindow=Number(i);tiponFormTicket={...ticket};tiponFormBusy=true;
 const dialog=$('tiponFormDialog');if(!dialog){staffMessage('Tipon Form panel is missing. Refresh the page.','err');tiponFormBusy=false;return}
 tiponBindDialog();
 $('tiponFormIdentity').textContent=(ticket.name||'Applicant')+' · '+(ticket.queueNo||'')+' · '+(ticket.transactionName||ticket.transaction||'');
 $('tiponFormFields').innerHTML='<p class="small-muted">Loading applicant information…</p>';$('tiponFormSave').disabled=true;$('tiponFormStatus').classList.add('hide');$('tiponPhotoSaved').textContent='';$('tiponCapture').hidden=true;$('tiponPhotoPreview').hidden=true;tiponPhotoData='';tiponSignatureDirty=false;
 const canvas=$('tiponSignaturePad');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);$('tiponSignatureSaved').textContent='';
 delete $('tiponRecruitmentForm').dataset.validationAttempted;$('tiponRecruitmentForm').querySelectorAll('.tipon-invalid').forEach(node=>node.classList.remove('tipon-invalid'));if(!dialog.open)dialog.showModal();
 $('tiponRecruitmentForm').scrollTop=0;dialog.scrollTop=0;
 try{const result=await readTiponForm(i,ticket.ticketId);if(!result||!Array.isArray(result.fields))throw Error('MySQL service returned an invalid Tipon Form.');
  tiponRenderFields(result.fields,result.answers||{});$('tiponFormIdentity').textContent=(result.name||ticket.name||'Applicant')+' · '+(result.queueNo||ticket.queueNo||'')+' · '+(result.transaction||ticket.transaction||'');
  tiponFormTicket.photoUrl=result.answers?.['Photo URL']||'';tiponFormTicket.signatureUrl=result.answers?.['Signature URL']||'';
  tiponFormSaved.set(String(ticket.ticketId),tiponFormTicket.photoUrl&&tiponFormTicket.signatureUrl?'saved':'required');
  staffSignature='';staff();
  if(tiponFormTicket.photoUrl)$('tiponPhotoSaved').textContent='Existing photo saved. Capture a new photo to replace it.';
  if(tiponFormTicket.signatureUrl)$('tiponSignatureSaved').textContent='Existing signature saved. Draw again to replace it.';
  $('tiponCapture').hidden=false;$('tiponFormSave').disabled=false;
 }catch(error){const host=$('tiponFormFields');host.innerHTML='<button type="button" class="btn ghost">Retry loading form</button>';host.firstElementChild.onclick=()=>openTiponForm(i);tiponStatus(String(error?.message||error||'Unable to load Tipon Form.'),true)}finally{tiponFormBusy=false}
}
function tiponCollectAnswers(){
 const host=$('tiponFormFields'),answers={};
 host.querySelectorAll('[data-tipon-title]').forEach(el=>{const title=el.dataset.tiponTitle;if(el.type==='checkbox'){if(el.checked)(answers[title]||=[]).push(el.value)}else if(el.tagName==='SELECT'&&el.value==='__OTHER__'){answers[title]=host.querySelector('[data-tipon-other="'+el.name.slice(6)+'"]')?.value.trim()||''}else answers[title]=el.value.trim()});
 host.querySelectorAll('[data-tipon-other-check]:checked').forEach(el=>{const other=host.querySelector('[data-tipon-other="'+el.dataset.tiponOtherCheck+'"]'),box=host.querySelector('[data-tipon-title]');const title=box?.dataset.tiponTitle;if(title&&other?.value.trim())(answers[title]||=[]).push(other.value.trim())});
 return answers;
}
function validateTiponForm(focusFirst=true){
 const form=$('tiponRecruitmentForm'),firstInvalid=[];
 if(!form)return false;
 form.querySelectorAll('.tipon-invalid').forEach(node=>node.classList.remove('tipon-invalid'));
 form.querySelectorAll('[aria-invalid="true"]').forEach(node=>node.removeAttribute('aria-invalid'));
 const invalid=(wrapper,control)=>{
  wrapper?.classList.add('tipon-invalid');
  control?.setAttribute('aria-invalid','true');
  if(!firstInvalid.length)firstInvalid.push({wrapper,control});
 };
 form.querySelectorAll('.tipon-question[data-required="true"]').forEach(wrapper=>{
  const checks=[...wrapper.querySelectorAll('.tipon-choice-list input[type="checkbox"]')];
  if(checks.length){
   if(!checks.some(input=>input.checked))invalid(wrapper,checks[0]);
   return;
  }
  const control=[...wrapper.querySelectorAll('input,select,textarea')].find(el=>!el.disabled&&!el.closest('[hidden]'));
  if(control&&(!String(control.value||'').trim()||!control.validity.valid))invalid(wrapper,control);
 });
 const photoBox=$('openCamera')?.closest('.tipon-photo-box');
 const signatureBox=$('tiponSignaturePad')?.closest('.tipon-signature-box');
 if(!tiponPhotoData&&!tiponFormTicket?.photoUrl)invalid(photoBox,$('openCamera'));
 if(!tiponSignatureDirty&&!tiponFormTicket?.signatureUrl)invalid(signatureBox,$('tiponSignaturePad'));
 if(firstInvalid.length){
  tiponStatus('Complete the required fields highlighted in red, then capture the applicant photo and signature.',true);
  if(focusFirst){firstInvalid[0].wrapper?.scrollIntoView({behavior:'smooth',block:'center'});firstInvalid[0].control?.focus?.({preventScroll:true})}
  return false;
 }
 return true;
}
function tiponBindDialog(){
 const form=$('tiponRecruitmentForm'),dialog=$('tiponFormDialog'),canvas=$('tiponSignaturePad');if(!form||form.dataset.bound)return;form.dataset.bound='1';
 const revalidate=()=>{if(form.dataset.validationAttempted==='1')validateTiponForm(false)};
 form.addEventListener('input',revalidate);form.addEventListener('change',revalidate);
 $('tiponFormClose').onclick=$('tiponFormCancel').onclick=()=>dialog.close();
bindCaptureDevices(dialog,canvas);
 $('clearTiponSignature').onclick=()=>{canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);tiponSignatureDirty=false;$('tiponSignatureSaved').textContent='Draw a new signature before saving.';if(form.dataset.validationAttempted==='1')validateTiponForm(false)};
 const point=e=>{const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}};
 canvas.onpointerdown=e=>{tiponSignatureDrawing=true;canvas.setPointerCapture(e.pointerId);const p=point(e),ctx=canvas.getContext('2d');ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';tiponSignatureDirty=true};
 canvas.onpointermove=e=>{if(tiponSignatureDrawing){const p=point(e),ctx=canvas.getContext('2d');ctx.lineTo(p.x,p.y);ctx.stroke()}};
 ['pointerup','pointercancel','lostpointercapture'].forEach(name=>canvas.addEventListener(name,()=>{tiponSignatureDrawing=false;if(form.dataset.validationAttempted==='1')validateTiponForm(false)}));
 form.onsubmit=async e=>{e.preventDefault();if(tiponFormBusy||!tiponFormTicket)return;form.dataset.validationAttempted='1';if(!validateTiponForm())return;
  const answers=tiponCollectAnswers(),signature=canvas.toDataURL('image/png');if(!tiponPhotoData&&!tiponFormTicket.photoUrl){tiponStatus('Capture the applicant photo before saving.',true);return}if(!tiponSignatureDirty&&!tiponFormTicket.signatureUrl){tiponStatus('Capture the applicant signature before saving.',true);return}
  tiponFormBusy=true;$('tiponFormSave').disabled=true;tiponStatus('Saving Tipon Form to ONLINE_APPLICATIONS…');
  try{pendingTiponRead=null;const result=await window.onlineRequest('saveTiponForm',{id:tiponFormTicket.ticketId,window:tiponFormWindow,answers,photoData:tiponPhotoData,signatureData:tiponSignatureDirty?signature:''});tiponFormTicket.photoUrl=result.photoUrl;tiponFormTicket.signatureUrl=result.signatureUrl;tiponFormSaved.set(String(tiponFormTicket.ticketId),'saved');staffSignature='';staff();tiponStatus('Saved to ONLINE_APPLICATIONS.');setTimeout(()=>dialog.close(),800)}
  catch(error){tiponStatus(String(error?.message||error||'Unable to save Tipon Form.'),true)}finally{tiponFormBusy=false;$('tiponFormSave').disabled=false}
 };
}

async function queueAction(action,i){
 if(action==='tiponForm'){await openTiponForm(i);return}
 if(action==='complete'&&isPrecheckingWindow(i)){staffMessage('Pre Checking tickets must be transferred to an available service window.','err');return}
 if(action==='donePrecheck'&&!isPrecheckingWindow(i)){staffMessage('Done Pre-check is only available in a Pre Checking window.','err');return}
  if(action==='completePrecheck'&&!isPrecheckingWindow(i)){staffMessage('Complete from Pre Checking is only available in a Pre Checking window.','err');return}
 const key=String(i),currentTicket=win(i);
 if(action==='complete'&&tiponEligibleTransaction(currentTicket)&&tiponFormSaved.get(String(currentTicket.ticketId))!=='saved'){
  staffMessage('Save the Tipon Form, including the applicant photo and signature, before completing this transaction.','err');return;
 }
 if(activeWindowActions.has(key))return;
 activeWindowActions.add(key);clearStaffMessage();
 const button=document.querySelector('[data-action="'+action+'"][data-win="'+i+'"]');
 if(button)button.disabled=true;
 if(button)button.textContent=action==='complete'||action==='completePrecheck'?'Completing…':action==='donePrecheck'?'Saving…':action==='recall'?'Recalling…':'Calling…';
 // Prime audio from the staff member's click; TV devices still require "Enable / Test Sound".
 if(action==='call'||action==='recall'){
  armed=true;localStorage.setItem('tqSound','1');
  try{const A=window.AudioContext||window.webkitAudioContext;if(A){audio=audio||new A();audio.resume?.()}}catch{}
 }
 let original=win(i);
 try{
  if(action==='recall'&&original?.ticketId){
   if(remarksTimer)clearTimeout(remarksTimer);remarksTimer=null;
   await remarksSaveQueue.catch(()=>false);
  }
  if((action==='complete'||action==='completePrecheck')&&original?.ticketId){
   if(remarksTimer)clearTimeout(remarksTimer);remarksTimer=null;
   const remarks=$('windowRemarks')?.value??original.remarks??'';
   const saved=await queueRemarksSave(i,original.ticketId,remarks);
   if(!saved)return;
   original=win(i)||original;
  }
  const args=['complete','completePrecheck','donePrecheck'].includes(action)?{window:i,ticketId:original?.ticketId||''}:{window:i};
  const result=await operate(action,args,reply=>{
   if(action==='call'||action==='recall'){
    const ticket=reply.ticket;
    if(ticket){
     S.windows={...(S.windows||{}),[key]:ticket};
     if(action==='call'){
      S.waiting=(S.waiting||[]).filter(x=>x.ticketId!==ticket.ticketId);
      S.precheckDone=(S.precheckDone||[]).filter(x=>x.ticketId!==ticket.ticketId);
     }
     if(action==='recall'){
      if(remarksTimer)clearTimeout(remarksTimer);remarksTimer=null;
      remarksDraft={ticketId:ticket.ticketId,value:''};
      remarksSaved={ticketId:ticket.ticketId,value:''};
      remarksQueued={ticketId:'',value:''};
     }
     last[i]=ticket.ticketId+'|'+ticket.calledAt;
     announce(ticket,i);
    }
   }else if(action==='donePrecheck'){
    S.windows={...(S.windows||{}),[key]:null};
    last[i]='';
    const done=reply.ticket;
    if(done)S.precheckDone=[done,...(S.precheckDone||[]).filter(x=>x.ticketId!==done.ticketId)];
   }else if(action==='complete'){
    S.windows={...(S.windows||{}),[key]:null};
    last[i]='';
    const finished=reply.ticket||original;
    if(finished&&!(S.completed||[]).some(x=>x.ticketId===finished.ticketId))
      S.completed=[{...finished,status:'COMPLETED',recruiter:finished.recruiter||S.recruiters?.[key]||'',completedAt:finished.completedAt||new Date().toISOString()},...(S.completed||[])];
   }else if(action==='completePrecheck'){
    S.windows={...(S.windows||{}),[key]:null};
    last[i]='';
    const finished=reply.ticket||original;
    S.precheckDone=(S.precheckDone||[]).filter(x=>x.ticketId!==finished?.ticketId);
    if(finished&&!(S.completed||[]).some(x=>x.ticketId===finished.ticketId))
      S.completed=[{...finished,status:'COMPLETED',recruiter:'',completedAt:finished.completedAt||new Date().toISOString()},...(S.completed||[])];
    remarksDraft={ticketId:'',value:''};remarksSaved={ticketId:'',value:''};remarksQueued={ticketId:'',value:''};
   }
   staffSignature='';windowSignature='';render();
  });
  if(result){
   const number=result.ticket?.queueNo||original?.queueNo||'';
   const message=action==='complete'?'Completed '+number+' and saved to the queue.':
    action==='completePrecheck'?'Completed '+number+' directly from Pre Checking and saved to Completed Queue.':
    action==='donePrecheck'?'Finished Pre-check for '+number+'. Added it to Done Pre-check until a window is available.':
    action==='recall'?'Recalled '+number+' (3 voice announcements).':'Called '+number+' (3 voice announcements).';
   staffMessage(message,'ok');
  }
 }finally{
  activeWindowActions.delete(key);
  staffSignature='';staff();
 }
}
async function transferTicket(source,target,transaction){
 if(!ready())return;
 if(!PRECHECK_TRANSFER_VERSIONS.has(S.version)){staffMessage('Deploy Federation v13 MySQL service to enable Pre Checking transfers.','err');return}
 if(!source||!target||source===target)return;
 const keys=[String(source),String(target)];
 if(keys.some(key=>activeWindowActions.has(key)))return;
 keys.forEach(key=>activeWindowActions.add(key));
 staffSignature='';staff();
 try{
  const result=await operate('transfer',{window:source,targetWindow:target,transaction},reply=>{
   const ticket=reply.ticket;
   if(!ticket)return;
   S.windows={...(S.windows||{}),[String(source)]:null,[String(target)]:ticket};
   last[source]='';last[target]='';
   staffSignature='';windowSignature='';render();
  });
  if(result)staffMessage('Transferred '+(result.ticket?.queueNo||'the ticket')+' to Window '+target+'.','ok');
 }finally{
  keys.forEach(key=>activeWindowActions.delete(key));
  staffSignature='';staff();
 }
}
async function assignTx(i,transaction){
  if(!ready())return;
  const old=S.assignments?.[String(i)]||'ALL';
  // Preserve the current queue and sessions while only the assignment changes.
  if(old===transaction)return;
  const payload=Array.isArray(transaction)?{window:i,transactions:transaction}:{window:i,transaction};
 const result=await operate('setWindowTx',payload);
  if(!result){staffSignature='';staff();return}
  S.assignments={...(S.assignments||{}),[String(i)]:transaction};
  staffSignature='';staff();
}
$('announcementInput').oninput=()=>{dirty=true;$('announcementCount').textContent=$('announcementInput').value.length.toLocaleString('en-US')+' / 2,500 characters'};
function announcementParts(value,maxEncoded=1000){
  const parts=[];let current='',encoded=0;
  for(const char of value){
    const size=encodeURIComponent(char).length;
    if(current&&encoded+size>maxEncoded){parts.push(current);current='';encoded=0}
    current+=char;encoded+=size;
  }
  if(current)parts.push(current);
  return parts;
}
async function saveAnnouncement(value){
  const message=String(value||'').trim();
  if(!message||message.length>2500){error(Error('Announcement must contain 1–2,500 characters.'),true);return}
  if(S.version==='federation-v7'&&message.length>280){error(Error('Deploy Federation v8 MySQL service to save announcements longer than 280 characters.'),true);return}
  if(!ready())return;
  const btn=$('announcementSave');btn.disabled=true;btn.textContent='Saving…';
  try{
    const chunks=S.version!=='federation-v7'?announcementParts(message):[message];
    let result;
    if(chunks.length===1)result=await jp('setAnnouncement',{message});
    else{
      const batch=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
      for(let offset=0;offset<chunks.length;offset+=4){
        const part=chunks.slice(offset,offset+4);
        const responses=await Promise.all(part.map((chunk,i)=>jp('announcementChunk',{batch,index:offset+i,total:chunks.length,chunk})));
        for(const r of responses)if(!r.ok)throw Error(r.error||'Announcement upload failed.');
      }
      result=await jp('setAnnouncement',{batch,total:chunks.length});
    }
    if(!result?.ok)throw Error(result?.error||'Announcement could not be saved.');
    S.announcement=result.announcement;dirty=false;$('announcementInput').value=result.announcement;tv();announceEditor();
    status('Announcement saved and synchronized with MySQL.','ok');
    await refresh(true);
  }catch(e){error(e,true)}finally{btn.disabled=false;btn.textContent='Save Announcement'}
}
$('guideEdit').onclick=()=>{
 const showing=$('guideEditor').classList.contains('hide');
 $('guideEditor').classList.toggle('hide',!showing);
 if(showing){guideDirty=false;$('guideText').value=currentQueueGuide();$('guideText').focus()}
};
$('guideCancel').onclick=()=>{guideDirty=false;$('guideEditor').classList.add('hide');guideEditor()};
$('guideText').oninput=()=>{guideDirty=true};
$('guideSave').onclick=async()=>{
 const value=$('guideText').value.trim();
 if(!value||value.length>1300){
   $('guideStatus').textContent='Enter 1–1,300 characters for the instructions.';return;
 }
 const btn=$('guideSave');btn.disabled=true;
 try{
   if(!connectionHealthy||S.queueGuideSupported!==true){
     try{localStorage.setItem('tqQueueGuideLocalDraft',value)}
     catch{throw Error('Browser storage is disabled. The instructions could not be saved locally.')}
     S.queueGuide=value;guideDirty=false;
     $('guideEditor').classList.add('hide');
     $('guideStatus').textContent='Saved on this device only. To synchronize instructions across TV devices, deploy the updated MySQL service Code.gs.';
     return;
   }
   const result=await jp('setQueueGuide',{message:value});
   if(!result.ok)throw Error(result.error||'Unable to save instructions.');
   S.queueGuide=result.queueGuide;guideDirty=false;
   try{localStorage.removeItem('tqQueueGuideLocalDraft')}catch{}
   $('guideEditor').classList.add('hide');
   $('guideStatus').textContent='Queue instructions saved to the shared MySQL database for TV playback.';
   await refresh(true);
 }catch(e){
   $('guideStatus').textContent='Unable to synchronize instructions. '+String(e.message||e);
 }finally{btn.disabled=false}
};
$('guidePlay').onclick=async()=>{
 const btn=$('guidePlay');
 if(btn.disabled)return;
 const preview=()=>{
   if(!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined')return false;
   armed=true;
   try{localStorage.setItem('tqSound','1')}catch{}
   return speakQueueInstructions(currentQueueGuide());
 };
 if(!connectionHealthy||S.queueGuideSupported!==true){
   if(localTvChannel&&Date.now()-lastLocalTvSeen<16000){
     localTvChannel.postMessage({type:'play-instructions',text:currentQueueGuide(),sentAt:Date.now()});
     $('guideStatus').textContent='Sent to an open TV Display tab on this browser. Enable/Test Sound must have been clicked on that TV tab. For a TV on a different device, deploy the updated MySQL service.';
     return;
   }
   const played=preview(); // Starts inside the click so browser voice is allowed.
   $('guideStatus').textContent=played?
     'Instructions are playing on THIS device. Playback on a separate TV requires the updated MySQL service deployment and enabled TV sound.':
     'Cannot play audio on this device. Enable browser speech/audio and deploy the updated MySQL service for remote TV playback.';
   return;
 }
 btn.disabled=true;btn.textContent='Sending to TV…';
 try{
   const result=await jp('playQueueGuide');
   if(!result.ok)throw Error(result.error||'TV playback could not be requested.');
   $('guideStatus').textContent='Instruction broadcast sent to the TV. The TV browser must be open with sound enabled for speech to play.';
   await refresh(true);
 }catch(e){
   const played=preview();
   $('guideStatus').textContent=played?
     'Remote TV playback failed; playing the instructions on THIS device instead. Check the latest MySQL service deployment and the TV audio settings.':
     'Remote TV playback failed and this browser cannot provide audio. Check the MySQL service deployment.';
 }finally{
   btn.disabled=false;btn.textContent='Play Queue Instructions on TV';
 }
};
$('announcementSave').onclick=()=>saveAnnouncement($('announcementInput').value);
$('announcementReset').onclick=()=>saveAnnouncement(DEFAULT);
$('addWin').onclick=()=>operate('addWindow');
$('cancelWindow').onclick=()=>{$('windowEditor').classList.add('hide');$('editWindowTxMenu').classList.add('hide');$('editWindowTxToggle').setAttribute('aria-expanded','false');editWindow=0};
$('editWindowTxToggle').onclick=()=>{const menu=$('editWindowTxMenu'),open=menu.classList.contains('hide');menu.classList.toggle('hide');$('editWindowTxToggle').setAttribute('aria-expanded',String(open))};
document.addEventListener('click',event=>{if(!event.target.closest('#editWindowTx')){$('editWindowTxMenu').classList.add('hide');$('editWindowTxToggle').setAttribute('aria-expanded','false')}});
$('saveWindow').onclick=async()=>{
  const i=editWindow,selected=editWindowTxs.slice(),recruiter=$('editRecruiter').value.trim();
  if(!i)return;
  if(!selected.length){status('Select at least one assigned transaction.','err');return}
  if(selected.length>1&&!PRECHECK_TRANSFER_VERSIONS.has(S.version)){status('Deploy Federation v13 MySQL service before saving multiple assigned transactions.','err');return}
  const assignment=selected.includes('ALL')?'ALL':selected.length===1?selected[0]:selected;
  const payload={window:i,recruiter};
  if(assignment==='ALL')payload.transaction='ALL';
  else if(Array.isArray(assignment))payload.transactions=assignment;
  else payload.transaction=assignment;
  const save=$('saveWindow');save.disabled=true;save.textContent='Saving…';
  try{
    const result=await operate('saveWindow',payload,()=>{
      S.assignments={...(S.assignments||{}),[String(i)]:assignment};
      S.recruiters={...(S.recruiters||{}),[String(i)]:recruiter};
      staffSignature='';render();
    });
    if(result){$('windowEditor').classList.add('hide');$('editWindowTxMenu').classList.add('hide');$('editWindowTxToggle').setAttribute('aria-expanded','false');editWindow=0;if(page==='staff')staffMessage('Window '+i+' saved to MySQL.','ok');else status('Window '+i+' saved to MySQL.','ok')}
  }finally{save.disabled=false;save.textContent='Save Changes'}
};
$('cancelTx').onclick=()=>{$('txEditor').classList.add('hide');editTxCode=''};
$('saveTx').onclick=async()=>{
  const code=editTxCode,name=$('editTxName').value.trim();
  if(!code)return;
  const btn=$('saveTx');btn.disabled=true;
  try{
    const result=await operate('editTx',{code,name},()=>{
      S.transactionTypes=(S.transactionTypes||[]).map(x=>x.code===code?{...x,name}:x);
      S.transactions=(S.transactions||[]).map(x=>x.code===code?{...x,name}:x);
      staffSignature='';render();
    });
    if(result){$('txEditor').classList.add('hide');editTxCode='';status('Transaction '+code+' saved to MySQL.','ok')}
  }finally{btn.disabled=false}
};
for(const key of ['wait','precheckDone','completed'])for(const side of ['Prev','Next']){
  $(key+side).onclick=()=>{
   const delta=side==='Next'?1:-1;
   if(key==='wait')waitPage+=delta;else if(key==='precheckDone')precheckDonePage+=delta;else completedPage+=delta;
   queueTables();
  };
}
$('openAddTx').onclick=()=>{
 const editor=$('txAddEditor'),isOpening=editor.classList.contains('hide');
 editor.classList.toggle('hide',!isOpening);
 $('openAddTx').setAttribute('aria-expanded',String(isOpening));
 $('openAddTx').textContent=isOpening?'Close':'Add Transaction Type';
 if(isOpening)$('newCode').focus();
};
$('addTx').onclick=async()=>{
  const code=$('newCode').value.trim().toUpperCase(),name=$('newName').value.trim();
  if(!/^[A-Z0-9]{2,6}$/.test(code)||!name){error(Error('Enter a 2–6 character transaction code and a transaction name.'));return}
  const b=$('addTx');b.disabled=true;b.textContent='Saving…';
  try{
    const result=await operate('addTx',{code,name},res=>{
      const tx={...res.transaction,active:true,sort:(S.transactionTypes||[]).length+1};
      S.transactionTypes=[...(S.transactionTypes||[]),tx];
      S.transactions=[...(S.transactions||[]),tx];
      render();
    });
    if(result){
      $('newCode').value='';$('newName').value='';
      $('txAddEditor').classList.add('hide');
      $('openAddTx').setAttribute('aria-expanded','false');
 $('openAddTx').textContent='Add Transaction Type';
      status('Transaction '+code+' saved.','ok');
    }
  }finally{b.disabled=false;b.textContent='Add Transaction Type'}
};
$('api').value=url();
$('refresh').onclick=()=>refresh();
$('sound').onclick=()=>{
 armed=true;localStorage.setItem('tqSound','1');ding();
 if('speechSynthesis' in window){
  try{
   speechSynthesis.cancel();
   const test=new SpeechSynthesisUtterance('TIPON queue announcement system is ready.');
   test.rate=.92;test.lang='en-PH';
   speechSynthesis.speak(test);
  }catch{}
 }
 status('Sound and voice announcements enabled on this device. Queue calls will be spoken three times.','ok');
};
$('save').onclick=()=>{const v=$('api').value.trim();if(!valid(v)){error(Error('Enter a valid https://script.google.com/.../exec URL.'));return}localStorage.setItem('tqApi',v);qrUrl='';refresh()};
$('reconnect').onclick=()=>{
  const official=String(C.backendUrl||'');
  if(!valid(official)){error(Error('Default MySQL service URL is missing. Ask the project owner to restore config.js.'));return}
  localStorage.removeItem('tqApi');
  try{
    const active=new URL(window.location.href);
    active.searchParams.delete('api');
    history.replaceState(null,'',active.pathname+active.search+active.hash);
  }catch(e){}
  $('api').value=official;qrUrl='';S.version='';connectionHealthy=false;
  status('Rechecking the official MySQL service deployment. If the connection still fails, redeploy Code.gs in Google MySQL service.','');
  void refresh(false);
};
$('test').onclick=async()=>{try{const r=await jp('health');if(!r.ok)throw Error(r.error);if(!COMPATIBLE.has(r.version))throw Error('Backend is '+(r.version||'outdated')+'. Deploy the latest Code.gs.');status('Backend verified • '+r.version+' • '+r.windows+' service windows.'+(r.version!==REQUIRED?' Update to v14 for direct Pre Checking completion.':''),'ok');await refresh(true)}catch(e){error(e)}};
$('clear').onclick=()=>{localStorage.removeItem('tqApi');$('api').value='';S.version='';qrUrl='';status('Connection cleared.','err');qr()};
$('backToWindows').onclick=()=>openStaffWindow(0);
$('completedDateFilter').addEventListener('change',()=>{completedFilterDate=$('completedDateFilter').value;completedPage=0;pdfStatusRequest='';tableSignature.completed='';queueTables()});
$('completedTransactionFilter').addEventListener('change',()=>{completedFilterTransaction=$('completedTransactionFilter').value;completedPage=0;pdfStatusRequest='';tableSignature.completed='';queueTables()});
$('ct').addEventListener('change',event=>{const input=event.target.closest('[data-pdf-select]');if(!input)return;if(input.checked)completedPdfSelection.add(input.value);else completedPdfSelection.delete(input.value);bindCompletedPdfControls(filteredCompleted())});
$('onlineQueueRefresh').onclick=()=>void refreshOnlineQueue(true);
$('onlineQueueBody').addEventListener('click',event=>{
  const button=event.target.closest('[data-online-view]');
  if(button)void openApplicantDocuments(button.dataset.onlineView,false);
});
$('ct').addEventListener('click',event=>{
  const button=event.target.closest('[data-doc-upload]');
  if(button)void openApplicantDocuments(button.dataset.docUpload,true);
});
const full=$('fullscreen');
function reflect(){full.setAttribute('aria-pressed',document.fullscreenElement===$('display')?'true':'false')}
full.onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('display').requestFullscreen()}catch(e){error(e,true)}};
document.addEventListener('fullscreenchange',()=>{
  reflect();
  renderWaitingBoards();
  // Switching into TV mode refreshes the screen and enters the faster polling cadence.
  schedulePoll(250);
});
function clock(){
  const now=new Date();
  const time=now.toLocaleTimeString('en-PH',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true});
  const date=now.toLocaleDateString('en-PH',{timeZone:'Asia/Manila',weekday:'long',year:'numeric',month:'long',day:'numeric'}).toUpperCase();
  $('clock').textContent=time;$('fullscreenTime').textContent=time;
  $('headerDay').textContent=date;$('fullscreenDate').textContent=date;
}
clock();setInterval(clock,1000);
setInterval(()=>{if(page==='display'&&!document.hidden)renderWaitingBoards()},1000);
window.addEventListener('resize',renderWaitingBoards);
let storedView='display';
try{storedView=sessionStorage.getItem('tqLastView')||'display'}catch(e){}
const requested=new URLSearchParams(location.search).get('view');
view(['display','staff','setup'].includes(requested)?requested:
     ['display','staff','setup'].includes(storedView)?storedView:'display');
render();
void refresh(false);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(pollTimer!==null)clearTimeout(pollTimer);
    pollTimer=null;
  }else{
    refreshFailures=0;
    pollOnResume();
  }
});
window.addEventListener('focus',pollOnResume);
window.addEventListener('online',()=>{refreshFailures=0;pollOnResume()});

function bindCaptureDevices(formDialog, canvas) {
 const camera=$('tiponCamera'), video=camera.querySelector('video'), source=$('cameraSource');
 let stream, generation=0, tablet, previous;
 function stopCamera(){
  generation++;
  stream?.getTracks().forEach(track=>track.stop());
  stream=null;
  video.srcObject=null;
 }
 async function preview(id){
  stopCamera();
  const token=generation;
  try {
   const next=await navigator.mediaDevices.getUserMedia({video:id?{deviceId:{exact:id}}:true,audio:false});
   if(token!==generation||!camera.open){next.getTracks().forEach(t=>t.stop());return}
   stream=next;
   video.srcObject=next;
   const devices=await navigator.mediaDevices.enumerateDevices();
   if(token!==generation)return;
   source.replaceChildren(...devices.filter(d=>d.kind==='videoinput').map((d,i)=>new Option(d.label||'Camera '+(i+1),d.deviceId)));
   source.value=next.getVideoTracks()[0].getSettings().deviceId;
  }catch(err){if(token===generation){camera.close();tiponStatus('Unable to open camera. '+err.message,true)}}
 }
 $('openCamera').onclick=()=>{$('portraitStatus').textContent='';camera.showModal();preview()};
 source.onchange=()=>preview(source.value);
 $('closeCamera').onclick=()=>camera.close();
 camera.addEventListener('close',stopCamera);
 let portraitModel;
 async function whitenPortrait(photo){
  const base='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
  if(!portraitModel)portraitModel=import(base+'/vision_bundle.mjs').then(async sdk=>sdk.ImageSegmenter.createFromOptions(await sdk.FilesetResolver.forVisionTasks(base+'/wasm'),{
   baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite'},
   runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false
  })).catch(error=>{portraitModel=null;throw error});
  const model=await portraitModel;
  model.segment(photo,result=>{
   const mask=result.confidenceMasks[0],background=mask.getAsFloat32Array();
   const ctx=photo.getContext('2d'),pixels=ctx.getImageData(0,0,photo.width,photo.height);
   for(let y=0;y<photo.height;y++)for(let x=0;x<photo.width;x++){
    const b=background[Math.floor(y*mask.height/photo.height)*mask.width+Math.floor(x*mask.width/photo.width)];
    const alpha=Math.min(1,Math.max(0,(b-.15)/.7));
    const i=4*(y*photo.width+x);
    for(let c=0;c<3;c++)pixels.data[i+c]=(1-alpha)*((pixels.data[i+c]-128)*1.05+135)+alpha*255;
   }
   ctx.putImageData(pixels,0,0);
  });
 }
 $('takePhoto').onclick=async()=>{
  if(!video.videoWidth||!stream)return;
  const photo=document.createElement('canvas');
  photo.width=Math.min(1024,video.videoWidth);
  photo.height=Math.round(photo.width*video.videoHeight/video.videoWidth);
  photo.getContext('2d').drawImage(video,0,0,photo.width,photo.height);
  const token=generation;
  $('takePhoto').disabled=true;
  $('portraitStatus').textContent='Preparing your photo…';
  try{await whitenPortrait(photo)}
  catch{if(camera.open&&token===generation)$('portraitStatus').textContent='Photo processing failed. Check your connection and take the photo again.';return}
  finally{$('takePhoto').disabled=false}
  if(!camera.open||token!==generation)return;
  $('portraitStatus').textContent='';
  tiponPhotoData=photo.toDataURL('image/jpeg',0.82);
  $('tiponPhotoPreview').src=tiponPhotoData;
  $('tiponPhotoPreview').hidden=false;
  $('tiponPhotoSaved').textContent='Photo captured.';
  camera.close();
 };
 const button=$('connectStu');
 function ink(event){
  if(!formDialog.open||![1,0x34].includes(event.reportId)||event.data.byteLength<6)return;
  if(!(event.data.getUint8(0)&2)){previous=null;return}
  const x=event.data.getUint16(2)*canvas.width/10800,y=event.data.getUint16(4)*canvas.height/6480;
  const ctx=canvas.getContext('2d');
  ctx.lineWidth=3;ctx.lineCap='round';ctx.beginPath();
  ctx.moveTo(previous?.x??x-0.1,previous?.y??y);ctx.lineTo(x,y);ctx.stroke();
  previous={x,y};tiponSignatureDirty=true;
 }
 async function release(){
  const device=tablet;tablet=null;previous=null;
  if(device){device.removeEventListener('inputreport',ink);
   if(device.opened){try{await device.sendFeatureReport(0x20,new Uint8Array([0]))}catch{}try{await device.close()}catch{}}}
  button.disabled=false;button.textContent='Connect to STU-540';
 }
 button.onclick=async()=>{
  if(!navigator.hid){tiponStatus('Open the form in a browser with USB HID support.',true);return}
  button.disabled=true;
  try{
   const [device]=await navigator.hid.requestDevice({filters:[{vendorId:0x056a,productId:0x00a8}]});
   if(!device||!formDialog.open){button.disabled=false;return}
   tablet=device;await device.open();
   await device.sendFeatureReport(0x20,new Uint8Array([0]));
   await device.sendFeatureReport(0x21,new Uint8Array([1]));
   if(!formDialog.open){await release();return}
   device.addEventListener('inputreport',ink);
   button.textContent='STU-540 connected';
  }catch(err){await release();tiponStatus('Unable to connect the STU-540. '+err.message,true)}
 };
 $('clearTiponSignature').addEventListener('click',()=>{previous=null;if(tablet?.opened)tablet.sendFeatureReport(0x20,new Uint8Array([0])).catch(()=>tiponStatus('Unable to clear the signature pad.',true))});
 navigator.hid?.addEventListener('disconnect',e=>{if(e.device===tablet)release()});
 formDialog.addEventListener('close',()=>{if(camera.open)camera.close();release()});
}
})();
