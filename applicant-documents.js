/* Private applicant documents: loaded only through the authenticated staff bridge. */
(()=>{'use strict';
const dialog=document.createElement('dialog');
dialog.id='applicantDocuments';dialog.setAttribute('aria-labelledby','applicantDocumentsTitle');
dialog.style.cssText='width:min(920px,94vw);max-height:90vh;border:1px solid #cfe2ed;border-radius:16px;padding:24px;color:#123e54';
dialog.innerHTML='<div class="split"><h2 id="applicantDocumentsTitle">Uploaded requirements</h2><button type="button" class="btn ghost" data-close-documents>Close</button></div><p data-document-status role="status"></p><div data-document-list></div><form data-document-upload hidden><label class="field">Additional documents<input type="file" name="documents" accept="application/pdf,image/jpeg,.pdf,.jpg,.jpeg" multiple required></label><p class="small-muted">PDF or JPEG • Up to 5 files per upload • 5 MB each, 10 MB total</p><button class="btn success" type="submit">Upload documents</button></form><div data-document-preview></div>';
document.body.append(dialog);
const list=dialog.querySelector('[data-document-list]'),status=dialog.querySelector('[data-document-status]'),form=dialog.querySelector('form'),preview=dialog.querySelector('[data-document-preview]');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let currentId='',revision=0,previewUrl='',busy=false;
function clearPreview(){preview.replaceChildren();if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';}
function renderFiles(files){
 list.innerHTML=files.length?'<div class="table-wrap"><table><thead><tr><th>Document</th><th>Actions</th></tr></thead><tbody>'+files.map(file=>'<tr><td>'+escape(file.name)+'</td><td><div class="buttons"><button type="button" class="btn sm ghost" data-document-view="'+escape(file.id)+'">View</button><button type="button" class="btn sm ghost" data-document-download="'+escape(file.id)+'">Download</button></div></td></tr>').join('')+'</tbody></table></div>':'<p>No documents uploaded yet.</p>';
}
window.openApplicantDocuments=async(id,upload=false,queue='')=>{
 const request=++revision;currentId=id;busy=false;clearPreview();form.reset();form.querySelector('button').disabled=false;form.hidden=!upload;list.replaceChildren();status.textContent='Loading documents…';
 dialog.querySelector('h2').textContent=upload?'Upload PDF / JPG · '+queue:'Uploaded requirements';
 if(!dialog.open)dialog.showModal();
 try{const files=await window.onlineRequest('getDocuments',{id});if(request!==revision)return;renderFiles(files);status.textContent='';}
 catch(error){if(request===revision)status.textContent=error.message||'Unable to load documents.';}
};
dialog.querySelector('[data-close-documents]').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{revision++;clearPreview();});
list.addEventListener('click',async event=>{
 const button=event.target.closest('[data-document-view],[data-document-download]');if(!button||busy)return;
 const request=revision,id=currentId,download=button.hasAttribute('data-document-download'),file=button.dataset.documentView||button.dataset.documentDownload;
 busy=true;button.disabled=true;status.textContent=download?'Preparing download…':'Loading preview…';
 try{
  const result=await window.onlineRequest('download',{id,file});if(request!==revision)return;
  if(!['application/pdf','image/jpeg','image/png'].includes(result.mime))throw Error('This file cannot be previewed safely. Please contact the recruiter.');
  const bytes=Uint8Array.from(atob(result.data),char=>char.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:result.mime}));
  if(download){const link=document.createElement('a');link.href=url;link.download=result.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);status.textContent='Download started.';}
  else{
   clearPreview();previewUrl=url;
   const title=document.createElement('h3');title.textContent=result.name;preview.append(title);
   const media=document.createElement(result.mime==='application/pdf'?'iframe':'img');media.src=url;
   if(result.mime==='application/pdf'){media.title=result.name;media.style.cssText='width:100%;height:60vh;border:1px solid #d8e8ef';}
   else{media.alt=result.name;media.style.cssText='display:block;max-width:100%;max-height:65vh;object-fit:contain;margin:auto';}
   preview.append(media);status.textContent='';
  }
 }catch(error){if(request===revision)status.textContent=error.message||'Unable to open document.';}
 finally{if(request===revision)busy=false;button.disabled=false;}
});
form.addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;
 const chosen=Array.from(form.elements.documents.files),button=form.querySelector('button'),request=revision,id=currentId;
 if(!chosen.length||chosen.length>5){status.textContent='Choose one to five documents.';return;}
 if(chosen.some(file=>file.size>5*1024*1024)||chosen.reduce((sum,file)=>sum+file.size,0)>10*1024*1024){status.textContent='Files must be at most 5 MB each and 10 MB total.';return;}
 busy=true;button.disabled=true;status.textContent='Uploading documents…';
 try{
  const files=await Promise.all(chosen.map(file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,data:String(reader.result).split(',')[1]});reader.onerror=()=>reject(Error('Could not read '+file.name));reader.readAsDataURL(file);} )));
  const result=await window.onlineRequest('uploadDocuments',{id,files});if(request!==revision)return;
  renderFiles(result.files);form.reset();status.textContent='Documents uploaded successfully.';
 }catch(error){if(request===revision)status.textContent=error.message||'Upload failed. Please retry.';}
 finally{if(request===revision)busy=false;button.disabled=false;}
});
})();
