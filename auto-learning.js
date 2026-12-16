(() => {
'use strict';
const $=id=>document.getElementById(id), parts=['등심','꽃등심','채끝','안심','부채살','살치살','새우살','갈비살','치마살','토시살','제비추리','안창살','업진살','보섭살','우둔','홍두깨','설도','양지','사태','목심','기타'], grades=['1++','1+','1','2','3'], KEY='yw-external-model-pack-v1';
let hub=null,catalog=null,candidates=[],last=null,localOverride=false;
const vec=(a,min=0,max=1)=>Array.isArray(a)&&a.length===17&&a.every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max);
function cleanModel(m,field){
 const labels=field==='grade'?grades:parts,minimum=field==='grade'?10:3;
 if(!m||m.format!=='yw-aggregate-model-v1'||m.feature_version!=='yw17-v1'||m.field!==field||!vec(m.scale,.00001,10)||!Array.isArray(m.classes)||m.classes.length<2||m.classes.length>labels.length)throw Error('유효하지 않은 모델 형식입니다.');
 const seen=new Set(),classes=m.classes.map(c=>{if(!c||!labels.includes(c.label)||seen.has(c.label)||!Number.isSafeInteger(c.count)||c.count<minimum||!vec(c.mean))throw Error('분류 데이터가 올바르지 않습니다.');seen.add(c.label);return {label:c.label,count:c.count,mean:c.mean.slice()}});
 return {format:m.format,field,feature_version:m.feature_version,source:field==='grade'?'AI Hub (aihub.or.kr) — 축산물 품질(QC) 이미지':'예담우 자사몰 / 검토된 상품 대표 이미지',prepared_at:String(m.prepared_at||'').slice(0,40),classes,scale:m.scale.slice(),validation:'별도 현장 검증 전; 정확도 미측정'};
}
const pack=()=>({format:'yw-model-pack-v1',aihub:hub,catalog});
function parsePack(p){if(!p||p.format!=='yw-model-pack-v1')throw Error('모델 묶음 형식이 아닙니다.');return {hub:p.aihub?cleanModel(p.aihub,'grade'):null,catalog:p.catalog?cleanModel(p.catalog,'part'):null}}
function message(s){$('autoMessage').textContent=s}
function save(){try{localStorage.setItem(KEY,JSON.stringify({...pack(),localOverride}))}catch{message('기기 저장 공간 부족: 모델을 내려받아 보관하세요.')}render();if(last)evaluate(last.f,last.valid)}
function render(){
 $('hubStatus').textContent=hub?'등록됨':'미등록';$('catalogStatus').textContent=catalog?'등록됨':'미등록';
 const summary=m=>m.classes.map(c=>c.label+' '+c.count+'장').join(' · ');
 $('hubDetails').textContent=hub?'포함 등급: '+summary(hub)+' / 현장 검증 전':'학습 파일이 필요합니다.';
 $('catalogDetails').textContent=(catalog?'현재 모델: '+summary(catalog):'부위 모델 미등록')+(candidates.length?' / 검토 후보 '+candidates.length+'개':'');
 $('exportModels').disabled=!(hub||catalog);$('removeHub').disabled=!hub;$('removeCatalog').disabled=!catalog;
 $('externalStatus').textContent=hub||catalog?'실험적 참고':'모델 없음';
}
function score(f,m){
 if(!m||!vec(f))return null;
 const ranked=m.classes.map(c=>({label:c.label,d:Math.sqrt(c.mean.reduce((s,v,i)=>s+((f[i]-v)/Math.max(.055,m.scale[i]))**2,0)/17)})).sort((a,b)=>a.d-b.d);
 // 보수적 휴리스틱. 실제 판정 신뢰도 또는 정확도는 아님.
 if(ranked[0].d>2||ranked[1].d-ranked[0].d<.15)return null;
 return ranked[0].label;
}
function reset(){last=null;$('catalogPart').textContent=$('hubGrade').textContent='—';$('externalInfo').textContent='외부 모델은 검증 사례와 별도로 표시됩니다. 공식 등급 및 근내지방도 판정에 사용할 수 없습니다.'}
function evaluate(f,valid){
 last={f,valid};
 $('catalogPart').textContent=catalog&&valid?(score(f,catalog)||'판정 보류'):'—';
 $('hubGrade').textContent=hub&&valid&&$('aihubLoinConfirmed').checked?(score(f,hub)||'판정 보류'):'—';
 $('externalInfo').textContent=hub&&!$('aihubLoinConfirmed').checked?'등심 단면을 확인해야 등급 후보가 표시됩니다. 부위 및 등급 후보는 현장 검증 전 참고값입니다.':'부위 및 등급 후보는 현장 검증 전 참고값입니다. 기존 검증 사례 추정과 별개이며 근내지방도 번호는 제공하지 않습니다.';
}
window.YWAuto={evaluate,reset};
$('aihubLoinConfirmed').onchange=()=>{if(last)evaluate(last.f,last.valid)};
async function jsonFile(input){const f=input.files[0];if(!f)return null;if(f.size>80*1024*1024)throw Error('JSON 파일은 최대 80MB입니다.');return JSON.parse(await f.text())}
function onFile(id,callback){$(id).onchange=async()=>{try{const data=await jsonFile($(id));if(data)callback(data)}catch(e){message('가져오기 실패: '+e.message)}finally{$(id).value=''}}}
onFile('importHub',p=>{hub=cleanModel(p,'grade');localOverride=true;save();message('등급 모델을 이 기기에 저장했습니다.')});
onFile('importModels',p=>{const clean=parsePack(p);hub=clean.hub;catalog=clean.catalog;localOverride=true;save();message('모델 묶음을 이 기기에 저장했습니다.')});
function cleanCandidate(x){
 if(!x||!parts.includes(x.suggested_part)||!vec(x.feature)||!/^\d{1,12}$/.test(String(x.product_no))||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x.preview)||x.preview.length>300000||!/^https:\/\/(www\.)?yedamwoo\.com\//.test(x.source_url)||!(/^[a-f0-9]{64}$/).test(x.image_sha256))return null;
 return {title:String(x.title).slice(0,180),part:x.suggested_part,product_no:String(x.product_no),source_url:x.source_url,sha:x.image_sha256,feature:x.feature,preview:x.preview,checked:false};
}
function candidateRows(){
 const area=$('catalogReview');area.replaceChildren();
 for(const c of candidates){
  const row=document.createElement('div');row.className='candidate';
  const img=document.createElement('img');img.src=c.preview;img.alt='검토할 상품 사진';img.loading='lazy';row.append(img);
  const div=document.createElement('div'),title=document.createElement('div');title.className='candidate-title';title.textContent=c.title;div.append(title);
  const a=document.createElement('a');a.href=c.source_url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='상품 '+c.product_no+' 원본 확인';div.append(a);
  const label=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.checked=c.checked;box.onchange=()=>{c.checked=box.checked};label.append(box,document.createTextNode('사진과 부위 확인 완료'));div.append(label);
  const sel=document.createElement('select');sel.setAttribute('aria-label','확인한 부위');for(const p of parts){const o=document.createElement('option');o.value=p;o.textContent=p;sel.append(o)}sel.value=c.part;sel.onchange=()=>{c.part=sel.value;c.checked=false;box.checked=false};div.append(sel);
  row.append(div);area.append(row)
 }
 $('buildCatalog').disabled=!candidates.length;render();
}
onFile('importCatalog',p=>{
 if(p.format!=='yw-catalog-candidates-v1'||!Array.isArray(p.candidates)||p.candidates.length>500)throw Error('수집 후보 파일 형식이 아닙니다.');
 const ids=new Set(),hashes=new Set();candidates=[];
 for(const x of p.candidates){const c=cleanCandidate(x);if(c&&!ids.has(c.product_no)&&!hashes.has(c.sha)){ids.add(c.product_no);hashes.add(c.sha);candidates.push(c)}}
 candidateRows();message(candidates.length+'개 후보 가져오기 완료. 부위가 명확한 사진만 선택하세요.');
});
$('buildCatalog').onclick=()=>{
 try{
 const groups=new Map();for(const c of candidates.filter(c=>c.checked&&c.part!=='기타')){if(!groups.has(c.part))groups.set(c.part,[]);groups.get(c.part).push(c.feature)}
 const good=[...groups].filter(([,v])=>v.length>=3);
 if(good.length<2)throw Error('서로 다른 상품이 3개 이상인 부위가 최소 2종 필요합니다. 선택한 후보를 확인하세요.');
 const classes=good.map(([label,v])=>({label,count:v.length,mean:Array.from({length:17},(_,i)=>v.reduce((s,f)=>s+f[i],0)/v.length)}));
 const total=classes.reduce((s,c)=>s+c.count,0);
 const scale=Array.from({length:17},(_,i)=>Math.max(.055,Math.sqrt(good.reduce((s,[label,v],j)=>s+v.reduce((a,f)=>a+(f[i]-classes[j].mean[i])**2,0),0)/total)));
 catalog=cleanModel({format:'yw-aggregate-model-v1',feature_version:'yw17-v1',field:'part',classes,scale,prepared_at:new Date().toISOString()},'part');
 localOverride=true;save();message('부위 참고 모델을 생성했습니다. 현장 검증 전 참고용입니다.');
 }catch(e){message('모델 생성 보류: '+e.message)}
};
$('removeHub').onclick=()=>{hub=null;localOverride=true;save();message('이 기기의 등급 모델을 제거했습니다. GitHub 공유 파일은 그대로입니다.')};
$('removeCatalog').onclick=()=>{catalog=null;localOverride=true;save();message('이 기기의 부위 모델을 제거했습니다. GitHub 공유 파일은 그대로입니다.')};
$('exportModels').onclick=()=>{if(!(hub||catalog))return;const url=URL.createObjectURL(new Blob([JSON.stringify(pack(),null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='models.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
async function refresh(interactive=false){
 try{const r=await fetch('./models.json',{cache:'no-store'});if(!r.ok)throw Error('공유 models.json 없음');const clean=parsePack(await r.json());if(!interactive&&localOverride)return;hub=clean.hub;catalog=clean.catalog;localOverride=false;save();message('GitHub 공유 모델을 불러왔습니다.')}
 catch(e){if(interactive)message('공유 모델 불러오기 실패: '+e.message+' (기존 모델 유지)')}
}
$('refreshModels').onclick=()=>refresh(true);
try{const s=localStorage.getItem(KEY);if(s){const raw=JSON.parse(s),p=parsePack(raw);hub=p.hub;catalog=p.catalog;localOverride=raw.localOverride===true}}catch{}
render();reset();refresh();
})();
