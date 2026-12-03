/* tipón TAWAG public recruitment/member registration; no staff navigation. */
(()=>{'use strict';
const $=id=>document.getElementById(id),C=window.TIPON_CONFIG||{},VERSION='federation-v14',COMPATIBLE=new Set(['federation-v7','federation-v8','federation-v9','federation-v10','federation-v11','federation-v12','federation-v13','federation-v14']);
let service='recruitment',seq=0,memberAvailable=true,servicesLoaded=false,recruitmentAvailable=false,submitting=false,servicesStarted=false;
const apiUrl=()=>{
  const candidates=[new URLSearchParams(location.search).get('api'),localStorage.getItem('tqApi'),C.backendUrl];
  return candidates.find(value=>value&&value!==C.previousBackendUrl)||'';
};
function valid(url){try{const u=new URL(url);return u.origin==='https://script.google.com'&&u.pathname.endsWith('/exec')}catch{return false}}
function message(text,ok=false){const e=$('message');e.textContent=String(text);e.className='message'+(ok?' ok':'')}
function clear(){const e=$('message');e.textContent='';e.classList.add('hide')}
function updateSubmitAvailability(){
 const first=$('firstName').value.trim(),last=$('lastName').value.trim();
 const ready=!submitting&&servicesLoaded&&Boolean(first&&last)&&(service==='recruitment'
  ? recruitmentAvailable&&Boolean($('transaction').value&&$('position').value.trim())
  : memberAvailable&&Boolean($('concern').value.trim()));
 $('submit').disabled=!ready;
}
function jp(action,params={}){return new Promise((resolve,reject)=>{
 if(!valid(apiUrl()))return reject(Error('Queuing system connection is not configured. Please ask the reception staff for assistance.'));
 const cb='__tiponJoin'+Date.now()+(++seq),tag=document.createElement('script');let done=false;
 const timer=setTimeout(()=>finish(Error('Connection timed out. Please notify reception staff.')),16000);
 function finish(err,result){if(done)return;done=true;clearTimeout(timer);delete window[cb];tag.remove();err?reject(err):resolve(result)}
 window[cb]=result=>finish(null,result);tag.onerror=()=>finish(Error('Could not connect to the queue server.'));
 const u=new URL(apiUrl());u.searchParams.set('action',action);u.searchParams.set('callback',cb);
 Object.entries(params).forEach(([key,val])=>u.searchParams.set(key,String(val??'')));
 tag.src=u.href;document.head.appendChild(tag);
})}
function choose(next){
 if(next==='member'&&!memberAvailable){message('Member Concern is currently unavailable. Please ask reception staff.');return}
 service=next;const recruitment=service==='recruitment';
 $('chooseRecruitment').classList.toggle('chosen',recruitment);
 $('chooseMember').classList.toggle('chosen',!recruitment);
 $('chooseRecruitment').setAttribute('aria-pressed',String(recruitment));
 $('chooseMember').setAttribute('aria-pressed',String(!recruitment));
 $('transactionField').classList.toggle('hide',!recruitment);
 $('positionField').classList.toggle('hide',!recruitment);
 $('concernOptions').classList.toggle('hide',recruitment);
 $('position').required=recruitment;$('transaction').required=recruitment;$('concern').required=!recruitment;
 $('submit').textContent='GET QUEUE NUMBER';clear();updateSubmitAvailability();
}
$('onlineAppliedYes').onclick=()=>{
 $('onlineChoice').classList.add('hide');
 $('onlineCheckInForm').classList.remove('hide');
 $('entry').classList.add('hide');
 $('progressSteps').classList.add('hide');
 $('onlineQueueNumber').focus();
};
$('onlineAppliedNo').onclick=()=>{
 $('onlineCheckIn').classList.add('hide');
 $('entry').classList.remove('hide');
 $('progressSteps').classList.remove('hide');
 $('step1').classList.add('on');$('step2').classList.remove('on');
 clear();choose('recruitment');
 if(!servicesStarted){servicesStarted=true;void loadTransactions();}
};
$('backToOnlineChoice').onclick=()=>{
 $('entry').classList.add('hide');
 $('progressSteps').classList.add('hide');
 $('onlineCheckIn').classList.remove('hide');
 $('onlineChoice').classList.remove('hide');
 $('onlineCheckInForm').classList.add('hide');
 const status=$('onlineCheckInStatus');
 status.textContent='';status.className='message hide';
 $('onlineQueueNumber').disabled=false;
 $('onlineCheckInDone').disabled=false;
 $('onlineCheckInBack').classList.remove('hide');
 $('onlineCheckInDone').textContent='Done';
 window.scrollTo({top:0,behavior:'smooth'});
};
$('onlineCheckInBack').onclick=()=>{
 $('onlineCheckInForm').classList.add('hide');
 $('onlineChoice').classList.remove('hide');
 $('onlineQueueNumber').value='';
 $('onlineQueueNumber').disabled=false;
 $('onlineCheckInDone').disabled=false;
 $('onlineCheckInStatus').className='message hide';
 $('onlineCheckInStatus').textContent='';
};
$('onlineCheckInForm').onsubmit=async event=>{
 event.preventDefault();
 const button=$('onlineCheckInDone'),status=$('onlineCheckInStatus');
 if(button.disabled)return;
 let completed=false;
 button.disabled=true;button.textContent='Checking in…';
 status.className='message hide';status.textContent='';
 try{
  if(typeof window.onlineRequest!=='function')throw Error('Online check-in connection is not ready. Please reload this page.');
  const number=$('onlineQueueNumber').value.trim().toUpperCase();
  if(!number)throw Error('Enter your online queue number.');
  const result=await window.onlineRequest('checkInNumber',{number});
  if(!result||result.ok===false||!result.number)throw Error(result?.error||'The queue number could not be checked in.');
  completed=true;
  $('onlineCheckInCompleteText').textContent=result.number+' — Check-in complete. Your queue is now in Done Pre-check. Please wait for your number to be called.';
  $('onlineCheckIn').classList.add('hide');
  $('entry').classList.add('hide');
  $('receipt').classList.add('hide');
  $('message').classList.add('hide');
  $('progressSteps').classList.add('hide');
  $('onlineCheckInComplete').classList.remove('hide');
  document.body.classList.add('checkin-complete-mode');
  document.title='Check-in Complete | tipón TAWAG';
  $('onlineCheckInOk').focus();
 }catch(error){
  status.className='message';
  status.textContent=error.message||'Check-in failed. Please try again.';
 }finally{
  button.textContent='Done';
  button.disabled=completed;
 }
};
$('onlineCheckInOk').onclick=()=>{
 const currentUrl=window.location.href;
 const button=$('onlineCheckInOk');
 button.disabled=true;button.textContent='Closing…';
 try{window.close()}catch(error){}
 window.setTimeout(()=>{
  if(window.closed)return;
  if(window.history.length>1){
   try{window.history.back()}catch(error){window.location.replace('about:blank')}
   window.setTimeout(()=>{
    if(!window.closed&&window.location.href===currentUrl)window.location.replace('about:blank');
   },500);
  }else{
   window.location.replace('about:blank');
  }
 },300);
};
$('chooseRecruitment').onclick=()=>choose('recruitment');
$('chooseMember').onclick=()=>choose('member');
function receipt(ticket,duplicate=false){
 $('entry').classList.add('hide');$('receipt').classList.remove('hide');$('receipt').classList.remove('finished');$('step2').classList.add('on');
 const completed=String(ticket.status||'').toUpperCase()==='COMPLETED';
 $('receiptTag').textContent=completed?'ALREADY SERVED TODAY':duplicate?'EXISTING QUEUE NUMBER':'QUEUE NUMBER CONFIRMED';
 $('receiptTitle').textContent=completed?'This transaction was already completed today':duplicate?'Your existing queue number':'Your queue number is ready';
 $('receiptCode').textContent=String(ticket.queueNo||'---');
 $('receiptText').textContent=completed?
  'This number has already been served today. For a different transaction, please select another service or ask the reception team.':
  'Please save your queue number and watch the TV Display for your assigned service window.';
 $('finishedNotice').classList.add('hide');
 clear();
}
$('another').onclick=()=>{
 $('receipt').classList.add('hide');$('receipt').classList.remove('finished');$('entry').classList.remove('hide');$('step2').classList.remove('on');
 $('finishedNotice').classList.add('hide');$('queueForm').reset();choose($('chooseRecruitment').disabled?'member':'recruitment');
};
$('done').onclick=()=>{
 // Browsers permit window.close() for script-opened pages only. A QR-opened tab may stay open.
 // Try synchronously from the user click, then show an accessible completion fallback.
 try{window.close()}catch{}
 if(window.closed)return;
 $('receipt').classList.add('finished');
 $('receiptTag').textContent='REGISTRATION COMPLETE';
 $('receiptTitle').textContent='Thank you. Your queue number is confirmed.';
 $('receiptText').textContent='Please keep your queue number and wait for it to be called at the TV Display.';
 $('finishedNotice').textContent='Registration finished. You may close this tab. Your queue number remains valid.';
 $('finishedNotice').classList.remove('hide');
};
$('queueForm').onsubmit=async event=>{
 event.preventDefault();clear();
 const button=$('submit');if(button.disabled)return;submitting=true;button.disabled=true;button.textContent='PLEASE WAIT…';
 try{
  const firstName=$('firstName').value.trim(),lastName=$('lastName').value.trim();
  const transaction=service==='recruitment' ? $('transaction').value : 'MC';
  const position=service==='recruitment' ? $('position').value.trim() : $('concern').value.trim();
  if(!firstName||!lastName||!position||(service==='recruitment'&&!transaction))
    throw Error('Complete your name, choose a recruitment transaction, and enter your position.');
  // One request instead of a health check plus registration. The backend validates and deduplicates applicants.
  const res=await jp('register',{firstName,lastName,position,transaction});
  if(!res.ok)throw Error(res.error||'Unable to generate your queue number.');
  if(!res.ticket||!res.ticket.queueNo)throw Error('The server returned no queue number. Please notify staff.');
  receipt(res.ticket,Boolean(res.duplicate));
 }catch(e){message(e.message)}
 finally{submitting=false;button.textContent='GET QUEUE NUMBER';updateSubmitAvailability()}
};
async function loadTransactions(){
 if(!valid(apiUrl())){servicesLoaded=false;updateSubmitAvailability();message('The queue is not configured. Please notify reception staff.');return}
 try{
  let res=await jp('publicConfig');
  // Existing Federation v7 backends can still register while the new Apps Script is being deployed.
  if(!res.ok&&/Unknown action/i.test(String(res.error||'')))res=await jp('state');
  if(!res.ok)throw Error(res.error||'Cannot retrieve transaction types.');
  const version=res.version||res.state?.version;
  if(version&&!COMPATIBLE.has(version))throw Error('The queuing system requires a backend update. Please contact reception.');
  const active=res.transactions||res.state?.transactions||[];
  memberAvailable=active.some(t=>t.code==='MC');
  $('chooseMember').disabled=!memberAvailable;
  $('chooseMember').setAttribute('aria-disabled',String(!memberAvailable));
  const tx=active.filter(t=>{
    const code=String(t.code||'').toUpperCase(),name=String(t.name||'').trim().toLowerCase().replace(/[ -]/g,'');
    return code!=='MC'&&code!=='PC'&&name!=='prechecking';
  });
  recruitmentAvailable=tx.length>0;servicesLoaded=true;
  $('chooseRecruitment').disabled=!recruitmentAvailable;
  if(tx.length){
    const select=$('transaction'),previous=select.value;select.textContent='';
    const placeholder=document.createElement('option');
    placeholder.value='';placeholder.textContent='Select recruitment transaction';placeholder.disabled=true;
    select.appendChild(placeholder);
    for(const item of tx){
      const o=document.createElement('option');o.value=item.code;o.textContent=item.code+' — '+item.name;
      select.appendChild(o);
    }
    select.value=previous&&tx.some(t=>t.code===previous)?previous:'';
  }else{
    const select=$('transaction');select.innerHTML='';
    const placeholder=document.createElement('option');
    placeholder.value='';placeholder.textContent='No recruitment transactions available';
    placeholder.disabled=true;placeholder.selected=true;select.appendChild(placeholder);
  }
  if(!tx.length&&!memberAvailable){$('submit').disabled=true;message('Recruitment and Member Concern registration are currently unavailable. Please ask staff.');return}
  if(!tx.length&&memberAvailable)choose('member');
  else if(!memberAvailable&&service==='member')choose('recruitment');
  clear();
  updateSubmitAvailability();
 }catch(e){servicesLoaded=false;updateSubmitAvailability();message('Could not load available services: '+e.message)}
}
['firstName','lastName','transaction','position','concern'].forEach(id=>{
 const field=$(id);if(!field)return;
 field.addEventListener('input',updateSubmitAvailability);
 field.addEventListener('change',updateSubmitAvailability);
});
// Start every new applicant entry without a selected transaction.
$('transaction').value='';
choose('recruitment');
})();
