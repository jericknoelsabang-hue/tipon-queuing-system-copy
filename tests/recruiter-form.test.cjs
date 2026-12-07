const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function fixture(){
 const c={};vm.createContext(c);vm.runInContext(fs.readFileSync('apps-script/Online.gs','utf8'),c);
 const saved={};
 Object.assign(c,{onlineStaff_:()=>{},onlineActiveTiponTicket_:()=>({id:'test',transaction:'NH',row:[],queueNo:'OLNH-000001'}),onlineFields_:()=>[{type:'SECTION_HEADER',title:'A. Personal Information'},{id:'name',title:'First Name',choices:[],required:true}],onlineTiponProfile_:()=>({profile:saved,recordIndex:-1}),onlineSaveCapture_:()=> 'existing-file',onlineUpsertTiponAnswers_:(_s,_t,p)=>Object.assign(saved,p),SpreadsheetApp:{flush:()=>{}}});
 return {c,saved};
}
test('recruiter answers persist and load again with applicant answers',()=>{
 const {c,saved}=fixture();const answers={'Applicant Type':'New Hire','Client / Assignment Area':'Test Site',Position:'Worker','Employment Status':'Pending','Application Date':'2026-12-07','Satellite Office':'Pasig','Date Started':'2026-12-08','First Name':'Test'};
 c.onlineSaveTiponForm_({}, {answers}, {}, {});
 const loaded=c.onlineGetTiponForm_({}, {}, {});
 for(const [key,value] of Object.entries(answers))assert.equal(loaded.answers[key],value);
 assert.equal(loaded.fields[0].title,'Recruiter Information — To be filled out by recruiter');
 assert.equal(loaded.fields[8].title,'A. Personal Information');
 assert.equal(saved['Photo URL'],'existing-file');
});
test('server rejects missing mandatory recruiter fields before saving',()=>{
 const {c}=fixture();assert.throws(()=>c.onlineSaveTiponForm_({}, {answers:{'First Name':'Test'}},{},{}),/Required: Position/);
 assert.throws(()=>c.onlineSaveTiponForm_({}, {answers:{Position:'Worker','First Name':'Test'}},{},{}),/Required: Satellite Office/);
});
