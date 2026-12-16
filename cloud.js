'use strict';
(()=>{
 const TABLE='yw_samples', STAFF='yw_staff', BUCKET='yw-meat-images', CONFIG='yw-cloud-config-v2';
 const fields='id,created_by,captured_at,batch,part,grade,score,feature,fat,coverage,note,image_path,image_width,image_height,image_quality,created_at';
 let client=null,user=null,allowed=false,ready=false,lockedConfig=false,syncing=false,working=false,lastSync=0,epoch=0,imageUrl=null,configured=null;
 const idCache=new Map();
 const show=(el,msg)=>{el.textContent=msg;el.hidden=!msg};
 const fail=(e)=>e?.message||String(e||'알 수 없는 오류');
 function setState(label,message,good=false){badge($('cloudStatus'),label,good);$('cloudMessage').textContent=message;$('topCloud').textContent=good?'● 공용 DB 연결':'● 기기 내 분석';$('cloudLogin').hidden=!!user;$('cloudLogin').disabled=!client;$('cloudLogout').hidden=!user;$('cloudSettings').disabled=!!user||working;updateCounts()}
 function readConfig(){try{return JSON.parse(localStorage.getItem(CONFIG)||'null')}catch{return null}}
 function validateConfig(url,key){
  let u;try{u=new URL(String(url).trim())}catch{throw Error('올바른 Project URL을 입력하세요.')}
  if(u.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/i.test(u.hostname)||u.port||u.username||u.password||u.search||u.hash||!['','/'].includes(u.pathname))throw Error('https://프로젝트ID.supabase.co 형식의 URL을 사용하세요.');
  key=String(key).trim();
  let legacy=false;if(key.split('.').length===3){try{const p=key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');const payload=JSON.parse(atob(p.padEnd(Math.ceil(p.length/4)*4,'=')));legacy=payload.role==='anon'}catch{}}
  if(!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key)&&!legacy)throw Error('Publishable key(sb_publishable_...) 또는 기존 anon 키만 허용됩니다. Secret/service_role 키는 사용하지 마세요.');
  return {url:u.origin,publishableKey:key};
 }
 function localKey(item){try{return sampleIdentity(item)}catch{return ''}}
 async function sampleId(item){const key=localKey(item);if(!key)throw Error('사례 식별 정보가 잘못됐습니다.');if(idCache.has(key))return idCache.get(key);const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));const id=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');idCache.set(key,id);return id}
 const dbOpen=()=>new Promise((resolve,reject)=>{if(!window.indexedDB)return reject(Error('이 브라우저는 이미지 보관을 지원하지 않습니다.'));const req=indexedDB.open('yw-pending-images-v2',1);req.onupgradeneeded=()=>req.result.createObjectStore('images');req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result)});
 async function pendingOp(op,key,value){const db=await dbOpen();return new Promise((resolve,reject)=>{const tx=db.transaction('images',op==='get'?'readonly':'readwrite'),store=tx.objectStore('images');const req=op==='get'?store.get(key):op==='put'?store.put(value,key):store.delete(key);let result;req.onsuccess=()=>{result=req.result};tx.oncomplete=()=>{db.close();resolve(result)};tx.onerror=tx.onabort=()=>{db.close();reject(tx.error||Error('이미지 보관 오류'))}})}
 async function removePending(item){try{await pendingOp('delete',localKey(item))}catch{}}
 function updateCounts(){
  const logged=allowed&&ready;
  const remoteKeys=new Set(cloudSamples.map(localKey)), pending=samples.filter(x=>!remoteKeys.has(localKey(x))).length;
  $('sharedCount').textContent=logged?String(cloudSamples.length):'—';$('pendingCount').textContent=logged?String(pending):'—';
  $('syncNow').disabled=!allowed||syncing||working;
  $('migrateLocal').disabled=!logged||syncing||working||pending===0;
  $('exportCloud').disabled=!logged||!cloudSamples.length||working;
 }
 function setDestination(){$('sampleDestination').textContent=allowed&&ready?'저장 시 원육 단면 이미지와 입력한 정답을 직원 공용 DB에 업로드합니다. 연결 실패 시 기기에 보관합니다.':'현재 기기에 저장합니다. 직원 로그인 후 공용 DB로 업로드할 수 있습니다.'}
 function mapRow(row){return {remote:true,id:row.id,created_by:row.created_by,time:row.captured_at,batch:row.batch,part:row.part,grade:row.grade,score:row.score==null?'':String(row.score),feature:row.feature,fat:Number(row.fat),coverage:Number(row.coverage),note:row.note,image_path:row.image_path,image_width:row.image_width,image_height:row.image_height,image_quality:row.image_quality}}
 async function requireStaff(){if(!client||!user)return false;const {data,error}=await client.from(STAFF).select('user_id').eq('user_id',user.id).maybeSingle();if(error)throw error;return !!data}
 function clearCloud(){cloudSamples=[];allowed=false;ready=false;lastSync=0;renderLists()}
 async function refresh(quiet=false){
  if(!client||!user||syncing)return false;const version=epoch;syncing=true;updateCounts();
  if(!quiet)$('syncDetail').textContent='공용 데이터 목록을 불러오는 중…';
  try{
   if(!await requireStaff()){if(version!==epoch)return false;clearCloud();setState('권한 없음','관리자에게 직원 권한(yw_staff) 등록을 요청해 주세요.');return false}
   if(version!==epoch)return false;allowed=true;
   const rows=[];let offset=0;
   for(;;){const {data,error}=await client.from(TABLE).select(fields).order('created_at',{ascending:true}).order('id',{ascending:true}).range(offset,offset+499);if(error)throw error;if(version!==epoch)return false;rows.push(...data);if(data.length<500)break;offset+=500}
   if(version!==epoch)return false;cloudSamples=rows.map(mapRow);ready=true;lastSync=Date.now();
   setState('연결됨',(user.email||'직원')+' · 공용 학습 사례 '+cloudSamples.length+'개',true);
   $('syncDetail').textContent='마지막 동기화: '+new Date().toLocaleTimeString('ko-KR')+' · 기존 기기 자료는 삭제하지 않습니다.';
   renderLists();if(mode!=='idle'&&!paused)analyze();return true;
  }catch(e){if(version!==epoch)return false;setState('연결 확인 필요','동기화 실패: '+fail(e));$('syncDetail').textContent='공용 데이터를 불러오지 못했습니다. SQL 설정과 연결 상태를 확인하세요.';return false}
  finally{syncing=false;updateCounts()}
 }
 async function handleSession(session){
  const next=session?.user||null;
  if(next?.id!==user?.id){epoch++;clearCloud()}
  user=next;
  if(!next){closeImage();setState('로그인 필요','연결이 설정됐습니다. 관리자가 등록한 직원 계정으로 로그인하세요.');return}
  setState('확인 중','직원 권한을 확인하고 있습니다.');
  await refresh();
 }
 function sdkAvailable(){return typeof window.supabase?.createClient==='function'}
 let unsubscriber=null;
 async function connect(config){
  if(!sdkAvailable()){setState('연결 불가','Supabase SDK를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침하세요.');return}
  configured=validateConfig(config.url,config.publishableKey);
  if(unsubscriber){unsubscriber();unsubscriber=null}
  if(client)client.auth.stopAutoRefresh();client=null;user=null;epoch++;clearCloud();
  client=window.supabase.createClient(configured.url,configured.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  const sub=client.auth.onAuthStateChange((event,session)=>{
   // SDK 콜백 안에서는 비동기 DB 요청을 기다리지 않음.
   if(event==='SIGNED_OUT')setTimeout(()=>handleSession(null),0);
   else if(event==='SIGNED_IN'||event==='INITIAL_SESSION')setTimeout(()=>{if(!user||user.id!==session?.user?.id)handleSession(session)},0);
  });
  unsubscriber=()=>sub.data.subscription.unsubscribe();
  const {data,error}=await client.auth.getSession();if(error){setState('로그인 필요','세션을 확인할 수 없습니다. 다시 로그인하세요.');return}
  await handleSession(data.session);
 }
 $('cloudSettings').onclick=()=>{
  const c=configured||readConfig()||window.YEDAMWOO_SUPABASE||{};$('configUrl').value=c.url||'';$('configKey').value=c.publishableKey||'';
  $('configUrl').readOnly=lockedConfig;$('configKey').readOnly=lockedConfig;$('configSave').hidden=lockedConfig;
  $('configHint').textContent=lockedConfig?'GitHub의 supabase-config.js에 공용 설정이 있습니다. 프로젝트를 변경하려면 해당 파일을 수정하세요.':'이 설정은 현재 브라우저에 저장됩니다. 모든 직원에게 적용하려면 GitHub의 supabase-config.js를 수정하세요.';
  show($('configError'),'');$('configDialog').showModal()
 };
 $('configClose').onclick=$('configCancel').onclick=()=>$('configDialog').close();
 $('configForm').onsubmit=async e=>{e.preventDefault();show($('configError'),'');try{const c=validateConfig($('configUrl').value,$('configKey').value);localStorage.setItem(CONFIG,JSON.stringify(c));$('configDialog').close();await connect(c)}catch(e){show($('configError'),fail(e));setState('설정 확인','연결 설정을 확인해 주세요.');if(!$('configDialog').open)$('configDialog').showModal()}};
 $('cloudLogin').onclick=()=>{if(!client)return;$('loginForm').reset();show($('loginError'),'');$('loginDialog').showModal()};
 $('loginClose').onclick=()=>{$('loginPassword').value='';$('loginDialog').close()};
 $('loginForm').onsubmit=async e=>{
  e.preventDefault();const btn=$('loginSubmit');btn.disabled=true;show($('loginError'),'');
  try{const {data,error}=await client.auth.signInWithPassword({email:$('loginEmail').value.trim(),password:$('loginPassword').value});if(error)throw error;$('loginPassword').value='';$('loginDialog').close();if(!user||user.id!==data.session?.user?.id)await handleSession(data.session)}
  catch(e){show($('loginError'),'로그인 실패: '+fail(e))}finally{btn.disabled=false}
 };
 $('cloudLogout').onclick=async()=>{if(working){toast('업로드가 끝난 뒤 로그아웃하세요.');return}try{const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;closeImage();await handleSession(null);toast('로그아웃했습니다.')}catch(e){toast('로그아웃 실패: '+fail(e))}};
 $('syncNow').onclick=()=>refresh();
 function checkItem(item){if(!PARTS.includes(item.part)||!['1++','1+','1','2','3','미확인'].includes(item.grade)||typeof item.batch!=='string'||!item.batch.trim()||item.batch.length>50||!Array.isArray(item.feature)||item.feature.length!==17||item.feature.some(x=>typeof x!=='number'||!Number.isFinite(x)||x<0||x>1)||!Number.isFinite(Date.parse(item.time))||!Number.isFinite(Number(item.fat))||+item.fat<0||+item.fat>100||!Number.isFinite(Number(item.coverage))||+item.coverage<0||+item.coverage>100||(item.score&&!/^[1-9]$/.test(String(item.score))))throw Error('원육 사례의 필수 정보가 유효하지 않습니다.')}
 function decodeImage(data){return new Promise((resolve,reject)=>{if(!/^data:image\/(jpeg|png|webp);base64,/i.test(data||''))return reject(Error('저장 이미지 형식이 유효하지 않습니다.'));const img=new Image();img.onload=()=>{try{const c=document.createElement('canvas'),w=img.naturalWidth,h=img.naturalHeight,scale=Math.min(1,1024/Math.max(w,h));c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));c.getContext('2d').drawImage(img,0,0,c.width,c.height);c.toBlob(blob=>blob?resolve({blob,width:c.width,height:c.height}):reject(Error('이미지를 변환하지 못했습니다.')),'image/jpeg',.86)}catch(e){reject(e)}};img.onerror=()=>reject(Error('기존 이미지를 읽을 수 없습니다.'));img.src=data})}
 async function existing(id){const {data,error}=await client.from(TABLE).select(fields).eq('id',id).maybeSingle();if(error)throw error;return data}
 async function uploadItem(item,captured){
  if(!allowed||!ready||!user)throw Error('직원 로그인 및 공용 DB 연결을 확인하세요.');
  checkItem(item);const actor=user.id,id=await sampleId(item),prior=await existing(id);if(prior)return {row:mapRow(prior),duplicate:true};
  let path=null,width=null,height=null,quality='none';
  if(captured?.data||item.thumb){
   const img=await decodeImage(captured?.data||item.thumb);width=img.width;height=img.height;quality=captured?.data?'roi':'legacy_thumb';
   path=actor+'/'+id+'.jpg';
   const {error}=await client.storage.from(BUCKET).upload(path,img.blob,{contentType:'image/jpeg',upsert:false,cacheControl:'300'});
   if(error&&!/already exists|duplicate|resource already exists/i.test(fail(error))&&error.statusCode!=='409'&&error.statusCode!==409)throw error
  }
  if(user?.id!==actor)throw Error('로그인 계정이 변경됐습니다. 다시 시도하세요.');
  const payload={id,created_by:actor,captured_at:new Date(item.time).toISOString(),batch:item.batch.trim(),part:item.part,grade:item.grade,score:item.score?Number(item.score):null,feature:item.feature,fat:+item.fat,coverage:+item.coverage,note:String(item.note||'').slice(0,120),image_path:path,image_width:width,image_height:height,image_quality:quality};
  const {error}=await client.from(TABLE).upsert(payload,{onConflict:'id',ignoreDuplicates:true});
  if(error)throw error; // DB 저장이 실패한 경우 파일은 재시도에 활용. 불확실한 상태에서 파일을 삭제하지 않음.
  const saved=await existing(id);if(!saved)throw Error('서버에 저장됐는지 확인할 수 없습니다. 다시 동기화하세요.');
  if(path&&saved.image_path!==path)await client.storage.from(BUCKET).remove([path]);
  return {row:mapRow(saved),duplicate:saved.created_by!==actor};
 }
 function mergeOne(row){cloudSamples=[row,...cloudSamples.filter(x=>x.id!==row.id)];renderLists()}
 async function saveLocal(item,captured){let originalSaved=false;if(captured?.data){try{await pendingOp('put',localKey(item),captured);originalSaved=true}catch{}}
  samples.unshift(item);if(!persist()){samples.shift();if(originalSaved)await removePending(item);throw Error('기기 저장 공간이 부족합니다. 서버 연결을 확인하거나 기록을 내보낸 후 다시 시도하세요.')}
  return originalSaved
 }
 async function saveNew(item,captured){
  if(working)throw Error('다른 업로드가 진행 중입니다. 조금 뒤 다시 시도하세요.');
  working=true;updateCounts();
  try{if(allowed&&ready){try{const result=await uploadItem(item,captured);mergeOne(result.row);toast(result.duplicate?'이미 공용 DB에 있는 사례입니다.':'공용 DB에 원육 사례를 저장했습니다.');$('syncDetail').textContent='공용 DB 저장 완료';return}catch(e){const highres=await saveLocal(item,captured);$('syncDetail').textContent='공용 DB 업로드 실패: '+fail(e)+' · 기존 데이터 업로드 버튼으로 다시 시도하세요.';toast(highres?'서버 저장 실패 · 기기에 이미지와 사례 보관':'서버 저장 실패 · 기기에 썸네일과 사례 보관');return}}
   const highres=await saveLocal(item,captured);toast(highres?'기기에 원육 이미지와 사례를 저장했습니다.':'기기에 썸네일과 사례를 저장했습니다.')
  }finally{working=false;renderLists();updateCounts()}
 }
 $('migrateLocal').onclick=async()=>{
  if(working||!allowed||!ready)return;
  const remoteKeys=new Set(cloudSamples.map(localKey)),queue=samples.filter(x=>!remoteKeys.has(localKey(x)));
  if(!queue.length){toast('업로드할 새 사례가 없습니다.');return}
  if(!confirm('기기에 저장된 '+queue.length+'개 사례와 보관된 원육 이미지를 직원 공용 DB에 업로드할까요? 기기 데이터는 삭제하지 않습니다.'))return;
  working=true;updateCounts();let success=0,failed=0,lastError='';
  try{for(let i=0;i<queue.length;i++){const item=queue[i];$('syncDetail').textContent='업로드 중 '+(i+1)+' / '+queue.length;try{let captured=null;try{captured=await pendingOp('get',localKey(item))}catch{}const result=await uploadItem(item,captured);mergeOne(result.row);await removePending(item);success++}catch(e){failed++;lastError=fail(e)}}}
  finally{working=false;updateCounts();await refresh(true);$('syncDetail').textContent='업로드 완료 '+success+'개 · 실패 '+failed+'개'+(lastError?' · '+lastError:'')+' · 기기 기존 사례는 유지됩니다.';toast(success+'개 동기화'+(failed?', '+failed+'개 실패':''));renderLists()}
 };
 function canDelete(item){return allowed&&!!user&&item.created_by===user.id}
 async function remove(item){
  if(!canDelete(item)||working)throw Error('본인이 등록한 공용 사례만 삭제할 수 있습니다.');
  const {data,error}=await client.from(TABLE).delete().eq('id',item.id).select('id');if(error)throw error;if(!data?.length)throw Error('삭제할 권한이 없거나 이미 삭제된 사례입니다.');
  cloudSamples=cloudSamples.filter(x=>x.id!==item.id);if(item.image_path){const {error:photoError}=await client.storage.from(BUCKET).remove([item.image_path]);if(photoError){toast('사례는 삭제됐지만 이미지 정리는 관리자 확인이 필요합니다.');return}}
  toast('공용 DB에서 삭제했습니다. 기기 내 복사본은 유지됩니다.');renderLists()
 }
 async function viewImage(item){try{const {data,error}=await client.storage.from(BUCKET).download(item.image_path);if(error)throw error;if(!allowed)throw Error('로그인 상태를 확인해 주세요.');closeImage();imageUrl=URL.createObjectURL(data);$('remoteImage').src=imageUrl;$('imageInfo').textContent=(item.image_width||'?')+' × '+(item.image_height||'?')+' px · '+(item.image_quality==='roi'?'원육 단면 저장본':'기존 저해상도 썸네일');$('imageDownload').onclick=()=>{const a=document.createElement('a');a.href=imageUrl;a.download=item.id+'.jpg';a.click()};$('imageDialog').showModal()}catch(e){toast('이미지 조회 실패: '+fail(e))}}
 function closeImage(){if($('imageDialog').open)$('imageDialog').close();if(imageUrl){URL.revokeObjectURL(imageUrl);imageUrl=null}$('remoteImage').removeAttribute('src')}
 $('imageClose').onclick=closeImage;$('imageDialog').addEventListener('cancel',closeImage);
 $('exportCloud').onclick=()=>download('yedamwoo-cloud-dataset.json','application/json',JSON.stringify({format:'yedamwoo-cloud-v2',exported_at:new Date().toISOString(),bucket:BUCKET,description:'학습 데이터 메타데이터 및 비공개 Storage 파일 경로. 이미지 자체는 포함하지 않습니다.',samples:cloudSamples.map(({remote,...x})=>x)},null,2));
 window.YWCloud={updateCounts,setDestination,saveNew,canDelete,remove,viewImage,removePending};
 async function init(){
  const globalConfig=window.YEDAMWOO_SUPABASE;
  try{lockedConfig=!!(globalConfig?.url&&globalConfig?.publishableKey);const c=lockedConfig?globalConfig:readConfig();if(c)await connect(c);else setState('미연결','Supabase 프로젝트를 연결하세요. 연결하기 전에는 기기 내 저장을 계속 사용할 수 있습니다.')}
  catch(e){setState('설정 확인','Supabase 연결 설정을 확인하세요: '+fail(e))}
 }
 setInterval(()=>{if(allowed&&user&&!working&&!document.hidden&&Date.now()-lastSync>55000)refresh(true)},60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&allowed&&!working&&Date.now()-lastSync>30000)refresh(true)});
 init();
})();
