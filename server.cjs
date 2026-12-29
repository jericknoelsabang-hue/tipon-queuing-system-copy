const mysql=require('mysql2/promise'),express=require('express'),{rateLimit}=require('express-rate-limit')
const run=require('./engine.cjs'),env=process.env,app=express()
const options={host:'mysql-3c25906e-tipon-ec74.l.aivencloud.com',port:28688,database:'tipon_tawag',
 ssl:{ca:Buffer.from(env.DB_CA,'base64').toString(),rejectUnauthorized:true,verifyIdentity:true}}
const pool=mysql.createPool({...options,user:'tawag_runtime',password:env.DB_PASSWORD,connectionLimit:5})
async function initialize(){
 if(!env.STAFF_PASSWORD||!env.DB_PASSWORD)throw Error('Missing settings')
 try{await pool.query('SELECT id FROM queue_live LIMIT 1')}
 catch(error){
  if(!env.INIT_PASSWORD)throw error
  const init=await mysql.createConnection({...options,user:'tawag_bootstrap',password:env.INIT_PASSWORD})
  try{
   await init.query('CREATE TABLE IF NOT EXISTS queue_live(id INT PRIMARY KEY, payload JSON NOT NULL) ENGINE=InnoDB')
   await init.query('CREATE TABLE IF NOT EXISTS queue_events(id CHAR(36) PRIMARY KEY, ticket CHAR(36), event_time DATETIME(3), details JSON NOT NULL, INDEX(ticket)) ENGINE=InnoDB')
   await init.query("INSERT IGNORE INTO queue_live VALUES(1,JSON_OBJECT())")
   await init.query("GRANT SELECT, UPDATE ON tipon_tawag.queue_live TO 'tawag_runtime'@'%'")
   await init.query("GRANT INSERT ON tipon_tawag.queue_events TO 'tawag_runtime'@'%'")
  }finally{await init.end()}
 }
 await execute({action:'health'})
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
   for(const event of data.QUEUE_HISTORY.splice(1)){
    await conn.execute('INSERT INTO queue_events VALUES(?,?,?,?)',[event[0],event[1],event[2],JSON.stringify(event)])
   }
   await conn.execute('UPDATE queue_live SET payload=? WHERE id=1',[JSON.stringify(data)])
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
function staff(req,res,next){
 if(req.headers.authorization==='Basic '+Buffer.from('staff:'+env.STAFF_PASSWORD).toString('base64'))return next()
 res.set('WWW-Authenticate','Basic realm="TIPON TAWAG"').sendStatus(401)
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
