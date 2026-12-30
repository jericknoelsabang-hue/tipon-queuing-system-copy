const PDFDocument=require('pdfkit')
module.exports=async function applicantPdf(row,answers,office,media){
 const doc=new PDFDocument({size:'A4',margin:44,autoFirstPage:false,info:{Title:'TIPON TAWAG · '+row[3]}})
 const chunks=[]
 const result=new Promise((resolve,reject)=>{
  doc.on('data',chunk=>chunks.push(chunk)).on('end',()=>resolve(Buffer.concat(chunks))).on('error',reject)
 })
 let page=0
 function start(){
  doc.addPage()
  doc.rect(0,0,596,86).fill('#0a355a').rect(0,86,596,4).fill('#13a0bf')
  doc.fillColor('white').font('Helvetica-Bold').fontSize(17).text('tipón TAWAG    /    Applicant record',44,23)
  doc.font('Helvetica').fontSize(10).text([office.name,office.coop,office.platform].join('   ·   '),44,53,{width:505,height:26,ellipsis:true})
  doc.fillColor('#486479').fontSize(9).text('CONFIDENTIAL     /     '+row[3]+'     ·     '+row[1]+'     /     Page '+(++page),44,777)
  doc.y=109
 }
 function field(label,value){
  if(value==null||!String(value).trim())return
  const text=Array.isArray(value)?value.join(', '):String(value)
  doc.font('Helvetica-Bold').fontSize(10)
  const lh=doc.heightOfString(label,{width:166})
  doc.font('Helvetica').fontSize(11)
  // Split long responses so the footer always stays clear.
  for(let i=0;i<text.length;){
   let end=Math.min(i+850,text.length)
   while(doc.heightOfString(text.slice(i,end),{width:316})>540)end=i+Math.floor((end-i)/2)
   const part=text.slice(i,end),h=Math.max(lh,doc.heightOfString(part,{width:316}))+18
   if(doc.y+h>755)start()
   const y=doc.y
   doc.font('Helvetica-Bold').fontSize(10).fillColor('#286180').text(label,44,y,{width:166})
   doc.font('Helvetica').fontSize(11).fillColor('#142f48').text(part,232,y,{width:316})
   doc.moveTo(44,y+h-10).lineTo(550,y+h-10).strokeColor('#dce6ed').stroke()
   doc.y=y+h;i=end
  }
 }
 start()
 field('Queue number',row[3]);field('Applicant',row[6]);field('Transaction',row[5]);field('Position / Purpose',row[7])
 field('Pre-check by',row[17]);field('Recruiter',row[18]);field('Remarks',row[19])
 for(const [label,value] of Object.entries(answers)){
  if(!/URL$/i.test(label)&&!['__proto__','constructor'].includes(label))field(label.slice(0,180),value)
 }
 if(media.length){
  if(doc.y>620)start()
  const y=doc.y
  media.forEach(([label,body],i)=>{
   const x=44+i*250
   doc.font('Helvetica-Bold').fontSize(10).text(label,x,y)
   doc.image(body,x,y+18,{fit:[215,104]})
  })
 }
 doc.end()
 return result
}
