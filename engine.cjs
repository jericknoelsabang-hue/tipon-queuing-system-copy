const fs=require('node:fs'),vm=require('node:vm')
const source=new vm.Script(fs.readFileSync('apps-script/Code.gs','utf8')+`
function seed(){
 Object.assign(data,{QUEUE:[QH],WINDOWS:[WH,[1],[2],[3],[4]],SETTINGS:[SH],QUEUE_HISTORY:[EH],
 TRANSACTION_TYPES:[TH,['NH','New Hire',true,1],['RH','Rehire',true,2],['TR','Transfer',true,3],['MC','Member Concerns',true,4]]})
}
if(!data.QUEUE)seed()
if(data.day!==day_()){
 data.day=day_()
 data.QUEUE=[QH]
 data.WINDOWS=data.WINDOWS.map((r,i)=>i?[i]:WH)
}
function out_(cb,o){return o}
doGet({parameter:params})`)
function table(rows){
 const getRange=(r,c,h=1,w=1)=>{
  function getValues(){return Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>rows[r+i-1]?.[c+j-1]??''))}
  function setValues(values){values.forEach((line,i)=>line.forEach((v,j)=>(rows[r+i-1]??=[])[c+j-1]=v))}
  return {getValues,setValues,getValue:()=>getValues()[0][0],setValue:v=>setValues([[v]]),
   clearContent:()=>setValues(getValues().map(line=>line.map(()=>''))),
   createTextFinder:id=>({matchEntireCell:()=>({findNext(){const i=getValues().findIndex(x=>x[0]===id);return i<0?null:{getRow:()=>r+i}}})})}
 }
 return {getRange,getLastRow:()=>rows.length,getLastColumn:()=>rows[0].length,getDataRange:()=>getRange(1,1,rows.length,rows[0].length),
 appendRow:r=>rows.push(r),deleteRow:r=>rows.splice(r-1,1)}
}
const cache=new Map()
module.exports=function run(data,params){
 const book={getName:()=> 'TIPON TAWAG MySQL',getSheetByName:k=>data[k]?table(data[k]):null}
 return source.runInNewContext({params,data,Date,SpreadsheetApp:{openById:()=>book,flush(){}},
 Utilities:{getUuid:require('node:crypto').randomUUID,formatDate:d=>new Date(+d+28800000).toISOString().slice(0,10)},
 LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>data[k],setProperty:(k,v)=>data[k]=v})},
 CacheService:{getScriptCache:()=>({get:()=>null,put(k,v){if(k.startsWith('ANNOUNCEMENT_'))cache.set(k,v)},getAll:keys=>Object.fromEntries(keys.map(k=>[k,cache.get(k)])),removeAll:keys=>keys.forEach(k=>cache.delete(k))})}
 })
}
