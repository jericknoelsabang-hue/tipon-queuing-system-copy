const fs=require('node:fs'),{randomUUID}=require('node:crypto')
const fields=JSON.parse(fs.readFileSync(__dirname+'/online-queue.html','utf8').split('type="application/json">')[1].split('</script>')[0])
const control=['Applicant Type','Client / Assignment Area','Position','Employment Status','Application Date','Satellite Office','Date Started']
const staffFields=[{title:'Recruiter Information'},...control.map((title,i)=>({id:'r'+i,title,required:[2,5].includes(i),type:i===0?'LIST':[4,6].includes(i)?'DATE':'TEXT',choices:i===0?['New Hire','Rehire','Transfer']:[]})),...fields.filter(x=>!control.includes(x.title))]
function valid(test,message='Invalid document request'){
 if(!test)throw Object.assign(Error(message),{publicStatus:400})
}
function profile(answers){
 valid(answers&&JSON.stringify(answers).length<150000,'Check your application details.')
 const info={}
 for(const f of fields.filter(x=>x.id)){
  const v=answers[f.id]
  if(f.required)valid(String(v??'').trim(),'Please complete '+f.title)
  if(v!=null){valid(typeof v==='string'||(Array.isArray(v)&&v.every(x=>typeof x==='string')));info[f.title]=v}
 }
 return info
}
async function store(c,office,ticket,id,name,mime,bytes){
 await c.execute('INSERT INTO queue_private(office,ticket,file_id,filename,mime,body) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE body=?',[office,ticket,id,name,mime,bytes,bytes])
}
async function fetchOne(c,office,ticket,id){
 const [rows]=await c.execute('SELECT filename AS name,mime,body FROM queue_private WHERE office=? AND ticket=? AND file_id=?',[office,ticket,id])
 return rows[0]
}
async function list(c,office,ticket){
 const [files]=await c.execute("SELECT file_id AS id,filename AS name FROM queue_private WHERE office=? AND ticket=? AND mime<>'application/json'",[office,ticket])
 return files
}
async function upload(c,office,ticket,files){
 valid(Array.isArray(files)&&files.length>=1&&files.length<=5,'Choose 1–5 PDF or JPEG files.')
 let total=0
 for(const file of files){
  valid(typeof file.name==='string'&&typeof file.data==='string')
  const bytes=Buffer.from(file.data,'base64')
  total+=bytes.length
  valid(bytes.length<=5242880&&total<=10485760,'The limit is 5 MB per file and 10 MB per submission.')
  const pdf=/\.pdf$/i.test(file.name)&&bytes.subarray(0,5).toString()==='%PDF-'
  const jpeg=/\.jpe?g$/i.test(file.name)&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255
  valid(pdf||jpeg,'Use valid PDF or JPEG documents.')
  const name=file.name.replace(/[^a-zA-Z0-9 ._-]/g,'_').slice(-140)
  await store(c,office,ticket,randomUUID(),name,pdf?'application/pdf':'image/jpeg',bytes)
 }
 return list(c,office,ticket)
}
const saveProfile=(c,o,id,info)=>store(c,o,id,'profile','application.json','application/json',Buffer.from(JSON.stringify(info)))
async function handle(c,o,data,b){
 const id=b.id
 valid(typeof id==='string'&&id.length===36)
 const row=data.QUEUE?.find(r=>r[0]===id)
 valid(row||data.online?.some(x=>x.id===id),'Applicant not found for this office.')
 if(b.action==='getDocuments')return list(c,o,id)
 if(b.action==='download'){
  valid(typeof b.file==='string'&&b.file.length===36)
  const f=await fetchOne(c,o,id,b.file)
  valid(f&&['image/jpeg','application/pdf'].includes(f.mime),'Document not found.')
  return {mime:f.mime,name:f.name,data:f.body.toString('base64')}
 }
 if(b.action==='uploadDocuments'){
  valid(row?.[8]==='COMPLETED','Complete the transaction first.')
  return {files:await upload(c,o,id,b.files)}
 }
 valid(row?.[8]==='SERVING'&&Number(row[9])===Number(b.window),'Open the active service window first.')
 const stored=await fetchOne(c,o,id,'profile')
 const answers=stored?JSON.parse(stored.body.toString()):{}
 const photo=answers['Photo URL'],signature=answers['Signature URL']
 if(b.action==='tiponFormStatus')return {saved:Boolean(photo&&signature)}
 if(b.action==='getTiponForm')return {fields:staffFields,answers:{'Applicant Type':row[5],Position:row[7],...answers},name:row[6],queueNo:row[3],transaction:row[5]}
 valid(b.action==='saveTiponForm'&&b.answers&&JSON.stringify(b.answers).length<150000)
 const updated={...answers,...b.answers}
 for(const [key,body,old,mime] of [['Photo URL',b.photoData,photo,'image/jpeg'],['Signature URL',b.signatureData,signature,'image/png']]){
  if(!body){valid(old,'Photo and signature are required.');updated[key]=old;continue}
  const prefix='data:'+mime+';base64,'
  valid(typeof body==='string'&&body.startsWith(prefix))
  const bytes=Buffer.from(body.slice(prefix.length),'base64')
  valid(bytes.length>20&&bytes.length<5242880)
  const file=old||randomUUID()
  await store(c,o,id,file,mime==='image/jpeg'?'Photo.jpg':'Signature.png',mime,bytes)
  updated[key]=file
 }
 await saveProfile(c,o,id,updated)
 return {photoUrl:updated['Photo URL'],signatureUrl:updated['Signature URL']}
}
async function generate(c,office,row,previous){
 const id=row[0],file=previous||randomUUID()
 const profile=await fetchOne(c,office.id,id,'profile')
 const answers=profile?JSON.parse(profile.body.toString()):{}
 const media=[]
 for(const key of ['Photo URL','Signature URL']){
  if(!answers[key])continue
  const image=await fetchOne(c,office.id,id,answers[key])
  if(image&&['image/jpeg','image/png'].includes(image.mime))media.push([key.split(' ')[0],image.body])
 }
 const pdf=await require('./applicant-pdf.cjs')(row,answers,office,media)
 await store(c,office.id,id,file,'TIPON-'+row[3]+'.pdf','application/pdf',pdf)
 return file
}
module.exports={generate,fields,profile,handle,upload,saveProfile}
