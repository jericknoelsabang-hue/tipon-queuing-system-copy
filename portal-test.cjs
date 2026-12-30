const assert=require('node:assert/strict'),crypto=require('node:crypto')
const createPortal=require('./server.cjs')
let root={},stored=[]
const db={async getConnection(){return {
 async query(){return [[{payload:structuredClone(root)}]]},
 async execute(sql,args){
  if(sql.startsWith('UPDATE'))root=JSON.parse(args[0])
  if(sql.startsWith('INSERT INTO queue_private')){
   const [office,ticket,id,name,mime,body]=args
   stored=stored.filter(x=>x.office!==office||x.ticket!==ticket||x.id!==id)
   stored.push({office,ticket,id,name,mime,body})
  }
  if(sql.startsWith('SELECT'))return [stored.filter(x=>x.office===args[0]&&x.ticket===args[1]&&(args[2]?x.id===args[2]:x.mime!=='application/json')).map(x=>args[2]?x:{id:x.id,name:x.name})]
 },
 async beginTransaction(){}, async rollback(){},async commit(){},release(){}
}}}
const pw=crypto.randomUUID(),salt=crypto.randomUUID()
const app=createPortal(db,{ADMIN_HASH:salt+'.'+crypto.scryptSync(pw,salt,64).toString('hex')})
const server=app.listen(0,'127.0.0.1',async()=>{
 try{
 async function send(path,body,cookie='',status=200){
  const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:body?'POST':'GET',headers:{'X-Tawag':'1','Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined})
  const data=await r.text()
  assert.equal(r.status,status,data.slice(0,150))
  if(path==='/login'&&status===200)return r.headers.get('set-cookie').split(';')[0]
  return data.startsWith('{')||data.startsWith('[')?JSON.parse(data):data
 }
 const admin=await send('/login',{username:'Tipon@dmin2026',password:pw})
 for(const platform of ['IMG','ATS'])await send('/manage',{action:'office',name:'Office',coop:'Asiapro',platform},admin)
 await send('/manage',{action:'office',name:'Invalid',coop:'Worklife',platform:'IMG'},admin,400)
 const [a,b]=await send('/directory')
 const user={name:'Example',position:'Recruiter',username:'tester',email:'example@example.org',password:pw,coop:a.coop,platform:a.platform,office:a.id}
 await send('/signup',{...user,office:b.id},'',400)
 await send('/signup',user)
 await send('/login',user,'',403)
 const account=(await send('/admin-data',null,admin)).accounts[0]
 assert.equal(account.hash,undefined)
 await send('/manage',{action:'status',id:account.id,status:'Active'},admin)
 const staff=await send('/login',user)
 assert.ok((await send('/',null,staff)).includes(a.id))
 await send('/admin-data',null,staff,403)
 await send('/manage',{action:'office'},staff,403)
 await send('/api',{action:'addWindow',office:a.id},staff)
 await send('/api',{action:'saveWindow',office:a.id,window:6,transactions:['TR','RH']},staff)
 await send('/api',{action:'addWindow',office:b.id},staff,401)
 await send('/api',{action:'deleteWindow',office:b.id,window:6},staff,401)
 await send('/api',{action:'deleteWindow',office:a.id,window:5},staff,400)
 await send('/api',{action:'deleteWindow',office:a.id,window:6},staff)
 assert.equal((await send('/api',{action:'state',office:a.id},staff)).state.windowCount,5)
 await send('/api',{action:'saveWindow',office:a.id,window:5,transaction:'ALL'},staff,400)
 await send('/api',{action:'state',office:b.id},staff,401)
 await send('/api',{action:'register',office:a.id,transaction:'NH',firstName:'Test',lastName:'Applicant',position:'Clerk'})
 assert.equal((await send('/api',{action:'state',office:b.id},admin)).state.waiting.length,0)
 assert.equal((await send('/api',{action:'state',office:a.id},staff)).state.waiting.length,1)
 await send('/api',{action:'call',office:a.id,window:'5'},staff)
 const daily=async()=> (await send('/admin-data',null,admin)).offices
 assert.equal((await daily())[0].applicantsDone,0)
 await send('/api',{action:'transfer',office:a.id,window:'5',targetWindow:'1',transaction:'NH'},staff)
 await send('/api',{action:'complete',office:a.id,window:'1'},staff)
 for(let n=0;n<2;n++)await send('/api',{action:'register',office:a.id,transaction:'MC',firstName:'Test',lastName:'Member',position:'COE'})
 await send('/api',{action:'call',office:a.id,window:'5'},staff)
 await send('/api',{action:'transfer',office:a.id,window:'5',targetWindow:'4',transaction:'MC'},staff)
 await send('/api',{action:'complete',office:a.id,window:'4'},staff)
 const [one,two]=await daily()
 assert.deepEqual([one.members,one.applicants,one.membersDone,one.applicantsDone,two.members,two.applicants],[1,1,1,1,0,0])
 assert.deepEqual(one.transactions.map(t=>t.processed),[1,0,0,1])
 await send('/api',{action:'addTx',office:a.id,code:'QA',name:'Special service'},staff)
 const [withCustom,other]=await daily()
 assert.equal(withCustom.transactions.at(-1).name,'Special service')
 assert.equal(other.transactions.length,4)
 console.log('Office transaction breakdown and platform validation passed')
 root.portal.queues[a.id].QUEUE[1][1]='2020-01-01'
 assert.equal((await daily())[0].applicantsDone,0)
 console.log('Office counts, duplicate handling and day filtering passed')
 const setup=await send('/api',{action:'state',view:'setup',office:a.id},staff)
 assert.ok(setup.state.transactionTypes.length)
 await send('/api',{action:'setAnnouncement',office:a.id,message:'Office A'},staff)
 await send('/api',{action:'setAnnouncement',office:b.id,message:'Office A'},staff,401)
 assert.equal((await send('/api',{action:'state',view:'setup',office:a.id},staff)).state.announcement,'Office A')
 assert.notEqual((await send('/api',{action:'state',view:'setup',office:b.id},admin)).state.announcement,'Office A')
 console.log('USER Setup and office isolation passed')
 const scoped=(action,extra={},cookie=staff)=>send('/api',{office:a.id,action,...extra},cookie)
 const play=await scoped('playQueueGuide')
 assert.ok(play.queueGuideCue)
 const stop=await scoped('stopVoice')
 assert.match(stop.cue,/^stop:/)
 assert.equal((await scoped('state',{view:'display'})).state.queueGuideCue,stop.cue)
 assert.notEqual((await scoped('state',{view:'display',office:b.id},admin)).state.queueGuideCue,stop.cue)
 assert.ok((await scoped('playQueueGuide')).queueGuideCue)
 const online={transaction:'NH',firstName:'Test',lastName:'Online',position:'Clerk',token:crypto.randomBytes(32).toString('hex')}
 online.answers=Object.fromEntries(require('./documents.cjs').fields.filter(f=>f.required).map(f=>[f.id,'Sample']))
 online.files=[{name:'sample.pdf',data:Buffer.from('%PDF-1.4 sample').toString('base64')}]
 const {number}=await scoped('onlineSubmit',online,'')
 assert.equal(number,'OLNH-000001')
 assert.equal((await scoped('onlineSubmit',online,'')).number,number)
 assert.equal((await scoped('onlineRead',{token:online.token},'')).number,number)
 assert.equal((await scoped('onlineList')).length,1)
 const id=(await scoped('onlineList'))[0].id
 const [doc]=await scoped('getDocuments',{id})
 assert.equal((await scoped('download',{id,file:doc.id})).data,online.files[0].data)
 await send('/api',{action:'download',id,file:doc.id,office:a.id},'',401)
 await send('/api',{action:'download',id,file:doc.id,office:b.id},admin,400)
 console.log('Document upload, viewing and isolation passed')
 await send('/api',{action:'onlineList',office:a.id},'',401)
 await send('/api',{action:'checkInNumber',number,office:b.id},'',400)
 await scoped('checkInNumber',{number},'')
 assert.ok((await scoped('checkInNumber',{number},'')).alreadyCheckedIn)
 assert.equal((await scoped('onlineList')).length,0)
 assert.equal((await scoped('state')).state.precheckDone.length,0)
 await send('/api',{action:'call',office:a.id,window:'1'},staff,400)
 assert.equal((await scoped('call',{window:'5'})).ticket.queueNo,number)
 await scoped('transfer',{window:'5',targetWindow:'1',transaction:'NH'})
 const form=await scoped('getTiponForm',{id,window:1})
 assert.equal(form.answers['First Name'],'Sample')
 await scoped('complete',{window:'1'})
 const jpg={name:'sample.jpg',data:'/9j/2Q=='}
 const uploaded=await scoped('uploadDocuments',{id,files:[jpg,online.files[0]]})
 assert.equal(uploaded.files.length,3)
 assert.equal((await scoped('download',{id,file:uploaded.files.find(f=>f.name===jpg.name).id})).data,jpg.data)
 console.log('Staff deletion and completed ticket uploads passed')
 assert.equal((await daily())[0].applicants,1)
 console.log('Online submission, private list, check-in, completion and TV stop passed')
 const session=(await send('/admin-data',null,admin)).devices.find(x=>!x.current)
 await send('/manage',{action:'revoke',id:session.id},admin)
 await send('/api',{action:'state',office:a.id},staff,401)
 console.log('Portal approval, office isolation, staff call and session revocation passed')
 }catch(e){console.error(e);process.exitCode=1}finally{server.close()}
})
