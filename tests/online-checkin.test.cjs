const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class Sheet{
 constructor(rows=[]){this.rows=rows;}
 getLastRow(){return this.rows.length;}
 getRange(r,c,n=1,w=1){const self=this;return {getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:w},(_,j)=>self.rows[r-1+i]?.[c-1+j]??'')),getDisplayValues(){return this.getValues().map(row=>row.map(String));},getValue(){return this.getValues()[0][0];},getDisplayValue(){return String(this.getValue());},setValues(values){values.forEach((row,i)=>row.forEach((v,j)=>{self.rows[r-1+i]??=[];self.rows[r-1+i][c-1+j]=v;}));return this;},setValue(v){return this.setValues([[v]]);},createTextFinder(value){return {matchEntireCell(){return this;},findNext(){const i=self.rows.findIndex((row,i)=>i>=r-1&&i<r-1+n&&String(row[c-1])===value);return i<0?null:{getRow:()=>i+1};}};}};}
 appendRow(row){this.rows.push(row);}
 getDataRange(){return this.getRange(1,1,this.rows.length,Math.max(...this.rows.map(row=>row.length)));}
}
function fixture(){
 const row=['app-1','digest','2026-12-03','NH','Test Applicant','{}','Queued','',3,'OLNH-000003'];
 const apps=new Sheet([Array(10).fill('Header'),row.slice()]),queue=new Sheet([Array(20).fill('Header')]),docs=new Sheet([['Application','File ID','Filename']]);
 const sheets={QUEUE:queue,ONLINE_RECORDS:apps,ONLINE_DOCUMENTS:docs,ONLINE_MESSAGES:new Sheet([['Application']]),ONLINE_APPLICATIONS:new Sheet([['Application ID']])};
 let authorized=true,flushes=0,locks=0;
 const context={console,CFG:{queue:'QUEUE'},PropertiesService:{getScriptProperties:()=>({getProperty:()=>''})},ScriptApp:{getService:()=>({getUrl:()=>''})},CacheService:{getScriptCache:()=>({removeAll:()=>{}})},SpreadsheetApp:{flush:()=>flushes++},LockService:{getScriptLock:()=>({waitLock:()=>locks++,releaseLock:()=>locks--})},Logger:{log:()=>{}},Session:{getActiveUser:()=>({getEmail:()=>''})}};
 vm.createContext(context);vm.runInContext(fs.readFileSync('apps-script/Online.gs','utf8'),context);
 const book={getSheetByName:name=>sheets[name]};
 Object.assign(context,{ss_:()=>book,day_:()=> '2026-12-03',dayCell_:v=>String(v),findTx_:()=>({name:'New Hire'}),saveOnlineApplicantAnswers_:()=>{},logEvent_:()=>{},onlineStaff_:()=>{if(!authorized)throw Error('Unauthorized');return 'staff@example.com';},onlineMergeSheetAnswers_:r=>r,onlineFiles_:()=>[{getId:()=> 'file-1',getName:()=> 'requirements.pdf'}]});
 return {context,book,apps,queue,docs,row,unauthorize:()=>authorized=false,locks:()=>locks,flushes:()=>flushes};
}
test('office Done moves online applicant directly to prechecked waiting and retries do not duplicate',()=>{
 const f=fixture();const result=f.context.onlineQueue('checkInNumber',{number:' olnh-000003 '});
 assert.equal(result.number,'OLNH-000003');assert.equal(f.queue.rows.length,2);assert.equal(f.queue.rows[1][8],'WAITING');assert.equal(f.queue.rows[1][16],'YES');assert.equal(f.apps.rows[1][6],'Arrived');
 const again=f.context.onlineQueue('checkInNumber',{number:'OLNH-000003'});assert.equal(again.alreadyCheckedIn,true);assert.equal(f.queue.rows.length,2);assert.equal(f.locks(),0);
 const listed=f.context.onlineQueue('list',{});assert.equal(listed[0].onsiteDone,true);
});
test('unknown queue number does not create or expose an applicant',()=>{const f=fixture();assert.throws(()=>f.context.onlineQueue('checkInNumber',{number:'OLNH-999999'}),/not found/);assert.equal(f.queue.rows.length,1);assert.equal(f.locks(),0);});
test('completed historical online queues stay excluded even on another date',()=>{const f=fixture();f.queue.rows.push(['app-1','2026-12-01','','OLNH-000003','NH','','','','COMPLETED','','','','','','','','YES']);assert.equal(f.context.onlineQueue('list',{})[0].onsiteDone,true);assert.equal(f.context.onlineQueue('checkInNumber',{number:'OLNH-000003'}).alreadyCheckedIn,true);assert.equal(f.queue.rows.length,2);});
test('uploads require authorized staff and a completed ticket',()=>{const f=fixture();assert.throws(()=>f.context.onlineQueue('uploadDocuments',{id:'app-1',files:[{}]}),/Completed Queue/);f.queue.rows.push(['app-1','','','','','','','','COMPLETED']);const out=f.context.onlineQueue('uploadDocuments',{id:'app-1',files:[{}]});assert.equal(out.ok,true);assert.equal(f.docs.rows.length,2);f.unauthorize();assert.throws(()=>f.context.onlineQueue('getDocuments',{id:'app-1'}),/Unauthorized/);assert.throws(()=>f.context.onlineQueue('download',{id:'app-1',file:'file-1'}),/Unauthorized/);});
test('download cannot request a file belonging to another applicant',()=>{const f=fixture();f.docs.rows.push(['different-app','other-file','private.pdf']);assert.throws(()=>f.context.onlineQueue('download',{id:'app-1',file:'other-file'}),/unavailable/);});
test('submit issues a queue number immediately and same-token retry reuses it',()=>{
 const f=fixture();f.context.onlineDigest_=()=> 'new-digest';f.context.Utilities={getUuid:()=> 'new-app'};
 f.context.onlineFields_=()=>[{id:'first',title:'First Name',required:true,choices:[]},{id:'last',title:'Last Name',required:true,choices:[]},{id:'email',title:'Email / Gmail Address',required:true,choices:[]}];
 f.context.onlineWrite_=(sheet,row)=>sheet.appendRow(row);
 const input={token:'a'.repeat(64),transaction:'NH',answers:{first:'Test',last:'Applicant',email:'test@example.com'},files:[{}]};
 const result=f.context.onlineQueue('submit',input);assert.equal(result.number,'OLNH-000004');assert.equal(f.apps.rows[2][6],'Queued');
 assert.equal(f.context.onlineQueue('submit',input).number,'OLNH-000004');assert.equal(f.apps.rows.length,3);
});
