const assert=require('node:assert/strict'),run=require('./engine.cjs')
let db={}
function request(action,p={}){
 db=JSON.parse(JSON.stringify(db))
 const answer=run(db,{action,window:'1',...p})
 assert.ok(answer.ok,answer.error)
 return answer
}
request('publicConfig')
const fields={firstName:'Test',lastName:'Only',position:'QA',transaction:'NH'}
assert.equal(request('register',fields).ticket.queueNo,'NH-0001')
assert.equal(request('register',fields).duplicate,true)
request('state')
const blocked=run(db,{action:'call',window:'1'})
assert.equal(blocked.ok,false)
assert.match(blocked.error,/Pre-Checking/)
request('addTx',{code:'PC',name:'Pre-Checking'})
request('setWindowTx',{window:1,transaction:'PC'})
request('addWindow')
request('setWindowTx',{window:5,transaction:'NH'})
request('call',{window:1})
request('transfer',{window:1,targetWindow:5,transaction:'NH'})
request('recall',{window:5})
request('complete',{window:5})
assert.equal(request('state').state.completed.length,1)
assert.ok(db.QUEUE_HISTORY.length>=6)
console.log('Queue tests passed')
require('./portal-test.cjs')
