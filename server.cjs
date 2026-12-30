const documents=require('./documents.cjs')
const mysql=require('mysql2/promise'),express=require('express'),{rateLimit}=require('express-rate-limit')
const run=require('./engine.cjs'),env=process.env
const platformMap=require('./assets/coop-platform-map.js')
const defaults=[['NH','New Hire'],['RH','Rehire'],['TR','Transfer'],['MC','Member Concerns']]
function dailyReport(queue,today){
 const types=new Map()
 for(const [code,name,active] of queue?.TRANSACTION_TYPES?.slice(1)||defaults){
  if(active!==false&&code!=='PC'&&!/pre\s*-?\s*checking/i.test(name))types.set(code,{code,name,processed:0})
 }
 const counts={members:0,applicants:0,membersDone:0,applicantsDone:0}
 for(const row of queue?.QUEUE||[]){
  if(row[1]!==today)continue
  const code=row[4], type=code==='MC'?'members':'applicants'
  if(!String(row[3]).startsWith('OL'))counts[type]++
  if(row[8]!=='COMPLETED')continue
  counts[type+'Done']++
  if(!types.has(code))types.set(code,{code,name:row[5],processed:0})
  types.get(code).processed++
 }
 counts.applicants+=(queue?.online||[]).filter(x=>x.issued===today).length
 return {...counts,transactions:[...types.values()]}
}
function createPortal(pool,env){
const app=express()
const crypto=require('node:crypto'), scrypt=require('node:util').promisify(crypto.scrypt)
const admin='Tipon@dmin2026',uuid=()=>crypto.randomUUID(),ttl=12*3600000
function check(test,message='Access denied',status=400){
 if(!test)throw Object.assign(new Error(message),{publicStatus:status})
}
async function passwordHash(password,salt=crypto.randomBytes(16).toString('hex')){
 return salt+'.'+(await scrypt(password,salt,64)).toString('hex')
}
async function transaction(write,fn){
 const conn=await pool.getConnection()
 try{
  await conn.beginTransaction()
  const [[row]]=await conn.query('SELECT payload FROM queue_live WHERE id=1'+(write?' FOR UPDATE':''))
  const root=row.payload
  const state=root.portal??={offices:[],accounts:[],queues:{},devices:[]}
  if(write)state.devices=state.devices.filter(x=>x.expires>Date.now())
  const result=await fn(state,conn,root)
  if(write)await conn.execute('UPDATE queue_live SET payload=? WHERE id=1',[JSON.stringify(root)])
  await conn.commit()
  return result
 }catch(e){await conn.rollback();throw e}finally{conn.release()}
}
const digest=value=>crypto.createHash('sha256').update(String(value||'')).digest('hex')
const token=req=>crypto.createHash('sha256').update(req.headers.cookie?.match(/(?:^|; *)__Host-tawag=([a-f0-9-]+)/)?.[1]||'').digest('hex')
function identity(db,req){
 const session=db.devices.find(x=>x.key===token(req)&&x.expires>Date.now())
 if(!session)return null
 if(session.account==='admin')return {admin:true,name:admin}
 const user=db.accounts.find(x=>x.id===session.account&&x.status==='Active')
 const office=db.offices.find(x=>x.id===user?.office&&x.active)
 return office?{name:user.name,office,admin:false}:null
}
function requireAdmin(db,req){check(identity(db,req)?.admin,'Administrator login required',403)}
function field(body,key,max=100){
 const v=body[key]
 check(typeof v==='string'&&v.trim()&&v.length<=max&&!/[\x00-\x1f<>]/.test(v),'Please check '+key)
 return v.trim()
}
const lookup=(db,name)=>db.accounts.find(x=>x.username.toLowerCase()===name.toLowerCase())
const visible=({hash,...account})=>account
app.set('trust proxy',1)
app.use((req,res,next)=>{
 res.set({'Cache-Control':'no-store','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
 if(req.method==='POST'&&(!req.is('application/json')||req.get('X-Tawag')!=='1'))return res.sendStatus(403)
 next()
},(req,res,next)=>req.path==='/api'?next():express.json({limit:'16kb'})(req,res,next))
const authLimit=rateLimit({windowMs:60000,limit:20})
app.get('/directory',async(req,res)=>res.json(await transaction(false,db=>db.offices.filter(o=>o.active))))
app.post('/signup',authLimit,async(req,res)=>{
 const b=req.body, username=field(b,'username',60),name=field(b,'name'),position=field(b,'position'),email=field(b,'email',200)
 check(/^[a-z0-9_.@-]{3,60}$/i.test(username),'Use at least 3 letters, numbers or . _ @ - for your username.')
 check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email),'Invalid email')
 check(typeof b.password==='string'&&b.password.length>=8&&b.password.length<=128,'Use 8–128 characters for your password.')
 const hash=await passwordHash(b.password)
 await transaction(true,db=>{
  const office=db.offices.find(o=>o.active&&o.id===b.office&&o.coop===b.coop&&o.platform===b.platform)
  check(office,'Select an active office matching your cooperative and business platform.')
  check(username.toLowerCase()!==admin.toLowerCase()&&!lookup(db,username)&&!db.accounts.some(x=>x.email.toLowerCase()===email.toLowerCase()),'Username or email already registered.')
  db.accounts.push({id:uuid(),username,hash,name,position,email,office:office.id,status:'Pending',created:Date.now()})
 })
 res.json({ok:true})
})
app.post('/login',authLimit,async(req,res)=>{
 const name=field(req.body,'username',60),password=req.body.password
 check(typeof password==='string'&&password.length<=128,'Enter your password.')
 const user=name.toLowerCase()===admin.toLowerCase()?{id:'admin',hash:env.ADMIN_HASH}:await transaction(false,db=>lookup(db,name))
 const hash=user?.hash||env.ADMIN_HASH
 const attempt=await passwordHash(password,hash.split('.')[0])
 check(user&&attempt.length===hash.length&&crypto.timingSafeEqual(Buffer.from(attempt),Buffer.from(hash)),'Incorrect username or password.',401)
 const id=uuid(),key=crypto.createHash('sha256').update(id).digest('hex')
 await transaction(true,db=>{
  if(user.id!=='admin'){
   const current=db.accounts.find(x=>x.id===user.id)
   check(current?.status==='Active',current?.status==='Pending'?'Waiting for admin approval.':'Account disabled. Contact your admin.',403)
   check(db.offices.some(o=>o.id===current.office&&o.active),'Office disabled. Contact your admin.',403)
  }
  db.devices=db.devices.filter(d=>d.key!==token(req))
  db.devices.push({id:uuid(),account:user.id,key,agent:(req.get('user-agent')||'Browser').slice(0,220),expires:Date.now()+ttl})
 })
 res.cookie('__Host-tawag',id,{secure:true,httpOnly:true,sameSite:'strict',maxAge:ttl,path:'/'})
 res.json({ok:true})
})
app.post('/logout',async(req,res)=>{
 await transaction(true,db=>{db.devices=db.devices.filter(x=>x.key!==token(req))})
 res.clearCookie('__Host-tawag',{path:'/',secure:true})
 res.json({ok:true})
})
app.get('/admin-data',async(req,res)=>res.json(await transaction(false,db=>{
 requireAdmin(db,req)
 return {offices:db.offices.map(o=>{
  const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10)
  return {...o,...dailyReport(db.queues[o.id],today)}
 }),accounts:db.accounts.map(visible),devices:db.devices.filter(x=>x.expires>Date.now()).map(({key,...x})=>({...x,current:key===token(req)}))}
})))
app.post('/manage',async(req,res)=>{
 const b=req.body
 await transaction(true,db=>{
  requireAdmin(db,req)
  if(b.action==='office'){
   const coop=field(b,'coop'),platform=field(b,'platform'),name=field(b,'name')
   check(Object.hasOwn(platformMap,coop)&&platformMap[coop].includes(platform),'Select a valid business platform for this cooperative.')
   const same=(x,y)=>x.toLowerCase()===y.toLowerCase()
   check(!db.offices.some(o=>same(o.coop,coop)&&same(o.platform,platform)&&same(o.name,name)),'This office already exists.')
   const id=uuid()
   db.offices.push({id,coop,platform,name,active:true})
   db.queues[id]={}
  }else if(b.action==='toggle'){
   const o=db.offices.find(o=>o.id===b.id)
   check(o&&typeof b.active==='boolean')
   o.active=b.active
   if(!o.active)db.devices=db.devices.filter(d=>!db.accounts.some(x=>x.office===o.id&&x.id===d.account))
  }else if(b.action==='status'){
   const user=db.accounts.find(x=>x.id===b.id)
   check(user&&['Active','Disabled'].includes(b.status))
   user.status=b.status
   if(b.status!=='Active')db.devices=db.devices.filter(x=>x.account!==user.id)
  }else if(b.action==='revoke'){
   db.devices=db.devices.filter(x=>x.id!==b.id||x.key===token(req))
  }else check(false)
 })
 res.json({ok:true})
})
const limit=rateLimit({windowMs:60000,limit:300})
app.post('/api',limit,express.json({limit:'15mb'}),async(req,res)=>{
 const p=Object.fromEntries(Object.entries(req.body).filter(([,v])=>typeof v!=='object').map(([k,v])=>[k,String(v??'')]))
 if(Array.isArray(req.body.transactions))p.transactions=JSON.stringify(req.body.transactions)
 check(p.action&&!p.bridge&&!p.online)
 const read=['state','health','publicConfig','onlineList','onlineRead','getDocuments','download','getTiponForm','tiponFormStatus'].includes(p.action)
 const result=await transaction(!read,async(db,conn)=>{
  const publicCall=['register','publicConfig','onlineSubmit','onlineRead','checkInNumber'].includes(p.action)
  const who=identity(db,req)
  const office=publicCall||who?.admin?db.offices.find(o=>o.active&&o.id===p.office):who?.office
  check(office,publicCall?'Scan your office QR code.':'Please sign in again.',publicCall?400:401)
  if(!publicCall){
   check(office.id===p.office,'Office changed. Sign in again.',401)
   if(!who.admin)check(['deleteWindow','addWindow','saveWindow','generateApplicantPdf','getDocuments','download','uploadDocuments','getTiponForm','tiponFormStatus','saveTiponForm','health','state','stopVoice','onlineList','call','recall','transfer','complete','donePrecheck','completePrecheck','saveRemarks','playQueueGuide','setQueueGuide','announcementChunk','setAnnouncement','addTx','editTx','deleteTx','restoreTx'].includes(p.action),'Admin access required.',403)
   if(p.batch)p.batch=office.id+'_'+p.batch
  }
  const data=db.queues[office.id]
  if(p.action==='generateApplicantPdf'){
   const row=data.QUEUE?.find(r=>r[0]===p.id)
   check(row?.[8]==='COMPLETED'&&['NH','RH'].includes(row[4]),'Select a completed New Hire or Rehire ticket.')
   const file=await documents.generate(conn,office,row,data.generatedPdfs?.[p.id])
   ;(data.generatedPdfs??={})[p.id]=file
   return {ok:true,file}
  }
  if(['getDocuments','download','uploadDocuments','getTiponForm','tiponFormStatus','saveTiponForm'].includes(p.action))return documents.handle(conn,office.id,data,req.body)
  let answer
  if(p.action==='onlineList'){
   return (data.online||[]).filter(x=>!x.onsiteDone).map(({id,number,name,transaction,date,position,stage,files})=>({id,number,name,transaction,date,position,stage,files})).reverse()
  }
  if(p.action==='onlineRead'){
   const item=data.online?.find(x=>x.key===digest(p.token))
   check(item,'Online ticket not found.',404)
   return {ok:true,number:item.number,stage:item.stage}
  }
  if(p.action==='onlineSubmit'){
   check(/^[0-9a-f]{64}$/.test(p.token||''),'Please refresh the application page.')
   const key=digest(p.token),existing=data.online?.find(x=>x.key===key)
   if(existing)return {ok:true,number:existing.number}
   const tx=p.transaction
   check(['NH','RH'].includes(tx)&&run(data,{action:'publicConfig'}).transactions.some(t=>t.code===tx),'This transaction is not available at this office.')
   const info=documents.profile(req.body.answers)
   const name=field(info,'First Name',50)+' '+field(info,'Last Name',50)
   const position=String(info.Position||'Online recruitment').slice(0,100)
   db.onlineSequence=(db.onlineSequence||0)+1
   const number='OL'+tx+'-'+String(db.onlineSequence).padStart(6,'0')
   const item={id:uuid(),key,transaction:tx,number,name,position,date:new Date().toISOString(),issued:data.day,stage:'Queued',files:[]}
   await documents.saveProfile(conn,office.id,item.id,info)
   item.files=(await documents.upload(conn,office.id,item.id,req.body.files)).map(x=>({id:x.id}))
   data.online??=[]
   data.online.push(item)
   answer={ok:true,number}
  }else if(p.action==='checkInNumber'){
   const item=data.online?.find(x=>x.number===String(p.number||'').trim().toUpperCase())
   check(item,'Queue number not found for this office. Please check the number and office.')
   if(item.onsiteDone)return {ok:true,number:item.number,alreadyCheckedIn:true}
   const tx=run(data,{action:'publicConfig'}).transactions.find(t=>t.code===item.transaction)
   check(tx,'Transaction unavailable. Please ask reception.')
   const now=new Date()
   data.QUEUE.push([item.id,data.day,now,item.number,item.transaction,tx.name,item.name,item.position,'WAITING',...Array(11).fill('')])
   data.QUEUE_HISTORY.push([uuid(),item.id,now,data.day,item.number,item.name,item.transaction,tx.name,item.position,'ONLINE QR CHECK-IN','','','',''])
   item.stage='Arrived';item.onsiteDone=true
   answer={ok:true,number:item.number}
  }else if(p.action==='stopVoice'){
   run(data,{action:'health'})
   const cue='stop:'+uuid()
   data.SETTINGS=data.SETTINGS.filter(row=>row[0]!=='QUEUE_GUIDE_CUE')
   data.SETTINGS.push(['QUEUE_GUIDE_CUE',cue,new Date()])
   data.QUEUE_GUIDE_LAST_PLAY=0
   answer={ok:true,cue}
  }else answer=run(data,p)
  if(answer.state?.completed)for(const ticket of answer.state.completed)ticket.pdfFile=data.generatedPdfs?.[ticket.ticketId]||''
  if(!read){
   check(answer.ok,answer.error||'Queue action failed.')
   for(const event of data.QUEUE_HISTORY.splice(1)){
    await conn.execute('INSERT INTO queue_events VALUES(?,?,?,?)',[event[0],event[1],event[2],JSON.stringify({office:office.id,event})])
   }
  }
  return answer
 })
 res.json(result)
})
app.get(['/join.html','/online.html'],async(req,res,next)=>{
 const office=await transaction(false,db=>db.offices.find(x=>x.id===req.query.office&&x.active))
 if(!office)return res.status(404).send('<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/portal.css"><link rel="icon" href="/assets/favicon.png"><main><h1>Scan your office QR code</h1><p>Get the current QR code from the TV display or ask your reception staff for assistance.</p></main>')
 const html=require('fs').readFileSync(__dirname+(req.path==='/online.html'?'/online-queue.html':'/join.html'),'utf8')
 const label=[office.name,office.coop,office.platform].join(' · ').replaceAll('&','&amp;').replaceAll('<','&lt;')
 res.type('html').send(html.replace('<!--office-name-->',()=>label).replace('Bawat tawag, may malasakit.</div>',()=>label+'</div>'))
})
app.get('/favicon.ico',(req,res)=>res.sendFile(__dirname+'/assets/favicon.png'))
app.get('/healthz',async(req,res)=>res.json({ok:await transaction(false,()=>true)}))
app.get(['/','/index.html'],async(req,res)=>{
 const who=await transaction(false,db=>identity(db,req))
 if(!who)return res.sendFile(__dirname+'/login.html')
 if(who.admin){
  who.office=await transaction(false,db=>db.offices.find(o=>o.id===req.query.office&&o.active))
  if(!who.office)return res.sendFile(__dirname+'/admin.html')
  who.office.admin=true
 }
 const html=require('fs').readFileSync(__dirname+'/index.html','utf8')
 res.type('html').send(html.replace('<!--office-->',()=>'<script>window.office='+JSON.stringify(who.office).replaceAll('<','\\u003c')+'</script>'))
})
for(const file of ['portal.css','join.js','config.js','app.js','styles.css','queue-display.js','applicant-documents.js','address-localities.json','postal-directory.json','online-chat.css']){
 app.get('/'+file,(req,res)=>res.sendFile(__dirname+'/'+file))
}
for(const dir of ['assets','vendor'])app.use('/'+dir,express.static(__dirname+'/'+dir))
app.use((err,req,res,next)=>{
 if(!err.publicStatus)console.error(err.code||err.name)
 res.status(err.publicStatus||500).json({ok:false,error:err.publicStatus?err.message:'Service unavailable. Please retry.'})
})
return app
}
module.exports=createPortal
if(require.main===module){
const options={host:'mysql-3c25906e-tipon-ec74.l.aivencloud.com',port:28688,database:'tipon_tawag',
 ssl:{ca:Buffer.from(env.DB_CA,'base64').toString(),rejectUnauthorized:true,verifyIdentity:true}}
const pool=mysql.createPool({...options,user:'tawag_runtime',password:env.DB_PASSWORD,connectionLimit:5})
const app=createPortal(pool,env)
if(!env.ADMIN_HASH||!env.DB_PASSWORD)throw Error('Missing credentials')
async function bootstrap(){
 const c=await pool.getConnection()
 try{
  await c.beginTransaction()
  const {randomUUID}=require('node:crypto')
  const office=randomUUID(),id=randomUUID()
  await documents.saveProfile(c,office,id,{test:true})
  const file=Buffer.from('%PDF-1.4\n%test\n%%EOF').toString('base64')
  const [ref]=await documents.upload(c,office,id,[{name:'test.pdf',data:file}])
  const result=await documents.handle(c,office,{online:[{id}]},{action:'download',id,file:ref.id})
  if(result.data!==file)throw Error('Document read failed')
  await c.rollback()
  console.log('Runtime document write and read passed and rolled back')
 }catch(e){await c.rollback();throw e}finally{c.release()}
 console.log('Private table ready')
}
bootstrap().then(()=>app.listen(env.PORT||3000,()=>console.log('Office portal ready'))).catch(e=>{console.error(e.code);process.exit(1)})
}
