const mysql=require('mysql2/promise'),express=require('express'),{rateLimit}=require('express-rate-limit')
const run=require('./engine.cjs'),env=process.env,app=express()
const options={host:'mysql-3c25906e-tipon-ec74.l.aivencloud.com',port:28688,database:'tipon_tawag',
 ssl:{ca:Buffer.from(env.DB_CA,'base64').toString(),rejectUnauthorized:true,verifyIdentity:true}}
const pool=mysql.createPool({...options,user:'tawag_runtime',password:env.DB_PASSWORD,connectionLimit:5})
async function initialize(){
 if(!env.STAFF_PASSWORD||!env.DB_PASSWORD)throw Error('Missing settings')
 await execute({action:'health'})
 const test=await pool.getConnection()
 try{
  await test.beginTransaction()
  // Exercise the real SQL path inside a transaction. Never issue a public test number.
  await test.query('SELECT payload FROM queue_live WHERE id=1 FOR UPDATE')
  const db={}
  const testTicket=run(db,{action:'register',firstName:'Startup',lastName:'Check',transaction:'NH',position:'Test'})
  if(!testTicket.ok)throw Error('Registration failed')
  await persist(test,db)
  const [[saved]]=await test.query('SELECT payload FROM queue_live WHERE id=1')
  for(const action of ['call','recall','complete']){
   if(!run(saved.payload,{action,window:1}).ok)throw Error(action)
   await persist(test,saved.payload)
  }
  await test.rollback()
  console.log('Runtime write check passed and rolled back')
 }catch(e){await test.rollback();throw e}finally{test.release()}
}
async function persist(conn,data){
   for(const event of data.QUEUE_HISTORY.splice(1)){
    await conn.execute('INSERT INTO queue_events VALUES(?,?,?,?)',[event[0],event[1],event[2],JSON.stringify(event)])
   }
   await conn.execute('UPDATE queue_live SET payload=? WHERE id=1',[JSON.stringify(data)])
}
async function execute(params){
 const conn=await pool.getConnection()
 try{
  const read=['state','health','publicConfig'].includes(params.action)
  await conn.beginTransaction()
  const [[row]]=await conn.query('SELECT payload FROM queue_live WHERE id=1'+(read?'':' FOR UPDATE'))
  const data=row.payload
  const result=run(data,params)
  if(result.ok&&!read){
   await persist(conn,data)
  }
  await conn.commit()
  return result
 }catch(e){await conn.rollback();throw e}finally{conn.release()}
}
app.set('trust proxy',1)
app.use((req,res,next)=>{
 res.set({'Cache-Control':'no-store','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
 next()
})
const sessions=new Map()
app.post('/login',rateLimit({windowMs:60000,limit:10}),express.urlencoded({extended:false,limit:'2kb'}),(req,res)=>{
 if(req.body.password!==env.STAFF_PASSWORD)return res.status(401).send('Incorrect password. <a href="/">Try again</a>')
 const id=require('node:crypto').randomUUID()
 const ttl=12*3600000
 sessions.set(id,Date.now()+ttl)
 setTimeout(()=>sessions.delete(id),ttl).unref()
 res.cookie('__Host-tawag',id,{secure:true,httpOnly:true,sameSite:'strict',maxAge:ttl,path:'/'})
 res.redirect(303,'/')
})
function staff(req,res,next){
 const id=req.headers.cookie?.match(/(?:^|; *)__Host-tawag=([a-f0-9-]+)/)?.[1]
 if(sessions.get(id)>Date.now())return next()
 if(req.method==='GET')return res.sendFile(__dirname+'/login.html')
 res.sendStatus(401)
}
const limit=rateLimit({windowMs:60000,limit:300})
app.post('/api',express.json({limit:'16kb'}),(req,res,next)=>{
 if(req.get('X-Tawag')!=='1'||!req.is('application/json')||typeof req.body?.action!=='string'||req.body.bridge||req.body.online)return res.sendStatus(400)
 if(['register','publicConfig'].includes(req.body.action))return limit(req,res,next)
 staff(req,res,next)
},async(req,res)=>{
 const params=Object.fromEntries(Object.entries(req.body).map(([k,v])=>[k,String(v??'')]))
 res.json(await execute(params))
})
app.get('/healthz',async(req,res)=>res.json({ok:(await execute({action:'health'})).ok}))
app.get(['/','/index.html'],staff,(req,res)=>res.sendFile(__dirname+'/index.html'))
for(const file of ['join.html','join.js','config.js','app.js','styles.css','queue-display.js','applicant-documents.js','address-localities.json','postal-directory.json','online-chat.css']){
 app.get('/'+file,(req,res)=>res.sendFile(__dirname+'/'+file))
}
for(const dir of ['assets','vendor'])app.use('/'+dir,express.static(__dirname+'/'+dir))
app.use((err,req,res,next)=>{console.error(err.code||err.name);res.status(500).json({ok:false,error:'Queue request failed. Please refresh.'})})
initialize().then(()=>app.listen(env.PORT||3000,()=>console.log('MySQL ready'))).catch(e=>{console.error(e.code||e.name,e.errno);process.exit(1)})
