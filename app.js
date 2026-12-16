const $=s=>document.querySelector(s),app=$('#app');
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const fd=x=>x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
const md=d=>String(d).slice(5).replace('-','/');
const dowOf=ds=>{const p=String(ds).split('-').map(Number);return new Date(p[0],(p[1]||1)-1,p[2]||1).getDay()};
const DOW_L=['日','月','火','水','木','金','土'];
const _CATL=(typeof CATL!=='undefined'&&Array.isArray(CATL))?CATL:['マシン','ダンベル','バーベル','ケーブル','自重','その他'];
const _QT_DEF=(typeof QT_DEF!=='undefined'&&QT_DEF)?QT_DEF:{'マシン':['シート位置','パッド位置','アタッチメント'],'ケーブル':['滑車位置','アタッチメント']};
const APP_VER='p4-ai2';
const AI_KEY='gymlog-ai-cfg',AI_CHAT_KEY='gymlog-ai-chat';
const openTip=new Set(),openMemo=new Set();
let DB,zp=null,phName='',lastFromEdit=false,forceBwOpen=false;const PH={};
let aiModels=[],aiBusy=false,aiKeyShow=false,aiStatusMsg='',aiLastUsedModel='';
const AI_REQ_TIMEOUT=25000;
const AI_FALLBACK_DEFAULTS=['gemini-3.5-flash-lite','gemini-2.5-flash-lite','gemini-2.5-flash'];
const TIP_FEWSHOT=[
 {name:'ダンベルベンチプレス',cat:'ダンベル',target:'10回×3',w:'10回目がきつく、あと1〜2回できる重さ。最初は軽めで始め、3セットとも10回できたら次回2kg前後上げる。',k:'手首を立て、前腕を床と垂直に。下ろすときに2〜3秒かける。腰を反らしすぎない。'},
 {name:'ラットプルダウン',cat:'マシン',target:'10回×3',w:'上体を大きく倒さず、反動を使わずに10回引ける重さ。',k:'手で引かず「肘を腰に向ける」意識で。肩をすくめない。戻すときは腕を伸ばしきって背中を伸ばす。'}
];
const TIP_SYS=`筋トレ記録アプリの種目ガイド作成係です。次のお手本2件と同じトーン（簡潔な常体、スマホで読みやすい短文）で、指定種目の「w（重量ガイド）」と「k（コツ・注意）」をJSON {"w":"...","k":"..."} のみで返してください。\nルール：\n- w: 種目名の下に1〜2行で表示。過去記録があればそれを踏まえて次回の目安を、なければ初回重量の選び方とアップ目安を40〜80文字程度で書く。自重種目は「重量は不要」と書く。\n- k: フォームの意識点・テンポ・怪我予防を40〜100文字程度で書く。\n\nお手本：\n${JSON.stringify(TIP_FEWSHOT)}`;
function loadAiCfg(){
 try{
  const o=JSON.parse(localStorage.getItem(AI_KEY));
  if(o&&typeof o==='object')return Object.assign({key:'',model:'',fallback:'',profile:'',useData:true,models:[]},o,{models:Array.isArray(o.models)?o.models:[]});
 }catch(e){}
 return {key:'',model:'',fallback:'',profile:'',useData:true,models:[]};
}
function saveAiCfg(){try{localStorage.setItem(AI_KEY,JSON.stringify(aiCfg))}catch(e){toast('AI設定を保存できません')}}
function loadAiChat(){
 try{
  const a=JSON.parse(localStorage.getItem(AI_CHAT_KEY));
  if(Array.isArray(a))return a.filter(x=>x&&(x.role==='user'||x.role==='model')&&typeof x.text==='string').slice(-24);
 }catch(e){}
 return [];
}
function saveAiChat(){try{localStorage.setItem(AI_CHAT_KEY,JSON.stringify(aiChat.slice(-24)))}catch(e){}}
let aiCfg=loadAiCfg(),aiChat=loadAiChat();
aiModels=aiCfg.models.slice();

function dbo(){return DB||(DB=new Promise((ok,ng)=>{const r=indexedDB.open('gymlog-photos',1);r.onupgradeneeded=()=>r.result.createObjectStore('p',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>ng(r.error)}))}
function tx(m,f){return dbo().then(d=>new Promise((ok,ng)=>{const t=d.transaction('p',m),q=f(t.objectStore('p'));t.oncomplete=()=>ok(q&&q.result);t.onerror=()=>ng(t.error)}))}
const dbPut=p=>tx('readwrite',s=>s.put(p)),dbDel=id=>tx('readwrite',s=>s.delete(id)),dbClear=()=>tx('readwrite',s=>s.clear()),dbAll=()=>tx('readonly',s=>s.getAll());
async function loadPhotos(){try{const a=await dbAll();for(const k in PH)delete PH[k];(a||[]).sort((x,y)=>x.t-y.t).forEach(p=>(PH[p.name]=PH[p.name]||[]).push(p))}catch(e){}}
function shrink(f){return new Promise((ok,ng)=>{const u=URL.createObjectURL(f),im=new Image();im.onload=()=>{const k=Math.min(1,640/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);ok(c.toDataURL('image/jpeg',.75))};im.onerror=()=>ng();im.src=u})}

/* ---------- storage / state ---------- */
function normDays(a,fb){
 if(!Array.isArray(a))return fb.slice();
 return [...new Set(a.map(Number).filter(n=>n>=0&&n<=6))].sort((x,y)=>x-y);
}
function normSettings(raw){
 const s=Object.assign({auto:true,rest:90},raw||{});
 s.gymDays=normDays(s.gymDays,[1,3,5]);
 s.bwMode=['gym','daily','custom','off'].includes(s.bwMode)?s.bwMode:'gym';
 s.bwDays=normDays(s.bwDays,s.gymDays);
 return s;
}
function load(){
 try{
  const o=JSON.parse(localStorage.getItem(KEY));
  if(o&&Array.isArray(o.menus)&&o.menus.length&&Array.isArray(o.logs)){
   return Object.assign(DEF(),{stretches:{},tips:{},cats:{},qtags:{},calOv:{},aiEvals:{}},o,{
    stretches:(o.stretches&&typeof o.stretches==='object')?o.stretches:{},
    tips:(o.tips&&typeof o.tips==='object')?o.tips:{},
    cats:(o.cats&&typeof o.cats==='object')?o.cats:{},
    qtags:(o.qtags&&typeof o.qtags==='object')?o.qtags:{},
    calOv:(o.calOv&&typeof o.calOv==='object')?o.calOv:{},
    aiEvals:(o.aiEvals&&typeof o.aiEvals==='object')?o.aiEvals:{},
    bw:Array.isArray(o.bw)?o.bw:[],
    settings:normSettings(o.settings)
   });
  }
 }catch(e){}
 return Object.assign(DEF(),{stretches:{},tips:{},cats:{},qtags:{},calOv:{},aiEvals:{},settings:normSettings({})});
}
let S=load();
function sorted(){return [...S.logs].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.id-b.id)}
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){toast('保存できません（容量不足）')}}
const blank=()=>({w:'',r:'',done:false});
const nsets=t=>parseInt((String(t).match(/[×x]\s*(\d+)/)||[])[1])||3;
const topReps=t=>{const m=String(t).match(/(\d+)(?:\s*[〜~\-ー]\s*(\d+))?\s*[回秒]/);return m?+(m[2]||m[1]):0};
const fmtSets=s=>s.map(x=>x.w+'×'+x.r).join(' / ');
const e1=(w,r)=>w>0?(r===1?w:w*(1+r/30)):0;
const r1=n=>Math.round(n*10)/10;
function lastQtags(n){
 if(S.qtags&&S.qtags[n]&&typeof S.qtags[n]==='object'&&Object.keys(S.qtags[n]).length)return Object.assign({},S.qtags[n]);
 const l=sorted();
 for(let i=l.length-1;i>=0;i--){
  const e=l[i].exercises.find(x=>x.name===n&&x.qtags&&Object.keys(x.qtags).length);
  if(e)return Object.assign({},e.qtags);
 }
 return {};
}
function build(i){
 i=(i>=0&&i<S.menus.length)?i:0;
 return {date:today(),menuIdx:i,memo:'',exercises:S.menus[i].exercises.map(e=>({name:e.name,target:e.target,note:'',qtags:Object.assign({},lastQtags(e.name)),sets:Array.from({length:nsets(e.target)},blank)}))};
}
function loadDraft(){
 try{
  const d=JSON.parse(localStorage.getItem(DKEY));
  if(d&&Array.isArray(d.exercises)&&S.menus[d.menuIdx]){
   d.exercises.forEach(e=>{
    if(e.note==null)e.note='';
    if(!e.qtags||typeof e.qtags!=='object')e.qtags=Object.assign({},lastQtags(e.name));
   });
   return d;
  }
 }catch(e){}
 return build(S.next);
}
let draft=loadDraft();
function saveDraft(){try{localStorage.setItem(DKEY,JSON.stringify(draft))}catch(e){}}
const dirty=d=>!!d.memo||d.exercises.some(e=>(e.note&&e.note.trim())||e.sets.some(s=>s.w!==''||s.r!==''||s.done));
function syncDraftMenu(mi){
 if(mi!==draft.menuIdx)return;
 const m=S.menus[mi];if(!m)return;
 if(!dirty(draft)&&!draft.exercises.some(e=>e.swapped)){draft=build(mi);saveDraft();return}
 draft.exercises.forEach(de=>{
  if(de.swapped)return;
  const me=m.exercises.find(x=>x.name===de.name);
  if(me)de.target=me.target;
 });
 saveDraft();
}
function prevOf(name){const l=sorted();for(let i=l.length-1;i>=0;i--){const e=l[i].exercises.find(x=>x.name===name&&x.sets.length);if(e)return{date:l[i].date,sets:e.sets}}return null}

let tab='rec',chartView='ex',chartEx='',chartCat='すべて',chartQ='',chartM='max',balP='week',volM=-1,tt;
function toast(m,ms=1900){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),ms)}

/* ---------- schedule / weigh-in helpers ---------- */
function isGymDow(dow){return (S.settings.gymDays||[1,3,5]).includes(dow)}
function isBwDay(ds){
 const m=S.settings.bwMode||'gym';
 if(m==='off')return false;
 if(m==='daily')return true;
 if(m==='custom')return (S.settings.bwDays||[]).includes(dowOf(ds));
 return isGymDow(dowOf(ds));
}
function daysText(arr){return arr.length?arr.map(d=>DOW_L[d]).join('・'):'なし'}
function doneDatesSet(){
 const s=new Set();
 S.logs.forEach(l=>{if(l.date)s.add(l.date)});
 Object.keys(S.calOv||{}).forEach(d=>{if(S.calOv[d]==='done')s.add(d)});
 return s;
}
function saveBwValue(d,v,silent){
 if(!(v>20&&v<300)){if(!silent)toast('体重を入力してください（20〜300kg）');return false}
 S.bw=(S.bw||[]).filter(x=>x.d!==d).concat({d:d,w:r1(v)}).sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0);
 save();
 return true;
}
function bwBannerHTML(){
 const t=today(),todayRec=(S.bw||[]).find(x=>x.d===t);
 const show=forceBwOpen||(isBwDay(t)&&!todayRec&&S.bwDismiss!==t);
 if(!show)return '';
 const prev=(S.bw||[]).slice().reverse().find(x=>x.d<t);
 const sub=todayRec?`今日の記録：${todayRec.w}kg（入力すると上書きできます）`:(prev?`前回(${md(prev.d)})：${prev.w}kg`:'まだ体重の記録がありません');
 const ph=todayRec?todayRec.w:(prev?prev.w:'60.0');
 return `<div class="card bwb">
  <div class="eh"><b>${forceBwOpen?'体重を記録':'今朝の体重を記録（測定日）'}</b><button type="button" class="mini ghost" data-a="bwclose">あとで</button></div>
  <p class="sub" style="margin-top:4px">${sub}</p>
  <div class="bwb-row"><input type="number" id="bwqv" inputmode="decimal" step="0.1" placeholder="${esc(ph)}" aria-label="今日の体重"><span class="tg">kg</span><button type="button" class="mini bwb-save" data-a="bwquick">保存</button></div>
 </div>`;
}
function saveBwQuick(){
 const el=$('#bwqv');if(!el)return;
 const v=parseFloat(String(el.value||'').replace(',','.'));
 if(!saveBwValue(today(),v))return;
 forceBwOpen=false;S.bwDismiss='';save();
 toast(`体重 ${r1(v)}kg を記録しました`);
 render();
}
function saveBwForm(){
 const vEl=$('#bwv'),dEl=$('#bwd');if(!vEl)return;
 const v=parseFloat(String(vEl.value||'').replace(',','.')),d=(dEl&&dEl.value)||today();
 if(!saveBwValue(d,v))return;
 if(d===today())forceBwOpen=false;
 toast(`体重 ${r1(v)}kg を記録しました`);
 if(tab==='chart')updChartBody();else renderHist();
}
function handleUrlParams(){
 try{
  const p=new URLSearchParams(location.search);
  let changed=false,msg='';
  if(p.has('save_weight')){
   const raw=p.get('save_weight');
   const v=parseFloat(String(raw||'').replace(',','.'));
   const ds=p.get('date');
   const dStr=(ds&&/^\d{4}-\d{2}-\d{2}$/.test(ds))?ds:today();
   if(saveBwValue(dStr,v,true)){
    forceBwOpen=false;
    msg=`体重 ${r1(v)}kg を記録しました（${md(dStr)}）`;
   }else{
    msg=`体重の値を確認してください（${raw}）`;
   }
   p.delete('save_weight');p.delete('date');changed=true;
  }
  if(p.has('open_weight')){
   const ow=p.get('open_weight');
   if(ow!=='0'&&ow!=='false'){forceBwOpen=true;tab='rec'}
   p.delete('open_weight');changed=true;
  }
  if(changed){
   const q=p.toString();
   try{history.replaceState(null,'',location.pathname+(q?'?'+q:'')+location.hash)}catch(e){}
  }
  return msg;
 }catch(e){return ''}
}

/* ---------- data helpers ---------- */
function guessCat(n){
 n=String(n||'');
 if(/ダンベル/.test(n))return 'ダンベル';
 if(/バーベル|ベンチプレス|スクワット|デッドリフト/.test(n))return 'バーベル';
 if(/ケーブル/.test(n))return 'ケーブル';
 if(/マシン|レッグ|ラット|ヒップ|アダクション|アブダクション|クランチ|チェスト|ロウ/.test(n))return 'マシン';
 if(/プランク|腕立て|懸垂|自重|ディップス|ブリッジ/.test(n))return '自重';
 return 'その他';
}
const catOf=n=>((S.cats||{})[n])||((typeof CAT!=='undefined'&&CAT[n])?CAT[n]:guessCat(n));
const tipOf=n=>Object.assign({},(typeof TIPS!=='undefined'&&TIPS[n])||{},((S.tips||{})[n])||{});
const cue=n=>((S.cues||{})[n])||(tipOf(n).w||'');
function strLines(i,k){
 const s=S.stretches&&S.stretches[i]&&Array.isArray(S.stretches[i][k])?S.stretches[i][k]:null;
 if(s)return s;
 return (typeof STR!=='undefined'&&STR[i]&&Array.isArray(STR[i][k]))?STR[i][k]:[];
}
function exTarget(n){
 for(const m of S.menus){const e=m.exercises.find(x=>x.name===n);if(e&&e.target)return e.target}
 const d=draft&&draft.exercises.find(x=>x.name===n);
 return d?d.target:'';
}
function memoHist(n){
 const out=[];
 sorted().reverse().forEach(l=>{
  const e=l.exercises.find(x=>x.name===n);
  if(!e||!e.note||!String(e.note).trim())return;
  let stat='';
  if(e.sets&&e.sets.length){
   const bw=e.sets.every(s=>s.w===0);
   if(bw){
    const mr=Math.max(...e.sets.map(s=>s.r));
    stat='最大 '+mr+(/秒/.test(exTarget(n))?'秒':'回');
   }else{
    const best=e.sets.reduce((a,b)=>(b.w>a.w||(b.w===a.w&&b.r>a.r))?b:a,e.sets[0]);
    stat='最大 '+best.w+'kg×'+best.r+'回';
   }
  }
  out.push({date:l.date,stat:stat,note:String(e.note).trim()});
 });
 return out;
}
function exCount(n){let c=0;S.logs.forEach(l=>{if(l.exercises.some(e=>e.name===n))c++});return c}
function bpIndex(n){const b=(typeof BP!=='undefined'&&BP[n])||'';const i=(typeof BPL!=='undefined'?BPL.indexOf(b):-1);return i>=0?i:99}

/* ---------- Gemini AI helpers ---------- */
function aiReady(){return !!(aiCfg.key&&aiCfg.key.trim()&&aiCfg.model&&aiCfg.model.trim())}
function fmtAi(s){
 let h=esc(String(s||''));
 h=h.replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
 h=h.replace(/^[\t ]*[\*\-・]\s+(.*)$/gm,'<div class="ai-li">・$1</div>');
 h=h.replace(/^#{1,4}\s+(.*)$/gm,'<div class="ai-h">$1</div>');
 h=h.replace(/\n{2,}/g,'<div class="ai-sp"></div>');
 h=h.replace(/\n/g,'<br>');
 h=h.replace(/(<\/div>)<br>/g,'$1');
 h=h.replace(/<br>(<div class="ai-(?:li|h|sp)">)/g,'$1');
 return h;
}
function aiErrText(status,raw){
 let msg='';
 try{const j=JSON.parse(raw);if(j&&j.error&&j.error.message)msg=j.error.message}catch(e){}
 if(status===400)return 'リクエスト形式またはモデル名を確認してください'+(msg?'（'+msg+'）':'');
 if(status===401||status===403)return 'APIキーが無効か権限がありません。AI Studioのキーを確認してください'+(msg?'（'+msg+'）':'');
 if(status===404)return '指定モデルが見つかりません。「モデル一覧を取得」で選び直してください';
 if(status===429)return '利用枠の上限（レート制限）に達しました。少し待ってから試してください';
 if(status===503)return 'サーバーが混雑しています（503）。自動リトライ・代替モデル切替も失敗しました。少し待ってから試してください';
 if(status===500||status===502||status===504)return 'サーバー側で一時的なエラーが発生しました（'+status+'）。少し待ってから試してください';
 return 'APIエラー('+status+')'+(msg?'：'+msg:'');
}
const aiSleep=ms=>new Promise(r=>setTimeout(r,ms));
function makeAiErr(message,status,retryable){
 const e=new Error(message);
 if(status!=null)e.status=status;
 e.retryable=!!retryable;
 return e;
}
function getAiFallbackModels(primary){
 const out=[],seen=new Set([primary]);
 const add=id=>{id=String(id||'').trim();if(!id||seen.has(id))return;seen.add(id);out.push(id)};
 if(aiCfg.fallback)add(aiCfg.fallback);
 const pool=Array.isArray(aiModels)?aiModels:[];
 const lites=pool.filter(m=>/flash[-_]?lite/i.test(m.id)).sort((a,b)=>b.id.localeCompare(a.id));
 const flashes=pool.filter(m=>/flash/i.test(m.id)&&!/flash[-_]?lite/i.test(m.id)).sort((a,b)=>b.id.localeCompare(a.id));
 lites.forEach(m=>add(m.id));
 flashes.forEach(m=>add(m.id));
 AI_FALLBACK_DEFAULTS.forEach(add);
 return out.slice(0,5);
}
async function aiFetchOnce(modelId,opts){
 const url='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(modelId)+':generateContent';
 const body={contents:opts.contents,generationConfig:Object.assign({temperature:0.6,maxOutputTokens:2048},opts.gen||{})};
 if(opts.system)body.systemInstruction={parts:[{text:opts.system}]};
 const ac=(typeof AbortController!=='undefined')?new AbortController():null;
 const tid=ac?setTimeout(()=>ac.abort(),opts.timeout||AI_REQ_TIMEOUT):null;
 let res;
 try{
  const init={method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':aiCfg.key.trim()},body:JSON.stringify(body)};
  if(ac)init.signal=ac.signal;
  res=await fetch(url,init);
 }catch(e){
  if(tid)clearTimeout(tid);
  const isAbort=e&&e.name==='AbortError';
  throw makeAiErr(isAbort?'応答がタイムアウトしました。電波状況を確認するか少し待って試してください':'通信できませんでした。電波状況やAPIキー設定を確認してください',0,true);
 }
 if(tid)clearTimeout(tid);
 const raw=await res.text();
 if(!res.ok){
  const retryable=(res.status===503||res.status===500||res.status===502||res.status===504||res.status===429);
  throw makeAiErr(aiErrText(res.status,raw),res.status,retryable);
 }
 let data;try{data=JSON.parse(raw)}catch(e){throw makeAiErr('応答の解析に失敗しました',200,false)}
 const cand=data&&data.candidates&&data.candidates[0];
 const parts=(cand&&cand.content&&cand.content.parts)||[];
 const text=parts.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('').trim();
 if(!text){
  const reason=(cand&&cand.finishReason)||(data&&data.promptFeedback&&data.promptFeedback.blockReason)||'';
  throw makeAiErr('回答が空でした'+(reason?'（'+reason+'）':''),200,false);
 }
 return text;
}
async function aiGenerate(opts){
 if(!aiReady())throw makeAiErr('先に「履歴・保存」タブのGemini AI設定でAPIキーとモデルを設定してください',0,false);
 const primary=aiCfg.model.trim();
 let lastErr=null;
 for(let a=0;a<2;a++){
  try{
   const text=await aiFetchOnce(primary,opts);
   aiLastUsedModel=primary;
   return text;
  }catch(e){
   lastErr=e;
   if(!e.retryable)throw e;
   if(e.status===429)break;
   if(a===0){
    if(typeof opts.onStatus==='function')opts.onStatus('混雑中…再試行中');
    await aiSleep(800+Math.floor(Math.random()*300));
   }
  }
 }
 const fallbacks=getAiFallbackModels(primary);
 let fbAttempts=0;
 for(const fb of fallbacks){
  if(fbAttempts>=2)break;
  if(typeof opts.onStatus==='function')opts.onStatus(fb+' に切替中…');
  try{
   await aiSleep(500+Math.floor(Math.random()*250));
   const text=await aiFetchOnce(fb,opts);
   aiLastUsedModel=fb;
   if(!opts.quietFallbackToast)toast('混雑のため '+fb+' に自動で切り替えました',2800);
   return text;
  }catch(e){
   if(e.status===404)continue;
   lastErr=e;
   if(!e.retryable)throw e;
   fbAttempts++;
  }
 }
 throw lastErr||makeAiErr('AIの呼び出しに失敗しました',0,false);
}
function bpCounts(from){
 const c={};
 S.logs.filter(l=>l.date>=from).forEach(l=>l.exercises.forEach(e=>{
  const k=(typeof BP!=='undefined'&&BP[e.name])||'その他';
  c[k]=(c[k]||0)+e.sets.length;
 }));
 return c;
}
function buildAiContext(){
 const t=today(),wkFrom=weekDates()[0],dd=doneDatesSet();
 let wkDone=0;dd.forEach(x=>{if(x>=wkFrom&&x<=today())wkDone++});
 const m4d=new Date();m4d.setDate(m4d.getDate()-27);
 const bwk=bpCounts(wkFrom),bm4=bpCounts(fd(m4d));
 const bwArr=S.bw||[],bwTail=bwArr.slice(-5);
 const bwInfo=bwArr.length?{latest:bwArr[bwArr.length-1],diffFromStart:r1(bwArr[bwArr.length-1].w-bwArr[0].w),recent:bwTail}:null;
 const exList=names().slice(0,30).map(n=>{
  const {pts,bw}=series(n);
  if(!pts.length)return null;
  const lat=pts[pts.length-1],prv=pts.length>1?pts[pts.length-2]:null;
  const bestW=Math.max(...pts.map(p=>p.max)),bestE=Math.max(...pts.map(p=>p.e1));
  const qt=lastQtags(n);
  return {name:n,cat:catOf(n),cnt:pts.length,bwOnly:bw,latest:lat.date+' '+fmtSets(lat.sets),prev:prv?prv.date+' '+fmtSets(prv.sets):'',bestMax:bestW,bestE1RM:bestE,lastNote:lat.memo||'',qtags:Object.keys(qt).length?qt:undefined};
 }).filter(Boolean);
 const recentLogs=sorted().slice(-5).reverse().map(l=>({date:l.date,menu:l.menu,vol:logVol(l),dur:l.dur||null,memo:l.memo||''}));
 const ctx={
  today:t+'('+DOW_L[dowOf(t)]+')',
  gymDays:daysText(S.settings.gymDays||[1,3,5]),
  weeklyGoal:S.settings.goal||((S.settings.gymDays||[1,3,5]).length||3),
  thisWeekDone:wkDone,
  nextMenu:(S.menus[S.next]||{}).name||'',
  menus:S.menus.map((m,i)=>({no:i+1,name:m.name,sub:m.sub,exercises:m.exercises.map(e=>e.name+'['+catOf(e.name)+'] '+e.target)})),
  bodyweight:bwInfo,
  bodyPartSets:{thisWeek:bwk,last4Weeks:bm4},
  exerciseSummary:exList,
  recentSessions:recentLogs
 };
 if(aiCfg.profile&&aiCfg.profile.trim())ctx.userProfile=aiCfg.profile.trim();
 return JSON.stringify(ctx);
}
function trimAiEvals(){
 if(!S.aiEvals)return;
 const keys=Object.keys(S.aiEvals).sort((a,b)=>Number(a)-Number(b));
 while(keys.length>15){const k=keys.shift();delete S.aiEvals[k]}
}
function aiMount(){
 if(!$('#aibtn')){
  const btn=document.createElement('button');
  btn.id='aibtn';btn.type='button';btn.dataset.a='aiopen';btn.setAttribute('aria-label','AIトレーナーに相談');
  btn.textContent='AI相談';
  document.body.appendChild(btn);
 }
 if(!$('#aimodal')){
  const m=document.createElement('div');
  m.id='aimodal';m.dataset.a='aiclose';m.hidden=true;
  document.body.appendChild(m);
 }
}
function renderAiModal(){
 const root=$('#aimodal');if(!root)return;
 const quicks=['今日のメニューを相談','停滞している種目と対策','部位バランスはどう？','次回の重量アップ候補'];
 const ready=aiReady();
 const msgs=aiChat.length?aiChat.map(c=>`<div class="ai-msg ${c.role==='user'?'u':'m'}">${c.role==='user'?esc(c.text).replace(/\n/g,'<br>'):fmtAi(c.text)}</div>`).join(''):`<div class="ai-empty">${ready?'筋トレのメニュー・フォーム・重量アップ・負荷配分など、何でも相談できます。':'APIキーとモデルを設定すると使えるようになります。'}</div>`;
 const setupWarn=ready?'':`<div class="ai-warn"><p>Gemini APIキーまたはモデルが未設定です。</p><button type="button" class="mini" data-a="aigoto">設定を開く</button></div>`;
 root.innerHTML=`<div class="ai-sheet">
  <div class="ai-hd">
   <div><b>AIトレーナー</b><small>${ready?esc(aiCfg.model):'未設定'}</small></div>
   <div class="tb2" style="margin:0"><button type="button" class="mini ghost" data-a="aiclear">履歴消去</button><button type="button" class="mini ghost" data-a="aiclose">閉じる</button></div>
  </div>
  ${setupWarn}
  <div class="ai-msgs" id="aiMsgs">${msgs}${aiBusy?'<div class="ai-msg m ai-wait">考え中…</div>':''}</div>
  <div class="ai-quick">${quicks.map(q=>`<button type="button" data-a="aiquick" data-q="${esc(q)}"${aiBusy||!ready?' disabled':''}>${esc(q)}</button>`).join('')}</div>
  <div class="ai-foot">
   <label class="sw" style="margin:0 0 6px;font-size:12px"><input type="checkbox" id="aiUseData"${aiCfg.useData!==false?' checked':''}>アプリ内の集計データを参照して回答</label>
   <div class="ai-inrow">
    <textarea id="aiIn" rows="2" placeholder="質問を入力（例：ダンベルの重量を上げる目安は？）"${aiBusy?' disabled':''}></textarea>
    <button type="button" class="ai-send" data-a="aisend"${aiBusy||!ready?' disabled':''}>送信</button>
   </div>
  </div>
 </div>`;
 const box=$('#aiMsgs');if(box)box.scrollTop=box.scrollHeight;
}
function aiOpen(){aiMount();const m=$('#aimodal');if(!m)return;m.hidden=false;renderAiModal()}
function aiClose(){const m=$('#aimodal');if(m)m.hidden=true}
async function aiSend(overrideText){
 if(aiBusy)return;
 if(!aiReady()){toast('先に「履歴・保存」でGemini APIキーとモデルを設定してください',3000);return}
 const inp=$('#aiIn');
 const text=String(overrideText!=null?overrideText:(inp?inp.value:'')).trim();
 if(!text)return;
 if(inp)inp.value='';
 aiChat.push({role:'user',text:text,t:Date.now()});
 if(aiChat.length>24)aiChat=aiChat.slice(-24);
 saveAiChat();
 aiBusy=true;renderAiModal();
 const sys='あなたは日本の筋トレ記録アプリに組み込まれた専属AIパーソナルトレーナーです。ユーザーの過去の推移サマリー・部位バランス・体重・予定メニューを踏まえ、実践的で簡潔かつ丁寧な日本語で答えてください。痛みや怪我の不安がある場合は無理をさせず受診やフォーム見直しを勧めてください。'+(aiCfg.useData!==false?'\n\n【アプリ内の集計データ（JSON）】\n'+buildAiContext():'');
 const recent=aiChat.slice(-12);
 const contents=[];
 recent.forEach(c=>{
  if(!contents.length&&c.role!=='user')return;
  if(contents.length&&contents[contents.length-1].role===c.role){
   contents[contents.length-1].parts[0].text+='\n'+c.text;
  }else{
   contents.push({role:c.role,parts:[{text:c.text}]});
  }
 });
 try{
  const reply=await aiGenerate({system:sys,contents:contents,gen:{temperature:0.6,maxOutputTokens:2048}});
  aiChat.push({role:'model',text:reply,t:Date.now()});
  if(aiChat.length>24)aiChat=aiChat.slice(-24);
  saveAiChat();
 }catch(e){
  aiChat.pop();saveAiChat();
  toast(e.message||'送信に失敗しました',3500);
  aiBusy=false;renderAiModal();
  const box=$('#aiIn');if(box)box.value=text;
  return;
 }
 aiBusy=false;renderAiModal();
}
function aiEvalContextFor(log){
 const all=sorted();
 const idx=all.findIndex(x=>String(x.id)===String(log.id));
 const before=idx>=0?all.slice(0,idx):all.filter(x=>x.date<log.date||(x.date===log.date&&x.id<log.id));
 const prevSame=before.filter(x=>x.menuIdx===log.menuIdx).pop()||null;
 const prs=[];
 log.exercises.forEach(e=>{
  const hist=before.map(l=>l.exercises.find(x=>x.name===e.name&&x.sets.length)).filter(Boolean);
  if(!hist.length)return;
  const bw=e.sets.every(s=>s.w===0),m=s=>bw?s.r:s.w,m1=s=>bw?s.r:e1(s.w,s.r);
  const cw=Math.max(...e.sets.map(m)),c1=Math.max(...e.sets.map(m1));
  let pw=0,p1=0;hist.forEach(h=>h.sets.forEach(s=>{pw=Math.max(pw,m(s));p1=Math.max(p1,m1(s))}));
  if(cw>pw||r1(c1)>r1(p1))prs.push(e.name);
 });
 const vol=logVol(log),pv=prevSame?logVol(prevSame):0;
 const rpeLab=['未記録','余裕','ふつう','限界'];
 const curEx=log.exercises.map(e=>({name:e.name,cat:catOf(e.name),sets:e.sets.map(s=>s.w+'kg×'+s.r+'('+rpeLab[s.q||0]+')'),note:e.note||''}));
 const prevEx=prevSame?prevSame.exercises.map(e=>({name:e.name,sets:fmtSets(e.sets)})):null;
 const wkFrom=weekDates()[0],m4d=new Date();m4d.setDate(m4d.getDate()-27);
 const bwVal=bwAt(log.date);
 return JSON.stringify({
  session:{date:log.date,menu:log.menu,vol:vol,durMin:log.dur||null,kcal:log.kcal||null,memo:log.memo||'',exercises:curEx},
  prevSameMenu:prevSame?{date:prevSame.date,vol:pv,volDiffPct:pv>0?Math.round(100*(vol-pv)/pv):null,exercises:prevEx}:null,
  prsHit:prs,
  bodyweightUsed:bwVal,
  bodyPartSets:{thisWeek:bpCounts(wkFrom),last4Weeks:bpCounts(fd(m4d))},
  nextMenu:(S.menus[S.next]||{}).name||'',
  userProfile:(aiCfg.profile||'').trim()||undefined
 });
}
async function runAiEval(logId,btn,box,isDark){
 if(aiBusy)return;
 if(!aiReady()){toast('先に「履歴・保存」でGemini APIキーとモデルを設定してください',3200);return}
 const log=S.logs.find(x=>String(x.id)===String(logId));if(!log)return;
 aiBusy=true;
 if(btn){btn.disabled=true;btn.textContent='評価中…'}
 if(box){box.innerHTML='<div class="ai-wait">AIが今回のトレーニングを分析中…</div>';box.hidden=false}
 const sys='あなたは日本の筋トレアプリのコーチです。完了した1回分のトレーニングデータを分析し、スマホで読みやすく箇条書き中心で簡潔に評価してください。見出しは次の3つだけにしてください：\n1. **前回比較・良かった点**\n2. **負荷・部位バランスの所見**\n3. **次回の目標（重量・回数の目安）**';
 const prompt='次のトレーニング結果を評価してください：\n'+aiEvalContextFor(log);
 try{
  const reply=await aiGenerate({system:sys,contents:[{role:'user',parts:[{text:prompt}]}],gen:{temperature:0.5,maxOutputTokens:1800}});
  S.aiEvals=S.aiEvals||{};S.aiEvals[String(log.id)]=reply;trimAiEvals();save();
  if(box){
   box.innerHTML=`<div class="ai-res${isDark?' dark':''}">${fmtAi(reply)}<div class="tb2"><button type="button" class="mini" data-a="aifollow" data-id="${log.id}">続きをAIに相談</button></div></div>`;
   box.hidden=false;
  }
  if(btn)btn.textContent='AIで再評価';
 }catch(e){
  if(box)box.innerHTML=`<div class="ai-err">${esc(e.message||'評価に失敗しました')}</div>`;
  toast(e.message||'評価に失敗しました',3200);
  if(btn)btn.textContent='AIで今回のトレを評価';
 }finally{
  aiBusy=false;if(btn)btn.disabled=false;
 }
}
function hasFullTip(n){
 const w=String(cue(n)||'').trim();
 const k=String(tipOf(n).k||'').trim();
 return !!(w&&k);
}
function missingTipIndices(mi){
 const m=S.menus[mi];if(!m)return [];
 const seen=new Set(),out=[];
 m.exercises.forEach((e,ei)=>{
  const nm=(e.name||'').trim();
  if(!nm||seen.has(nm))return;
  seen.add(nm);
  if(!hasFullTip(nm))out.push(ei);
 });
 return out;
}
function updEditTipButtons(mi){
 const m=S.menus[mi];if(!m)return;
 m.exercises.forEach((e,ei)=>{
  const gb=document.querySelector(`[data-a="aigen"][data-m="${mi}"][data-e="${ei}"]`);
  if(gb&&!gb.disabled)gb.textContent=hasFullTip((e.name||'').trim())?'AIで作り直す':'AIでガイド・コツ生成';
 });
 const bb=document.querySelector(`[data-a="aigenbatch"][data-m="${mi}"]`);
 if(bb&&!bb.disabled){
  const cnt=missingTipIndices(mi).length;
  bb.textContent=cnt?'空の種目だけAIで一括生成（残り'+cnt+'件）':'AI一括生成（すべて登録済み）';
 }
}
function updEditTipUI(mi,ei){
 const m=S.menus[mi];
 if(m&&ei!=null&&m.exercises[ei]){
  const nm=(m.exercises[ei].name||'').trim();
  const wEl=document.querySelector(`[data-m="${mi}"][data-e="${ei}"][data-f="ew"]`);
  const kEl=document.querySelector(`[data-m="${mi}"][data-e="${ei}"][data-f="ek"]`);
  if(wEl)wEl.value=cue(nm);
  if(kEl)kEl.value=tipOf(nm).k||'';
 }
 updEditTipButtons(mi);
}
function parseTipJson(txt){
 let obj=null;
 const cleaned=String(txt||'').replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();
 try{obj=JSON.parse(cleaned)}catch(e1){
  const mt=cleaned.match(/\{[\s\S]*\}/);
  if(mt)try{obj=JSON.parse(mt[0])}catch(e2){}
 }
 if(!obj||(!String(obj.w||'').trim()&&!String(obj.k||'').trim()))throw makeAiErr('生成結果の形式を読み取れませんでした',200,false);
 return {w:obj.w!=null?String(obj.w).trim():'',k:obj.k!=null?String(obj.k).trim():''};
}
async function requestTipObj(ex,onStatus){
 const nm=(ex.name||'').trim(),cat=catOf(nm),tg=ex.target||'10回×3',p=prevOf(nm),bw=bwAt(today());
 const userObj={name:nm,cat:cat,target:tg};
 if(p)userObj.lastLog=p.date+' '+fmtSets(p.sets);
 if(bw!=null)userObj.bodyweight=bw+'kg';
 if(aiCfg.profile&&aiCfg.profile.trim())userObj.profile=aiCfg.profile.trim();
 const prompt='次の種目のJSON {"w":"...","k":"..."} を作成してください。\n'+JSON.stringify(userObj);
 const txt=await aiGenerate({
  system:TIP_SYS,
  contents:[{role:'user',parts:[{text:prompt}]}],
  gen:{responseMimeType:'application/json',temperature:0.4,maxOutputTokens:1024},
  onStatus:onStatus
 });
 return parseTipJson(txt);
}
function applyTipObj(nm,obj,overwrite){
 const curW=String(cue(nm)||'').trim();
 const curK=String(tipOf(nm).k||'').trim();
 const patch={};
 if(obj.w&&(overwrite||!curW))patch.w=obj.w;
 if(obj.k&&(overwrite||!curK))patch.k=obj.k;
 if(!Object.keys(patch).length)return false;
 S.tips=S.tips||{};
 S.tips[nm]=Object.assign({},S.tips[nm]||{},patch);
 if(patch.w&&S.cues&&S.cues[nm]!==undefined)delete S.cues[nm];
 save();
 return true;
}
async function genTipFor(mi,ei,btn){
 if(aiBusy)return;
 if(!aiReady()){toast('先に「履歴・保存」でGemini APIキーとモデルを設定してください',3200);return}
 const m=S.menus[mi];if(!m||!m.exercises[ei])return;
 const ex=m.exercises[ei],nm=(ex.name||'').trim();
 if(!nm){toast('先に種目名を入力してください');return}
 const already=hasFullTip(nm);
 if(already&&!confirm('「'+nm+'」はすでにガイド・コツが登録済みです。APIを呼んで作り直しますか？'))return;
 aiBusy=true;
 if(btn){btn.disabled=true;btn.textContent='生成中…'}
 try{
  const obj=await requestTipObj(ex,msg=>{if(btn)btn.textContent=msg});
  applyTipObj(nm,obj,already);
  if(mi===draft.menuIdx)lastFromEdit=true;
  toast('「'+nm+'」のガイドとコツを'+(already?'作り直しました':'生成しました'));
 }catch(e){
  toast(e.message||'生成に失敗しました',3200);
 }finally{
  aiBusy=false;
  if(btn)btn.disabled=false;
  updEditTipUI(mi,ei);
  m.exercises.forEach((x,i)=>{if(i!==ei&&(x.name||'').trim()===nm)updEditTipUI(mi,i)});
 }
}
async function genTipsBatch(mi,btn){
 if(aiBusy)return;
 if(!aiReady()){toast('先に「履歴・保存」でGemini APIキーとモデルを設定してください',3200);return}
 const m=S.menus[mi];if(!m)return;
 const targets=missingTipIndices(mi);
 if(!targets.length){toast('空の種目はありません（作り直す場合は各行の「AIで作り直す」を押してください）',3000);return}
 if(!confirm('未入力の '+targets.length+' 種目のガイド・コツをAIで一括生成しますか？\n（登録済みの種目はスキップします）'))return;
 aiBusy=true;
 if(btn)btn.disabled=true;
 let ok=0,ng=0,aborted='';
 try{
  for(let i=0;i<targets.length;i++){
   const ei=targets[i],ex=m.exercises[ei],nm=(ex.name||'').trim();
   if(!nm||hasFullTip(nm))continue;
   if(btn)btn.textContent=`生成中 ${i+1}/${targets.length}：${nm.slice(0,10)}`;
   try{
    const obj=await requestTipObj(ex,msg=>{if(btn)btn.textContent=`${i+1}/${targets.length} ${msg}`});
    if(applyTipObj(nm,obj,false)){
     ok++;
     if(mi===draft.menuIdx)lastFromEdit=true;
    }
    updEditTipUI(mi,ei);
    m.exercises.forEach((x,j)=>{if(j!==ei&&(x.name||'').trim()===nm)updEditTipUI(mi,j)});
   }catch(e){
    ng++;
    if(e.status===400||e.status===401||e.status===403){aborted=e.message||'API設定を確認してください';break}
    if(e.status===404){aborted=e.message||'モデルが見つかりません';break}
   }
   if(i<targets.length-1)await aiSleep(450);
  }
 }finally{
  aiBusy=false;
  if(btn)btn.disabled=false;
  updEditTipButtons(mi);
 }
 if(aborted)toast(`中断（完了${ok}件）：${aborted}`,3600);
 else toast(`一括生成完了：${ok}件生成`+(ng?` / ${ng}件失敗`:''),3200);
}
async function aiFetchModels(){
 const k=(aiCfg.key||'').trim();
 if(!k){toast('先にAPIキーを入力してください');return}
 aiStatusMsg='モデル一覧を取得中...';
 const st=$('#aiStatus');if(st)st.textContent=aiStatusMsg;
 try{
  const res=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',{headers:{'x-goog-api-key':k}});
  const raw=await res.text();
  if(!res.ok)throw new Error(aiErrText(res.status,raw));
  const data=JSON.parse(raw);
  const list=(data.models||[])
   .filter(m=>Array.isArray(m.supportedGenerationMethods)&&m.supportedGenerationMethods.includes('generateContent')&&/gemini/i.test(m.name||''))
   .map(m=>({id:String(m.name).replace(/^models\//,''),label:m.displayName||String(m.name).replace(/^models\//,'')}))
   .filter(m=>!/embedding|imagen|veo|tts|audio|live|aqa/i.test(m.id));
  list.sort((a,b)=>{
   const rank=id=>/flash[-_]?lite/i.test(id)?1:(/flash/i.test(id)?0:2);
   return (rank(a.id)-rank(b.id))||b.id.localeCompare(a.id);
  });
  aiModels=list;
  if(!aiModels.length)throw new Error('利用できるGeminiモデルが見つかりませんでした');
  aiCfg.models=aiModels.slice(0,30);
  if(!aiCfg.model||!aiModels.some(m=>m.id===aiCfg.model))aiCfg.model=aiModels[0].id;
  saveAiCfg();
  aiStatusMsg='取得完了：'+aiModels.length+'件（現在：'+aiCfg.model+'）';
  if(tab==='hist')renderHist();
  toast('モデルを'+aiModels.length+'件取得しました');
 }catch(e){
  aiStatusMsg=e.message||'取得に失敗しました';
  const s2=$('#aiStatus');if(s2)s2.textContent=aiStatusMsg;
  toast(aiStatusMsg,3200);
 }
}
async function aiTest(){
 aiStatusMsg='接続テスト中...';
 const st=$('#aiStatus');if(st)st.textContent=aiStatusMsg;
 try{
  const r=await aiGenerate({contents:[{role:'user',parts:[{text:'「接続OK」とだけ短く返してください。'}]}],gen:{maxOutputTokens:128,temperature:0},onStatus:msg=>{if(st)st.textContent=msg}});
  const used=aiLastUsedModel||aiCfg.model;
  aiStatusMsg='成功：'+r.slice(0,40)+'（使用：'+used+(used!==aiCfg.model?' ← 混雑のため自動切替':'')+'）';
  if(st)st.textContent=aiStatusMsg;
  toast('接続成功しました');
 }catch(e){
  aiStatusMsg='失敗：'+(e.message||'');
  if(st)st.textContent=aiStatusMsg;
  toast(e.message||'接続に失敗しました',3200);
 }
}
function aiCardHTML(){
 const opts=aiModels.length?`<select id="aiModelSel" style="margin-top:4px">${aiModels.map(m=>`<option value="${esc(m.id)}"${m.id===aiCfg.model?' selected':''}>${esc(m.id)}（${esc(m.label)}）</option>`).join('')}</select>`:'';
 return `<div class="card" id="aiCard">
  <h3>Gemini AI設定</h3>
  <p class="sub">Google AI Studioで発行したAPIキーを入力します。キーはこの端末の別領域（<code>localStorage</code>）だけに保存され、JSONバックアップやGitHubには含まれません。</p>
  <label style="margin-top:8px">APIキー<div class="ai-krow"><input type="${aiKeyShow?'text':'password'}" id="aiKey" value="${esc(aiCfg.key)}" placeholder="AIza... を貼り付け" autocomplete="off" spellcheck="false"><button type="button" class="mini ghost" data-a="aikeytog">${aiKeyShow?'隠す':'表示'}</button></div></label>
  <div class="tb2"><button type="button" class="mini" data-a="aimodels">モデル一覧を取得</button><button type="button" class="mini" data-a="aitest">接続テスト</button><button type="button" class="mini ghost" data-a="aikeydel">キー削除</button></div>
  <label style="margin-top:8px">使用モデルID${opts}<input type="text" id="aiModel" value="${esc(aiCfg.model)}" placeholder="「モデル一覧を取得」を押すと選べます" autocomplete="off"></label>
  <label style="margin-top:8px">混雑時の予備モデルID（任意・空欄で軽量モデルに自動切替）<input type="text" id="aiFallback" value="${esc(aiCfg.fallback||'')}" placeholder="例：gemini-3.5-flash-lite（空欄なら自動選択）" autocomplete="off"></label>
  <label style="margin-top:8px">自分の前提情報（任意・AIへの補足）<textarea id="aiProfile" rows="2" placeholder="例：週3回、ダンベルとマシンのみ、筋肥大と引き締め目的">${esc(aiCfg.profile||'')}</textarea></label>
  <p class="sub" id="aiStatus">${esc(aiStatusMsg||(aiReady()?'設定済み（現在：'+aiCfg.model+'）':'未設定（キー入力 → モデル一覧を取得 → 接続テスト）'))}</p>
 </div>`;
}

/* ---------- UI blocks ---------- */
function glance(n){
 const q=cue(n),ps=PH[n]||[];
 return (q?`<p class="cue">${esc(q)}</p>`:'')+`<div class="thumbs">${ps.map(p=>`<div class="ti"><img class="th" src="${p.data}" alt="" data-a="zoom" data-n="${esc(n)}" data-id="${p.id}"><span>${esc(p.cap||'')}</span></div>`).join('')}<button class="th add" data-a="addph" data-n="${esc(n)}" aria-label="写真を追加">＋</button></div>`;
}
function showZoom(n,id){zp=(PH[n]||[]).find(p=>p.id===id);if(!zp)return;const z=$('#zoom');z.innerHTML=`<img src="${zp.data}" alt=""><p>${esc(zp.cap||'')}</p><div class="tb"><button data-a="zcap">説明を編集</button><button data-a="zdel">削除</button><button data-a="zclose">閉じる</button></div>`;z.hidden=false}
function stretchHTML(i,k){
 const list=strLines(i,k);if(!list.length)return '';
 return `<details class="card"><summary>${k==='wu'?'ウォームアップ（約8〜10分・有酸素＋動的ストレッチ）':'クールダウン（約5分・息を止めず伸ばす）'}</summary><ul class="st">${list.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><p class="sub">痛みのない範囲で行いましょう。</p></details>`;
}
function prevAll(n){return sorted().map(l=>{const e=l.exercises.find(x=>x.name===n&&x.sets.length);return e?{date:l.date,sets:e.sets}:null}).filter(Boolean)}
function suggest(n,t){const p=prevOf(n),top=topReps(t);if(!p||!top||p.sets.length<nsets(t))return null;const mw=Math.max(...p.sets.map(s=>s.w));if(mw<=0)return null;
 if(p.sets.some(s=>s.q===3)||!p.sets.every(s=>s.r>=top&&s.w>=mw))return null;return{w:r1(mw+(n.indexOf('ダンベル')>=0?2:2.5))}}
function totals(){let v=0,n=0;draft.exercises.forEach(e=>e.sets.forEach(s=>{if(s.r!==''){n++;v+=(+s.w||0)*(+s.r||0)}}));return{v:r1(v),n}}
function liveHTML(){const t=totals();return `今日の合計 <b>${t.n}</b>セット／総負荷量 <b>${t.v}</b>kg<small>セット番号をタップ → きつさ記録（緑=余裕／黄=ふつう／赤=限界）</small><label class="sw" style="margin-top:6px"><input type="checkbox" id="tar"${S.settings.autoRest!==false?' checked':''}>休憩時間を種目ごとに自動で切り替える</label>`}
function updLive(){const el=$('#live');if(el)el.innerHTML=liveHTML()}
function bwAt(d){const b=S.bw||[];let r=null;b.forEach(x=>{if(x.d<=d)r=x});return r?r.w:(b.length?b[b.length-1].w:null)}
function bannerHTML(){
 if(Date.now()<(S.snooze||0))return '';
 if(!S.logs.length&&!S.lastBackup)return '';
 const d=S.lastBackup?Math.floor((Date.now()-S.lastBackup)/864e5):null;
 if(d!==null&&d<14)return '';
 const msg=d===null?'まだバックアップがありません':'前回のバックアップから'+d+'日経過しています';
 return `<div class="card warn bkb"><span>${msg}</span><div class="tb2"><button class="mini" data-a="bknow">保存する</button><button class="mini ghost" data-a="bksnooze">あとで</button></div></div>`;
}
const bkStatus=()=>S.lastBackup?'最終バックアップ：'+new Date(S.lastBackup).toLocaleDateString('ja-JP'):'まだバックアップしていません';

/* ---------- exercise picker (swap / menu add / menu replace) ---------- */
let pk={mode:'swap',ei:0,mi:0,cat:'すべて',q:'',sort:'bp',addOpen:false,newCat:'マシン'};
let cal={y:new Date().getFullYear(),m:new Date().getMonth(),sel:''};
function allExList(){
 const m=new Map();
 S.menus.forEach(x=>x.exercises.forEach(e=>{if(!m.has(e.name))m.set(e.name,e.target)}));
 S.logs.forEach(l=>l.exercises.forEach(e=>{if(!m.has(e.name))m.set(e.name,'')}));
 if(typeof TIPS!=='undefined')Object.keys(TIPS).forEach(n=>{if(!m.has(n))m.set(n,'10回×3')});
 Object.keys(S.tips||{}).forEach(n=>{if(!m.has(n))m.set(n,'10回×3')});
 return [...m].map(([name,target])=>({name,target:target||'10回×3',cat:catOf(name),cnt:exCount(name),bp:bpIndex(name)}));
}
function filteredPickerList(){
 let exclList=[];
 if(pk.mode==='swap')exclList=draft.exercises.map(e=>e.name);
 else if(pk.mode==='addex'&&S.menus[pk.mi])exclList=S.menus[pk.mi].exercises.map(e=>e.name);
 else if(pk.mode==='editex'&&S.menus[pk.mi])exclList=S.menus[pk.mi].exercises.filter((_,i)=>i!==pk.ei).map(e=>e.name);
 const excl=new Set(exclList);
 const q=pk.q.trim().toLowerCase();
 let list=allExList().filter(x=>!excl.has(x.name));
 if(pk.cat!=='すべて')list=list.filter(x=>x.cat===pk.cat);
 if(q)list=list.filter(x=>x.name.toLowerCase().includes(q));
 if(pk.sort==='name')list.sort((a,b)=>a.name.localeCompare(b.name,'ja'));
 else if(pk.sort==='cnt')list.sort((a,b)=>(b.cnt-a.cnt)||a.name.localeCompare(b.name,'ja'));
 else list.sort((a,b)=>(a.bp-b.bp)||a.name.localeCompare(b.name,'ja'));
 return list;
}
function updPickerList(){
 const el=$('#pkList');if(!el)return;
 const list=filteredPickerList();
 document.querySelectorAll('#pkCats button').forEach(b=>b.classList.toggle('on',b.dataset.c===pk.cat));
 document.querySelectorAll('#pkSort button').forEach(b=>b.classList.toggle('on',b.dataset.s===pk.sort));
 el.innerHTML=list.length?list.map(c=>`<button type="button" data-a="pkpick" data-n="${esc(c.name)}" data-t="${esc(c.target)}"><b>${esc(c.name)}</b><small>${esc(c.cat)} ・ ${esc(c.target)}${c.cnt?' ・ 実施'+c.cnt+'回':''}</small></button>`).join(''):'<p class="pk-empty">該当する種目がありません</p>';
}
function showPicker(mode,idx,editEi){
 pk={mode,ei:mode==='swap'?idx:(mode==='editex'?editEi:0),mi:(mode==='addex'||mode==='editex')?idx:0,cat:'すべて',q:'',sort:'bp',addOpen:false,newCat:'マシン'};
 zp=null;
 const z=$('#zoom');
 const curEditName=(mode==='editex'&&S.menus[idx]&&S.menus[idx].exercises[editEi])?S.menus[idx].exercises[editEi].name:'';
 const title=mode==='swap'?`「${esc(draft.exercises[idx].name)}」を入れ替え`:(mode==='editex'?`「${esc(curEditName)}」を変更`:`パターン${idx+1}に種目を追加`);
 const note=mode==='swap'?'今日の記録だけ変わります（次回は元のメニューに戻ります）':(mode==='editex'?'このパターンの種目を差し替えます':'選ぶとメニューに追加されます');
 const actWord=mode==='swap'?'入れ替え':(mode==='editex'?'変更':'追加');
 const cats=['すべて'].concat(_CATL);
 z.innerHTML=`<div class="modal">
  <h2>${title}</h2><p class="msub">${note}</p>
  <div class="pk-cats" id="pkCats">${cats.map(c=>`<button type="button" data-a="pkcat" data-c="${esc(c)}" class="${c===pk.cat?'on':''}">${esc(c)}</button>`).join('')}</div>
  <div class="pk-row">
   <input type="search" id="pkQ" placeholder="種目名で検索..." autocomplete="off">
   <div class="pk-sort" id="pkSort">
    <button type="button" data-a="pksort" data-s="bp" class="on">部位</button>
    <button type="button" data-a="pksort" data-s="name">名前</button>
    <button type="button" data-a="pksort" data-s="cnt">回数</button>
   </div>
  </div>
  <div class="pick" id="pkList"></div>
  <div class="pk-new">
   <button type="button" class="add" data-a="pktognew">＋ 新しい種目を作成して${actWord}</button>
   <div id="pkNewForm" hidden>
    <label>種目名<input type="text" id="pkNewName" placeholder="例：ケーブルフライ"></label>
    <div class="pk-new2">
     <label>目安回数<input type="text" id="pkNewTarget" value="10回×3" placeholder="10回×3"></label>
     <label>カテゴリ<select id="pkNewCat">${_CATL.map(c=>`<option value="${esc(c)}"${c===pk.newCat?' selected':''}>${esc(c)}</option>`).join('')}</select></label>
    </div>
    <button type="button" class="btn" data-a="pkcreate">作成して${actWord}</button>
   </div>
  </div>
  <div class="tb" style="justify-content:flex-end;margin-top:4px"><button type="button" data-a="zclose">キャンセル</button></div>
 </div>`;
 z.hidden=false;
 updPickerList();
}
function applyPick(n,t,cat){
 if(cat){S.cats=S.cats||{};S.cats[n]=cat;save()}
 if(pk.mode==='swap'){
  const cur=draft.exercises[pk.ei];
  if((cur.sets.some(x=>x.w!==''||x.r!==''||x.done)||(cur.note&&cur.note.trim()))&&!confirm('入力済みの内容は破棄されます。入れ替えますか？'))return;
  const tg=t||'10回×3';
  draft.exercises[pk.ei]={name:n,target:tg,swapped:true,note:'',qtags:Object.assign({},lastQtags(n)),sets:Array.from({length:nsets(tg)},blank)};
  saveDraft();$('#zoom').hidden=true;renderRec();toast('「'+n+'」に入れ替えました');
 }else if(pk.mode==='editex'){
  const m=S.menus[pk.mi];if(!m||!m.exercises[pk.ei])return;
  const cur=m.exercises[pk.ei];
  m.exercises[pk.ei]=X(n,t||cur.target||'10回×3');
  save();
  if(pk.mi===draft.menuIdx){syncDraftMenu(pk.mi);lastFromEdit=true}
  $('#zoom').hidden=true;renderEdit();toast('「'+n+'」に変更しました');
 }else{
  const m=S.menus[pk.mi];if(!m)return;
  m.exercises.push(X(n,t||'10回×3'));
  save();
  if(pk.mi===draft.menuIdx){syncDraftMenu(pk.mi);lastFromEdit=true}
  $('#zoom').hidden=true;renderEdit();toast('「'+n+'」を追加しました');
 }
}

function qtagsHTML(e,ei){
 const cat=catOf(e.name),fields=_QT_DEF[cat];
 if(!fields||!fields.length)return '';
 const cur=e.qtags||{};
 return `<div class="qtags"><div class="qtag-hd">${esc(cat)}設定</div><div class="qtag-grid">${fields.map(k=>`<label><span>${esc(k)}</span><input type="text" data-f="qt" data-e="${ei}" data-k="${esc(k)}" value="${esc(cur[k]!=null?cur[k]:'')}" placeholder="-"></label>`).join('')}</div></div>`;
}
function memosHTML(e,ei){
 const hist=memoHist(e.name),fixed=((S.notes||{})[e.name]||'').trim(),isOpen=openMemo.has(e.name);
 let top='';
 if(hist.length){
  const lat=hist[0],cnt=hist.length;
  top=`<div class="mhist"><button type="button" class="mhist-bar" data-a="mhist" data-e="${ei}"><span class="mhist-txt"><b>前回(${md(lat.date)})</b> ${esc(lat.note.replace(/\n/g,' '))}</span><span class="mhist-btn">過去履歴${cnt>1?'('+cnt+')':''} ${isOpen?'▴':'▾'}</span></button><div class="mhist-list" id="mh${ei}"${isOpen?'':' hidden'}>${hist.map(m=>`<div class="mh-item"><div class="mh-meta"><b>${esc(m.date)}</b><span>${esc(m.stat)}</span></div><div class="mh-note">${esc(m.note).replace(/\n/g,'<br>')}</div></div>`).join('')}${fixed?`<div class="mh-item"><div class="mh-meta"><b>固定メモ</b></div><div class="mh-note">${esc(fixed).replace(/\n/g,'<br>')}</div></div>`:''}</div></div>`;
 }else if(fixed){
  top=`<div class="mhist"><div class="mhist-bar static"><span class="mhist-txt"><b>固定メモ</b> ${esc(fixed.replace(/\n/g,' '))}</span></div></div>`;
 }
 return top+`<label class="exm-lbl">次回向けメモ<textarea class="exmemo" data-f="enote" data-e="${ei}" rows="2" placeholder="今回の気づき・次回意識することなど">${esc(e.note||'')}</textarea></label>`;
}

function bwForm(){return `<div class="mr2"><input type="date" id="bwd" value="${today()}"><input type="number" id="bwv" inputmode="decimal" step="0.1" placeholder="体重 kg"><button type="button" class="mini" data-a="bwadd">記録</button></div>`}
function bwSettingsHTML(){
 const mode=S.settings.bwMode||'gym';
 const modes=[['gym','ジム日と同じ'],['daily','毎日'],['custom','曜日指定'],['off','オフ']];
 let desc='';
 if(mode==='gym')desc=`現在：${daysText(S.settings.gymDays||[1,3,5])}（ジム基本曜日と連動）`;
 else if(mode==='daily')desc='現在：毎日リマインドカードを表示';
 else if(mode==='custom')desc=`現在：${daysText(S.settings.bwDays||[])}`;
 else desc='自動入力カードを表示しません（URL連携は有効）';
 const customRow=mode==='custom'?`<div class="dow-row">${DOW_L.map((l,i)=>`<button type="button" class="dow${(S.settings.bwDays||[]).includes(i)?' on':''}" data-a="bwdow" data-dow="${i}">${l}</button>`).join('')}</div>`:'';
 return `<div class="bw-set">
  <div class="sch-hd">体重測定の自動入力日</div>
  <div class="seg v4">${modes.map(([k,lab])=>`<button type="button" data-a="bwmode" data-mode="${k}" class="${mode===k?'on':''}">${lab}</button>`).join('')}</div>
  ${customRow}
  <p class="sub" style="margin-top:4px">${desc}</p>
 </div>`;
}

function calHTML(){
 const t=today(),first=new Date(cal.y,cal.m,1),days=new Date(cal.y,cal.m+1,0).getDate(),ym=cal.y+'-'+String(cal.m+1).padStart(2,'0');
 const by={},bwBy={},dd=doneDatesSet();
 S.logs.forEach(l=>{if(String(l.date).slice(0,7)===ym)(by[l.date]=by[l.date]||[]).push(l)});
 (S.bw||[]).forEach(x=>{if(String(x.d).slice(0,7)===ym)bwBy[x.d]=x.w});
 let monthDone=0;
 for(let d=1;d<=days;d++){if(dd.has(ym+'-'+String(d).padStart(2,'0')))monthDone++}
 const wk0=new Date();wk0.setDate(wk0.getDate()-6);const wkFrom=fd(wk0);
 let wk=0;dd.forEach(x=>{if(x>=wkFrom&&x<=t)wk++});
 let g=DOW_L.map(x=>`<b>${x}</b>`).join('');
 for(let i=0;i<first.getDay();i++)g+='<i></i>';
 for(let d=1;d<=days;d++){
  const k=ym+'-'+String(d).padStart(2,'0'),ls=by[k],ov=(S.calOv||{})[k];
  const hasLog=!!(ls&&ls.length),isDone=hasLog||ov==='done',isSkip=!hasLog&&ov==='skip';
  const isPlan=!isDone&&!isSkip&&k>=t&&isGymDow(new Date(cal.y,cal.m,d).getDay());
  const cls=['cd',isDone?'done':'',isPlan?'plan':'',isSkip?'skip':'',k===t?'td':'',k===cal.sel?'sel':''].filter(Boolean).join(' ');
  const mark=isDone?`<s>${hasLog?((ls[0].menuIdx+1)||'●'):'✓'}</s>`:(isPlan?'<s>予</s>':(isSkip?'<s>休</s>':'<s>&nbsp;</s>'));
  const bwDot=bwBy[k]!=null?'<i class="bwd"></i>':'';
  g+=`<button type="button" class="${cls}" data-a="calday" data-d="${k}">${d}${mark}${bwDot}</button>`;
 }
 let det='';
 if(cal.sel){
  const ls=S.logs.filter(l=>l.date===cal.sel),ov=(S.calOv||{})[cal.sel],hasLog=ls.length>0;
  const bwRec=(S.bw||[]).find(x=>x.d===cal.sel);
  const dow=DOW_L[dowOf(cal.sel)];
  const isPlan=!hasLog&&ov!=='done'&&ov!=='skip'&&cal.sel>=t&&isGymDow(dowOf(cal.sel));
  const stLabel=hasLog?'実績（記録あり）':(ov==='done'?'実績（手動）':(ov==='skip'?'お休み':(isPlan?'ジム予定':'予定なし')));
  let acts='';
  if(!hasLog){
   if(ov!=='done')acts+=`<button type="button" class="mini" data-a="calset" data-d="${cal.sel}" data-v="done">実績にする（予定外に行った）</button>`;
   if(ov!=='skip')acts+=`<button type="button" class="mini ghost" data-a="calset" data-d="${cal.sel}" data-v="skip">お休み（スキップ）にする</button>`;
   if(ov)acts+=`<button type="button" class="mini ghost" data-a="calset" data-d="${cal.sel}" data-v="">自動に戻す</button>`;
  }
  det=`<div class="cal-det">
   <div class="eh"><b>${esc(cal.sel)}（${dow}）</b><span class="tg">${stLabel}</span></div>
   ${ls.map(l=>`<div class="lg"><b>${esc(l.menu)}</b><small>${l.exercises.map(e=>esc(e.name)).join('、')}</small></div>`).join('')}
   ${bwRec?`<p class="sub" style="margin-top:4px">体重記録：<b>${bwRec.w}kg</b></p>`:''}
   ${hasLog?'<p class="sub" style="margin-top:4px">完了記録があるため自動で実績表示されています。</p>':`<div class="cal-acts">${acts}</div>`}
  </div>`;
 }
 return `<div class="card">
  <div class="eh"><button type="button" class="mini" data-a="calprev">◀</button><h3>${cal.y}年${cal.m+1}月</h3><button type="button" class="mini" data-a="calnext">▶</button></div>
  <p class="sub">今月 ${monthDone}日／直近7日 ${wk}日トレーニング（日付タップで調整）</p>
  <div class="cal">${g}</div>
  <div class="cal-leg"><span><i class="lgd done"></i>実績</span><span><i class="lgd plan"></i>予定</span><span><i class="lgd skip"></i>お休み</span><span><i class="lgd dot"></i>体重記録</span></div>
  ${det}
  <div class="sch-set">
   <div class="sch-hd">基本のジム曜日（過去の実績は維持し、今日以降の予定に反映）</div>
   <div class="dow-row">${DOW_L.map((l,i)=>`<button type="button" class="dow${isGymDow(i)?' on':''}" data-a="gymdow" data-dow="${i}">${l}</button>`).join('')}</div>
  </div>
 </div>`;
}

function showSummary(l,prs,assumed,cmp){const z=$('#zoom');zp=null;
 z.innerHTML=`<div class="modal dark"><h2>お疲れさまでした！</h2><div class="sum" style="width:100%;grid-template-columns:1fr 1fr;margin:0"><div><b>${l.vol}</b><span>総負荷量 kg</span></div><div><b>${l.exercises.reduce((a,e)=>a+e.sets.length,0)}</b><span>セット数</span></div><div><b>${l.dur?l.dur+'分':'—'}</b><span>所要時間</span></div><div><b>約${l.kcal}</b><span>消費 kcal（目安）</span></div></div>`+(cmp?`<p>前回（同じメニュー）比 <b>${cmp.pct>0?'+':''}${cmp.pct}%</b>（${cmp.prev}→${l.vol} kg）</p>`:'')+(prs.length?`<p>🏆 自己ベスト更新：${prs.map(esc).join('、')}</p>`:'')+`<p style="font-size:12px;opacity:.8">${assumed?'体重が未登録のため60kgで計算しています。':''}消費カロリーは体重と時間からの概算です。</p><p>次回予定：${esc(S.menus[S.next].name)}</p><button type="button" class="ai-btn dark" data-a="aievl" data-id="${l.id}" data-sum="1">AIで今回のトレを評価</button><div id="aievSum" class="ai-box-wrap" hidden></div><div class="tb" style="justify-content:center"><button type="button" data-a="zclose">閉じる</button></div></div>`;z.hidden=false}
const restFor=n=>((S.rest||{})[n])||(typeof REST_DEF!=='undefined'&&REST_DEF[n])||S.settings.rest;
const logVol=l=>l.vol!=null?l.vol:r1(l.exercises.reduce((a,e)=>a+e.sets.reduce((b,s)=>b+s.w*s.r,0),0));
function weekDates(){const n=new Date(),k=(n.getDay()+6)%7;return[fd(new Date(n.getFullYear(),n.getMonth(),n.getDate()-k)),fd(new Date(n.getFullYear(),n.getMonth(),n.getDate()-k+6))]}
function weekHTML(){
 const[a,b]=weekDates(),dd=doneDatesSet();let days=0;dd.forEach(x=>{if(x>=a&&x<=b)days++});
 const g=S.settings.goal||((S.settings.gymDays||[1,3,5]).length||3),pc=Math.min(100,Math.round(100*days/g));
 return `<div class="card"><div class="eh"><b>今週の目標</b><span class="tg"><button type="button" class="mini" data-a="goal" data-k="-1">−</button> 週${g}回 <button type="button" class="mini" data-a="goal" data-k="1">＋</button></span></div><div class="bar"><i style="width:${pc}%"></i></div><p class="sub" style="margin-top:6px">${days}/${g}回${days>=g?' 達成！🎉':' あと'+(g-days)+'回'}</p></div>`;
}
function memoPrevHTML(){const l=sorted().reverse().find(x=>x.menuIdx===draft.menuIdx&&x.memo);return l?`<div class="card"><b>前回のメモ</b><span class="tg"> ${md(l.date)} ${esc(l.menu)}</span><p class="sub" style="color:var(--ink)">${esc(l.memo).replace(/\n/g,'<br>')}</p></div>`:''}
function stepVal(ei,si,f,k){const e=draft.exercises[ei],s=e.sets[si];let base;
 if(s[f]!==''&&!isNaN(+s[f]))base=+s[f];else{const p=prevOf(e.name),ps=p&&(p.sets[si]||p.sets[p.sets.length-1]),pr=si>0&&e.sets[si-1][f]!==''?+e.sets[si-1][f]:null;base=pr!==null?pr:(ps?ps[f]:0)}
 const st=f==='w'?(e.name.indexOf('ダンベル')>=0?2:2.5):(/秒/.test(e.target||'')?5:1);
 s[f]=String(Math.max(0,Math.round((base+k*st)*10)/10));if(!draft.t0)draft.t0=Date.now();saveDraft();updRow(ei,si)}
function askNotif(){try{if('Notification' in window&&Notification.permission==='default'&&!S.settings.nAsked){S.settings.nAsked=1;save();Notification.requestPermission()}}catch(e){}}
let WL=null;
async function getWL(){try{if(navigator.wakeLock&&!WL){WL=await navigator.wakeLock.request('screen');WL.addEventListener('release',()=>{WL=null})}}catch(e){}}
function relWL(){try{if(WL)WL.release()}catch(e){}WL=null}
function alertEnd(over){if(navigator.vibrate)navigator.vibrate([300,100,300]);
 const a=$('#talert');a.textContent='休憩終了'+(over>3?'（'+over+'秒前）':'')+' 次のセットへ';a.hidden=false;
 notifyEnd();}
function tipHTML(n){
 const t=tipOf(n),cat=catOf(n);
 let h=`<dt>器具カテゴリ</dt><dd><select data-cat="${esc(n)}">${_CATL.map(c=>`<option value="${esc(c)}"${c===cat?' selected':''}>${esc(c)}</option>`).join('')}</select></dd>`;
 if(t&&(t.g||t.h||t.w||t.k)){
  h+=[['器具・マシン',t.g],['やり方',t.h],['重量ガイド（選び方・上げ方）',t.w],['コツ・注意',t.k]].filter(r=>r[1]).map(r=>`<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('');
 }else{
  h+='<dd>この種目の解説はまだありません。下のメモやメニュー編集で書けます。</dd>';
 }
 return `<dl>${h}</dl><small>痛みを感じたらすぐ中止。マシンの調整が不安なときはジムのスタッフに聞くと確実です。</small><label>種目名の下に表示（重量ガイド）<input type="text" data-q="${esc(n)}" value="${esc(cue(n))}" placeholder="例：10回×3セット完遂で次回+2.5kg"></label><label style="margin-top:8px">休憩時間（この種目）<select data-r="${esc(n)}"><option value="">既定（${(typeof REST_DEF!=='undefined'&&REST_DEF[n])||S.settings.rest}秒）</option>${[60,90,120,180].map(v=>`<option value="${v}"${(S.rest||{})[n]==v?' selected':''}>${v}秒</option>`).join('')}</select></label><label style="margin-top:8px">固定メモ（毎回共通で見たいこと）<textarea rows="2" data-n="${esc(n)}" placeholder="フォームの基本など">${esc((S.notes||{})[n]||'')}</textarea></label>`;
}
let ka;
function kaStart(){if(S.settings.keepAlive===false)return;try{if(navigator.audioSession)navigator.audioSession.type='ambient';if(!ka){const n=8000,b=new ArrayBuffer(44+n),v=new DataView(b),w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i))};w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,8000,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);for(let i=0;i<n;i++)v.setUint8(44+i,128);ka=new Audio(URL.createObjectURL(new Blob([b],{type:'audio/wav'})));ka.loop=true}ka.play().catch(()=>{})}catch(e){}}
function kaStop(){try{if(ka)ka.pause()}catch(e){}}
async function notifyEnd(){try{if(!('Notification' in window)||Notification.permission!=='granted'||!document.hidden)return;const o={body:'次のセットを始めましょう',tag:'rest',renotify:true,silent:true},r=navigator.serviceWorker&&await navigator.serviceWorker.getRegistration();if(r)await r.showNotification('休憩終了',o);else new Notification('休憩終了',o)}catch(e){}}
const permText=()=>'Notification' in window?({granted:'許可済み',denied:'拒否されています（iPhoneの設定→通知で変更）',default:'未設定'})[Notification.permission]:'この画面では使えません（ホーム画面に追加したアプリで確認してください）';
function timerCardHTML(){return `<div class="card"><h3>タイマーの通知</h3><label class="sw" style="margin-top:6px"><input type="checkbox" id="kal"${S.settings.keepAlive!==false?' checked':''}>バックグラウンドでも動かす（無音再生・試験的）</label><p class="sub">通知の許可：${permText()}</p><button type="button" class="btn" data-a="notireq">通知を許可する</button><p class="sub">アプリ側では音を鳴らしません。通知の音は、iPhoneのサイレントスイッチや集中モードの設定に従います。</p></div>`}

/* ---------- timer ---------- */
let ac;
function unlock(){try{ac=ac||new(window.AudioContext||window.webkitAudioContext)();if(ac.state==='suspended')ac.resume()}catch(e){}}
const T={dur:S.settings.rest,left:S.settings.rest,end:0,run:false};let ti;
function tShow(){const l=Math.max(0,Math.ceil(T.left));$('#tm').textContent=String(Math.floor(l/60)).padStart(2,'0')+':'+String(l%60).padStart(2,'0');$('#tbar i').style.width=(100*(1-T.left/T.dur))+'%';$('#tgo').textContent=T.run?'停止':'開始';document.querySelectorAll('.pre button').forEach(b=>b.classList.toggle('on',+b.dataset.s===T.dur));$('#tauto').checked=S.settings.auto}
function tick(){if(!T.run)return;const rem=(T.end-Date.now())/1000;T.left=rem;if(rem<=0){const over=Math.round(-rem);T.left=0;T.run=false;clearInterval(ti);relWL();kaStop();alertEnd(over);const t=$('#timer');t.classList.remove('end');void t.offsetWidth;t.classList.add('end')}tShow()}
function tStart(full){unlock();$('#talert').hidden=true;askNotif();getWL();kaStart();if(full||T.left<=0)T.left=T.dur;T.end=Date.now()+T.left*1000;T.run=true;clearInterval(ti);ti=setInterval(tick,250);tShow()}
function tStop(){relWL();kaStop();T.left=Math.max(0,(T.end-Date.now())/1000);T.run=false;clearInterval(ti);tShow()}
function tReset(){relWL();kaStop();$('#talert').hidden=true;T.run=false;clearInterval(ti);T.left=T.dur;tShow()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){tick();if(T.run)getWL()}});
document.addEventListener('pointerdown',unlock,{once:true});

/* ---------- record ---------- */
function renderRec(){
 const d=draft;
 let h=bwBannerHTML()+bannerHTML()+weekHTML()+'<div class="chips">'+S.menus.map((m,i)=>`<button type="button" class="chip${i===d.menuIdx?' on':''}" data-a="menu" data-i="${i}"><span class="cn">${i+1}</span><span class="ct">${esc(m.name)}</span>${i===S.next?'<em>次回予定</em>':''}</button>`).join('')+'</div>';
 h+=`<div class="card"><label>トレーニング日<input type="date" id="date" value="${esc(d.date)}"></label><p class="sub">${esc((S.menus[d.menuIdx]||{}).sub||'')}</p></div>`;
 h+=`<div class="card live" id="live">${liveHTML()}</div>`+memoPrevHTML()+stretchHTML(d.menuIdx,'wu');
 d.exercises.forEach((e,ei)=>{
  const p=prevOf(e.name),cat=catOf(e.name);
  h+=`<section class="card"><div class="eh"><h3>${esc(e.name)}<span class="catb">${esc(cat)}</span>${e.swapped?'<span class="swb">入替中</span>':''}<button type="button" class="info" data-a="tip" data-e="${ei}">コツ</button><button type="button" class="info" data-a="swap" data-e="${ei}">入替</button></h3><span class="tg">${esc(e.target||'')}</span></div>${glance(e.name)}<div class="tip" id="tip${ei}"${openTip.has(e.name)?'':' hidden'}>${tipHTML(e.name)}</div>`;
  h+=p?`<div class="prev"><span>前回 ${md(p.date)} ${esc(fmtSets(p.sets))}</span><button type="button" class="mini" data-a="copy" data-e="${ei}">前回値入力</button></div>`:'<div class="prev none">前回の記録なし</div>';
  {const sg=suggest(e.name,e.target);if(sg)h+=`<div class="sug">↑ 前回は全セット目標達成！今回は ${sg.w}kg に挑戦してみよう（目安）</div>`}
  h+='<div class="set hd"><span></span><span>重量 kg</span><span></span><span>回数（秒）</span><span></span><span></span><span></span></div>';
  e.sets.forEach((s,si)=>{
   const ps=p&&(p.sets[si]||p.sets[p.sets.length-1]);
   h+=`<div class="set${s.done?' done':''}" id="r${ei}_${si}"><button type="button" class="sn q${s.q||0}" data-a="rpe" data-e="${ei}" data-s="${si}" aria-label="きつさ">${si+1}</button><input inputmode="decimal" data-f="w" data-e="${ei}" data-s="${si}" value="${esc(s.w)}" placeholder="${ps?ps.w:'kg'}"><div class="stk"><button type="button" data-a="st" data-e="${ei}" data-s="${si}" data-g="w" data-k="1" aria-label="重量を増やす">＋</button><button type="button" data-a="st" data-e="${ei}" data-s="${si}" data-g="w" data-k="-1" aria-label="重量を減らす">−</button></div><input inputmode="numeric" data-f="r" data-e="${ei}" data-s="${si}" value="${esc(s.r)}" placeholder="${ps?ps.r:'回'}"><div class="stk"><button type="button" data-a="st" data-e="${ei}" data-s="${si}" data-g="r" data-k="1" aria-label="回数を増やす">＋</button><button type="button" data-a="st" data-e="${ei}" data-s="${si}" data-g="r" data-k="-1" aria-label="回数を減らす">−</button></div><button type="button" class="ck" data-a="chk" data-e="${ei}" data-s="${si}" aria-label="セット完了">✓</button><button type="button" class="x" data-a="delset" data-e="${ei}" data-s="${si}" aria-label="セット削除">×</button></div>`});
  h+=`<button type="button" class="add" data-a="addset" data-e="${ei}">＋ セット追加</button>`;
  h+=qtagsHTML(e,ei)+memosHTML(e,ei)+`</section>`;
 });
 h+=stretchHTML(d.menuIdx,'cd');h+=`<div class="card"><label>今日の全体メモ<textarea id="memo" rows="2" placeholder="体調・気づきなど">${esc(d.memo)}</textarea></label></div><button type="button" class="big" data-a="finish">トレーニング完了</button>`;
 app.innerHTML=h;
}
function updRow(ei,si){const s=draft.exercises[ei].sets[si],row=$('#r'+ei+'_'+si);if(!row)return;row.classList.toggle('done',s.done);row.querySelector('[data-f=w]').value=s.w;row.querySelector('[data-f=r]').value=s.r;row.querySelector('.sn').className='sn q'+(s.q||0);updLive()}
function chk(ei,si){
 const e=draft.exercises[ei],s=e.sets[si];
 if(!s.done){
  const p=prevOf(e.name),ps=p&&(p.sets[si]||p.sets[p.sets.length-1]);
  if(s.w===''&&ps)s.w=String(ps.w);
  if(s.r===''&&ps)s.r=String(ps.r);
  if(s.r===''){toast('回数（秒）を入力してください');return}
  s.done=true;if(!draft.t0)draft.t0=Date.now();if(S.settings.auto){if(S.settings.autoRest!==false)T.dur=restFor(e.name);tStart(true)}
 }else s.done=false;
 saveDraft();updRow(ei,si)}
function copyPrev(ei){const e=draft.exercises[ei],p=prevOf(e.name);if(!p)return;p.sets.forEach((ps,i)=>{if(!e.sets[i])e.sets.push(blank());e.sets[i].w=String(ps.w);e.sets[i].r=String(ps.r)});saveDraft();renderRec();toast('前回値を入力しました')}
function finish(){
 const ex=draft.exercises.map(e=>{
  const sets=e.sets.filter(s=>s.r!=='').map(s=>{const o={w:Number(s.w)||0,r:Number(s.r)||0};if(s.q)o.q=s.q;return o});
  if(!sets.length)return null;
  const o={name:e.name,sets:sets};
  if(e.note&&e.note.trim())o.note=e.note.trim();
  const qt={};let hasQt=false;
  if(e.qtags&&typeof e.qtags==='object'){
   Object.keys(e.qtags).forEach(k=>{const v=String(e.qtags[k]||'').trim();if(v!==''){qt[k]=v;hasQt=true}});
  }
  if(hasQt){o.qtags=qt;S.qtags=S.qtags||{};S.qtags[e.name]=Object.assign({},S.qtags[e.name]||{},qt)}
  return o;
 }).filter(Boolean);
 if(!ex.length){toast('記録するセットがありません');return}
 if(!confirm('このトレーニングを保存して完了しますか？'))return;
 const mi=draft.menuIdx,date=draft.date||today(),prs=[];
 ex.forEach(e=>{const h=prevAll(e.name);if(!h.length)return;const bw=e.sets.every(s=>s.w===0),m=s=>bw?s.r:s.w,m1=s=>bw?s.r:e1(s.w,s.r);
  const cw=Math.max(...e.sets.map(m)),c1=Math.max(...e.sets.map(m1));let pw=0,p1=0;h.forEach(x=>x.sets.forEach(s=>{pw=Math.max(pw,m(s));p1=Math.max(p1,m1(s))}));
  if(cw>pw||r1(c1)>r1(p1))prs.push(e.name)});
 const vol=r1(ex.reduce((a,e)=>a+e.sets.reduce((b,s)=>b+s.w*s.r,0),0)),nset=ex.reduce((a,e)=>a+e.sets.length,0);
 let dur=null;if(draft.t0){const m=Math.round((Date.now()-draft.t0)/60000);if(m>=1&&m<=240)dur=m}
 const bwt=bwAt(date),kcal=Math.round(4.5*(bwt||60)*(dur||Math.max(10,nset*3))/60);
 const log={id:Date.now(),date:date,menuIdx:mi,menu:S.menus[mi].name,memo:draft.memo,exercises:ex,vol:vol,dur:dur,kcal:kcal};
 const sp=sorted().filter(l=>l.menuIdx===mi).pop(),pv=sp?logVol(sp):0,cmp=pv>0?{prev:pv,pct:Math.round(100*(vol-pv)/pv)}:null;
 S.logs.push(log);S.next=(mi+1)%S.menus.length;save();
 draft=build(S.next);saveDraft();tReset();renderRec();window.scrollTo(0,0);
 showSummary(log,prs,bwt==null,cmp)}

/* ---------- chart ---------- */
function names(){const a=[];S.menus.forEach(m=>m.exercises.forEach(e=>a.push(e.name)));S.logs.forEach(l=>l.exercises.forEach(e=>a.push(e.name)));const u=[...new Set(a)];const has=new Set(S.logs.flatMap(l=>l.exercises.map(e=>e.name)));return u.filter(n=>has.has(n))}
function chartExList(){
 const q=chartQ.trim().toLowerCase();
 let list=names();
 if(chartCat!=='すべて')list=list.filter(n=>catOf(n)===chartCat);
 if(q)list=list.filter(n=>n.toLowerCase().includes(q));
 return list;
}
function series(n){const bw=sorted().every(l=>l.exercises.filter(e=>e.name===n).every(e=>e.sets.every(s=>s.w===0)));
 const pts=[];sorted().forEach(l=>{const e=l.exercises.find(x=>x.name===n);if(!e||!e.sets.length)return;
  const mx=Math.max(...e.sets.map(s=>bw?s.r:s.w)),ee=Math.max(...e.sets.map(s=>bw?s.r:e1(s.w,s.r))),vol=e.sets.reduce((a,s)=>a+(bw?s.r:s.w*s.r),0);
  pts.push({date:l.date,max:mx,e1:r1(ee),vol:r1(vol),sets:e.sets,memo:e.note||l.memo})});
 return{pts,bw}}
function renderChart(){
 const modes=[['ex','種目別'],['vol','総負荷量'],['bal','部位バランス'],['bw','体重']];
 let top=`<div class="seg v4">${modes.map(([k,l])=>`<button type="button" data-a="chview" data-v="${k}" class="${chartView===k?'on':''}">${l}</button>`).join('')}</div>`;
 if(chartView==='ex'){
  const cats=['すべて'].concat(_CATL);
  top+=`<div class="pk-cats" id="chCats">${cats.map(c=>`<button type="button" data-a="chcat" data-c="${esc(c)}" class="${c===chartCat?'on':''}">${esc(c)}</button>`).join('')}</div>
   <input type="search" id="chQ" value="${esc(chartQ)}" placeholder="種目名で検索..." autocomplete="off">
   <label class="ch-lbl"><span id="chCount">種目</span><select id="exSel"></select></label>`;
 }else if(chartView==='vol'){
  top+=`<div class="seg"><button type="button" data-a="volm" data-m="-1" class="${volM<0?'on':''}">全て</button>${S.menus.map((m,i)=>`<button type="button" data-a="volm" data-m="${i}" class="${volM===i?'on':''}">${i+1} ${esc(m.name)}</button>`).join('')}</div>`;
 }else if(chartView==='bal'){
  top+=`<div class="seg"><button type="button" data-a="balp" data-p="week" class="${balP==='week'?'on':''}">今週（月曜〜）</button><button type="button" data-a="balp" data-p="m4" class="${balP==='m4'?'on':''}">直近4週間</button></div>`;
 }else if(chartView==='bw'){
  top+=bwForm();
 }
 app.innerHTML=`<div class="card" id="chTop">${top}</div><div id="chBody"></div>`;
 if(chartView==='ex')updChartFilter();
 else updChartBody();
}
function updChartFilter(){
 const list=chartExList();
 document.querySelectorAll('#chCats button').forEach(b=>b.classList.toggle('on',b.dataset.c===chartCat));
 const cnt=$('#chCount');if(cnt)cnt.textContent=`種目（${list.length}件）`;
 const sel=$('#exSel');
 if(sel){
  if(list.length){
   if(!list.includes(chartEx))chartEx=list[0];
   sel.disabled=false;
   sel.innerHTML=list.map(n=>`<option value="${esc(n)}"${n===chartEx?' selected':''}>${esc(n)}（${esc(catOf(n))}）</option>`).join('');
  }else{
   sel.disabled=true;
   sel.innerHTML='<option value="">該当する種目なし</option>';
  }
 }
 updChartBody();
}
function updChartBody(){
 const body=$('#chBody');if(!body)return;
 if(chartView==='bw'){
  const b=S.bw||[],last=b[b.length-1];
  body.innerHTML=`<div class="card"><canvas id="cv"></canvas><p class="sub">体重（kg）</p></div>`+(b.length?`<div class="sum"><div><b>${last.w}</b><span>最新 kg</span></div><div><b>${(last.w-b[0].w>0?'+':'')+r1(last.w-b[0].w)}</b><span>開始時との差 kg</span></div><div><b>${b.length}</b><span>記録数</span></div></div><div class="card">${b.slice().reverse().map(x=>`<div class="lg">${esc(x.d)} ${x.w}kg<button type="button" class="x" style="float:right;height:auto" data-a="bwdel" data-d="${x.d}" aria-label="削除">×</button></div>`).join('')}</div>`:'');
  drawChart($('#cv'),b.map(x=>({d:x.d,v:x.w})));
  return;
 }
 if(chartView==='vol'){
  const ls=sorted().filter(l=>volM<0||l.menuIdx===volM),pts=ls.map(l=>({d:l.date,v:logVol(l)}));
  const last=pts[pts.length-1],pv=pts[pts.length-2],pct=last&&pv&&pv.v>0?Math.round(100*(last.v-pv.v)/pv.v):null,best=pts.length?Math.max(...pts.map(q=>q.v)):0;
  body.innerHTML=`<div class="card"><canvas id="cv"></canvas><p class="sub">1回のトレーニングの総負荷量（kg）。自重種目は含みません。前回比は、メニューを選ぶと同じメニュー同士で比べられます。</p></div>`
   +(last?`<div class="sum"><div><b>${last.v}</b><span>直近 kg</span></div><div><b>${pct==null?'—':(pct>0?'+':'')+pct+'%'}</b><span>前回比</span></div><div><b>${best}</b><span>最高 kg</span></div></div><div class="card"><h3>回ごとの比較</h3>${ls.slice().reverse().map((l,i)=>{const v=logVol(l),pl=ls[ls.length-2-i],pvv=pl?logVol(pl):0,ch=pvv>0?Math.round(100*(v-pvv)/pvv):null;return `<div class="lg">${esc(l.date)} ${esc(l.menu)} <b>${v}kg</b>${ch==null?'':`<small>前回比 ${ch>0?'+':''}${ch}%</small>`}</div>`}).join('')}</div>`:'');
  drawChart($('#cv'),pts);
  return;
 }
 if(chartView==='bal'){
  const a=weekDates()[0],t=new Date();t.setDate(t.getDate()-27);const from=balP==='week'?a:fd(t),c=bpCounts(from);
  const keys=(typeof BPL!=='undefined'?BPL:[]).concat(c['その他']?['その他']:[]),mx=Math.max(1,...keys.map(k=>c[k]||0));
  body.innerHTML=`<div class="card">${keys.map(k=>`<div class="br"><span>${k}</span><div class="bar"><i style="width:${Math.round(100*(c[k]||0)/mx)}%"></i></div><b>${c[k]||0}</b></div>`).join('')}<p class="sub">部位ごとのセット数です。週10セット前後が一つの目安とされます。部位は初期の種目だけ自動で判定し、追加した種目は「その他」になります。</p></div>`;
  return;
 }
 if(!names().length){body.innerHTML='<div class="card empty">まだ種目の記録がありません。</div>';return}
 const list=chartExList();
 if(!list.length){body.innerHTML='<div class="card empty">条件に合う種目がありません。</div>';return}
 if(!list.includes(chartEx))chartEx=list[0];
 const {pts,bw}=series(chartEx);
 if(!pts.length){body.innerHTML='<div class="card empty">この種目の記録がありません。</div>';return}
 const M={max:['最大重量'],e1:['推定1RM'],vol:['総負荷量']};
 const unit=bw?'回/秒':'kg',lab={max:bw?'最大回数':'最大重量',e1:bw?'最大回数':'推定1RM',vol:bw?'総回数':'総負荷量'};
 const bestW=Math.max(...pts.map(p=>p.max)),bestE=Math.max(...pts.map(p=>p.e1));
 body.innerHTML=`<div class="card"><div class="seg">${['max','e1','vol'].map(k=>`<button type="button" data-a="metric" data-m="${k}" class="${chartM===k?'on':''}">${M[k][0]}</button>`).join('')}</div><canvas id="cv"></canvas><p class="sub">${esc(lab[chartM])}（${unit}）</p></div>
  <div class="sum"><div><b>${bestW}</b><span>${bw?'最高回数/秒':'最高重量 kg'}</span></div><div><b>${bestE}</b><span>${bw?'最高回数/秒':'最高推定1RM kg'}</span></div><div><b>${pts.length}</b><span>実施回数</span></div></div>
  <div class="card"><h3>過去ログ</h3>${pts.slice().reverse().map(p=>`<div class="lg">${esc(p.date)} ${esc(fmtSets(p.sets))}${p.memo?`<small>${esc(p.memo)}</small>`:''}</div>`).join('')}</div>`;
 drawChart($('#cv'),pts.map(p=>({d:p.date,v:p[chartM]})));
}
function drawChart(cv,pts){
 if(!cv)return;
 const dpr=window.devicePixelRatio||1,W=cv.clientWidth,H=cv.clientHeight;cv.width=W*dpr;cv.height=H*dpr;
 const c=cv.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,W,H);
 const cs=getComputedStyle(document.documentElement),mut=cs.getPropertyValue('--mut').trim(),acc=cs.getPropertyValue('--acc').trim(),ln=cs.getPropertyValue('--line').trim(),bg=cs.getPropertyValue('--card').trim();
 const L=42,R=16,Tp=14,B=28;
 if(!pts.length){c.fillStyle=mut;c.font='14px sans-serif';c.textAlign='center';c.fillText('記録がありません',W/2,H/2);return}
 let vs=pts.map(p=>p.v),mn=Math.min(...vs),mx=Math.max(...vs);
 if(mn===mx){mn-=1;mx+=1}else{const pd=(mx-mn)*.15;mn-=pd;mx+=pd}if(mn<0)mn=0;
 const x=i=>pts.length===1?(L+W-R)/2:L+i*(W-L-R)/(pts.length-1),y=v=>Tp+(1-(v-mn)/(mx-mn))*(H-Tp-B);
 c.font='11px -apple-system,sans-serif';c.lineWidth=1;
 for(let i=0;i<=4;i++){const v=mn+(mx-mn)*i/4,yy=y(v);c.strokeStyle=ln;c.beginPath();c.moveTo(L,yy);c.lineTo(W-R,yy);c.stroke();c.fillStyle=mut;c.textAlign='right';c.fillText(String(r1(v)),L-6,yy+4)}
 c.textAlign='left';c.fillStyle=mut;c.fillText(md(pts[0].d),L,H-8);if(pts.length>1){c.textAlign='right';c.fillText(md(pts[pts.length-1].d),W-R,H-8)}
 c.strokeStyle=acc;c.lineWidth=2.5;c.lineJoin='round';c.beginPath();pts.forEach((p,i)=>i?c.lineTo(x(i),y(p.v)):c.moveTo(x(i),y(p.v)));c.stroke();
 pts.forEach((p,i)=>{c.beginPath();c.arc(x(i),y(p.v),4,0,7);c.fillStyle=bg;c.fill();c.lineWidth=2.5;c.strokeStyle=acc;c.stroke()});
 const lp=pts[pts.length-1];c.fillStyle=acc;c.font='bold 12px -apple-system,sans-serif';c.textAlign=pts.length>1?'right':'center';c.fillText(String(lp.v),x(pts.length-1),y(lp.v)-9)}

/* ---------- menu edit ---------- */
function renderEdit(){
 let h=`<div class="card"><label>次回予定のパターン<select id="nextSel">${S.menus.map((m,i)=>`<option value="${i}"${i===S.next?' selected':''}>パターン${i+1}：${esc(m.name)}</option>`).join('')}</select></label><p class="sub">入力内容は自動保存され、「記録」タブに戻ると即座に反映されます。</p></div>`;
 S.menus.forEach((m,mi)=>{
  h+=`<section class="card"><h3>パターン${mi+1}</h3>
   <label style="margin-top:6px">メニュー名<input type="text" data-m="${mi}" data-f="name" value="${esc(m.name)}"></label>
   <label style="margin-top:8px">部位メモ<input type="text" data-m="${mi}" data-f="sub" value="${esc(m.sub)}"></label>
   <label style="margin-top:8px">ウォームアップ（1行に1項目）<textarea rows="4" data-m="${mi}" data-f="wu" placeholder="1行に1つ入力">${esc(strLines(mi,'wu').join('\n'))}</textarea></label>
   <label style="margin-top:8px">クールダウン（1行に1項目）<textarea rows="5" data-m="${mi}" data-f="cd" placeholder="1行に1つ入力">${esc(strLines(mi,'cd').join('\n'))}</textarea></label>
   <div style="margin-top:12px;font-size:13px;color:var(--mut);font-weight:600">種目リスト（名前 / 目安 / カテゴリ / 重量ガイド / コツ）</div>`;
  const missCnt=missingTipIndices(mi).length;
  h+=`<div class="tb2" style="margin:6px 0 8px"><button type="button" class="ai-btn sm" data-a="aigenbatch" data-m="${mi}">${missCnt?'空の種目だけAIで一括生成（残り'+missCnt+'件）':'AI一括生成（すべて登録済み）'}</button></div>`;
  m.exercises.forEach((e,ei)=>{
   const cat=catOf(e.name),hasTip=hasFullTip((e.name||'').trim());
   h+=`<div class="edex">
    <div class="mr-edit"><input type="text" data-m="${mi}" data-e="${ei}" data-f="ename" value="${esc(e.name)}" placeholder="種目名"><input type="text" data-m="${mi}" data-e="${ei}" data-f="target" value="${esc(e.target)}" placeholder="10回×3"><button type="button" class="mini" data-a="edswap" data-m="${mi}" data-e="${ei}">変更</button><button type="button" class="x" data-a="delex" data-m="${mi}" data-e="${ei}" aria-label="種目削除">×</button></div>
    <div class="edsub">
     <div class="edcat-row">
      <label class="edcat"><span>カテゴリ</span><select data-m="${mi}" data-e="${ei}" data-f="ecat">${_CATL.map(c=>`<option value="${esc(c)}"${c===cat?' selected':''}>${esc(c)}</option>`).join('')}</select></label>
      <button type="button" class="ai-btn sm" data-a="aigen" data-m="${mi}" data-e="${ei}">${hasTip?'AIで作り直す':'AIでガイド・コツ生成'}</button>
     </div>
     <label><span>重量ガイド（種目名の下に表示）</span><textarea rows="2" data-m="${mi}" data-e="${ei}" data-f="ew" placeholder="例：10回×3完遂で次回+2.5kg">${esc(cue(e.name))}</textarea></label>
     <label><span>コツ・注意</span><textarea rows="2" data-m="${mi}" data-e="${ei}" data-f="ek" placeholder="フォームの意識点や注意点">${esc(tipOf(e.name).k||'')}</textarea></label>
    </div>
   </div>`;
  });
  h+=`<button type="button" class="add" style="margin-top:10px" data-a="addex" data-m="${mi}">＋ 種目を追加（検索・新規）</button>
   <button type="button" class="btn" data-a="saveedit" data-m="${mi}">このパターンを保存・反映</button></section>`;
 });
 app.innerHTML=h;
}

/* ---------- history / backup ---------- */
function renderHist(){
 const l=sorted().reverse();
 let h=calHTML()+aiCardHTML()+`<div class="card"><h3>体重の記録</h3>${bwForm()}${bwSettingsHTML()}<p class="sub">グラフは「推移グラフ」→「体重」で見られます。iOSショートカット連携：URL末尾に <code>?save_weight=62.5</code> で自動保存、<code>?open_weight=1</code> で入力カードを開けます。</p></div><div class="card"><h3>バックアップ・書き出し</h3><p class="sub">${bkStatus()}</p>
 <button type="button" class="btn" data-a="expjson">JSONファイルを書き出す（写真なし）</button>
 <button type="button" class="btn" data-a="expjsonp">JSONファイルを書き出す（写真つき）</button>
 <button type="button" class="btn" data-a="cpjson">JSONをクリップボードにコピー</button>
 <button type="button" class="btn" data-a="expcsv">CSVをダウンロード（UTF-8 BOM付き）</button></div>
 <div class="card"><h3>復元</h3>
 <button type="button" class="btn" data-a="pickfile">JSONファイルから復元</button><input type="file" id="file" accept=".json,application/json" hidden>
 <label style="margin-top:10px">JSONテキストを貼り付け<textarea id="paste" rows="3" placeholder="ここに貼り付け"></textarea></label>
 <button type="button" class="btn" data-a="restxt">貼り付けた内容から復元</button></div>
 ${timerCardHTML()}<div class="card"><h3>アプリ</h3><p class="sub">${esc(VER)} (${APP_VER})</p><button type="button" class="btn" data-a="reload">最新版に更新</button><p class="sub">更新されないときに押してください。記録は消えません。</p></div>
 <h2>履歴（${l.length}件）</h2>`;
 if(!l.length)h+='<div class="card empty">まだ履歴がありません。</div>';
 l.forEach(g=>{
  const evText=(S.aiEvals||{})[String(g.id)]||'';
  h+=`<div class="card"><div class="eh"><h3>${esc(g.date)}</h3><span class="tg">${esc(g.menu)}</span></div>${g.exercises.map(e=>{const qs=e.qtags?Object.entries(e.qtags).map(([k,v])=>k+':'+v).join(' / '):'';return `<div class="lg">${esc(e.name)}<small>${esc(fmtSets(e.sets))}</small>${qs?`<small>${esc(qs)}</small>`:''}${e.note?`<small>メモ：${esc(e.note)}</small>`:''}</div>`}).join('')}${g.vol!=null?`<p class="sub">総負荷量 ${g.vol}kg${g.dur?'・'+g.dur+'分':''}${g.kcal?'・約'+g.kcal+'kcal':''}</p>`:''}${g.memo?`<p class="sub">全体メモ：${esc(g.memo)}</p>`:''}<div class="tb2"><button type="button" class="ai-btn sm" data-a="aievl" data-id="${g.id}">${evText?'AIで再評価':'AIで評価'}</button><button type="button" class="mini ghost" style="flex:1;height:38px" data-a="dellog" data-id="${g.id}">この記録を削除</button></div><div id="aiev_${g.id}" class="ai-box-wrap"${evText?'':' hidden'}>${evText?`<div class="ai-res">${fmtAi(evText)}<div class="tb2"><button type="button" class="mini" data-a="aifollow" data-id="${g.id}">続きをAIに相談</button></div></div>`:''}</div></div>`;
 });
 app.innerHTML=h}
function dl(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1500)}
const stamp=()=>today().replace(/-/g,'');
const exportObj=()=>JSON.stringify({app:'gymlog',version:1,exported:new Date().toISOString(),menus:S.menus,next:S.next,logs:S.logs,notes:S.notes||{},cues:S.cues||{},bw:S.bw||[],rest:S.rest||{},stretches:S.stretches||{},tips:S.tips||{},cats:S.cats||{},qtags:S.qtags||{},calOv:S.calOv||{},aiEvals:S.aiEvals||{},settings:S.settings},null,1);
function csv(){const q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';const rows=[['日付','メニュー','種目','セット','重量kg','回数/秒','推定1RM','全体メモ','きつさ','種目メモ','器具設定'].map(q).join(',')];
 sorted().forEach(l=>l.exercises.forEach(e=>{const qs=e.qtags?Object.entries(e.qtags).map(([k,v])=>k+':'+v).join(' / '):'';e.sets.forEach((s,i)=>rows.push([l.date,l.menu,e.name,i+1,s.w,s.r,r1(e1(s.w,s.r)),l.memo,['','余裕','ふつう','限界'][s.q||0],e.note||'',qs].map(q).join(',')))}));
 return '\ufeff'+rows.join('\r\n')}
function copyText(t){if(navigator.clipboard&&navigator.clipboard.writeText)return navigator.clipboard.writeText(t);return new Promise((ok,ng)=>{const a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;opacity:0';document.body.appendChild(a);a.select();try{document.execCommand('copy')?ok():ng()}catch(e){ng(e)}a.remove()})}
function restore(txt){
 let o;try{o=JSON.parse(txt)}catch(e){toast('JSONの形式が正しくありません');return}
 if(!o||!Array.isArray(o.menus)||!o.menus.length||!Array.isArray(o.logs)){toast('このアプリのバックアップではありません');return}
 if(!confirm('現在のデータを上書きして復元します。よろしいですか？'))return;
 S=Object.assign(DEF(),{menus:o.menus,next:Math.min(Math.max(+o.next||0,0),o.menus.length-1),logs:o.logs,notes:(o.notes&&typeof o.notes==='object')?o.notes:{},cues:(o.cues&&typeof o.cues==='object')?o.cues:{},bw:Array.isArray(o.bw)?o.bw:[],rest:(o.rest&&typeof o.rest==='object')?o.rest:{},stretches:(o.stretches&&typeof o.stretches==='object')?o.stretches:{},tips:(o.tips&&typeof o.tips==='object')?o.tips:{},cats:(o.cats&&typeof o.cats==='object')?o.cats:{},qtags:(o.qtags&&typeof o.qtags==='object')?o.qtags:{},calOv:(o.calOv&&typeof o.calOv==='object')?o.calOv:{},aiEvals:(o.aiEvals&&typeof o.aiEvals==='object')?o.aiEvals:{},lastBackup:Date.now(),snooze:0,settings:normSettings(o.settings)});
 save();draft=build(S.next);saveDraft();T.dur=S.settings.rest;tReset();render();toast('復元しました');if(Array.isArray(o.photos))dbClear().then(()=>Promise.all(o.photos.map(dbPut))).then(loadPhotos).then(()=>{if(tab==='rec')renderRec()}).catch(()=>toast('写真の復元に失敗しました'))}

/* ---------- router / events ---------- */
function render(){
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.t===tab));
 ({rec:renderRec,chart:renderChart,edit:renderEdit,hist:renderHist})[tab]();updFab()}
function updFab(){const y=window.scrollY,mx=document.documentElement.scrollHeight-window.innerHeight;$('#fu').classList.toggle('off',y<150);$('#fd').classList.toggle('off',mx-y<150)}
window.addEventListener('scroll',updFab,{passive:true});
function showTab(t){
 if(t==='rec'){
  if(!dirty(draft)&&!draft.exercises.some(e=>e.swapped)){draft=build(lastFromEdit?draft.menuIdx:S.next);saveDraft()}
  else syncDraftMenu(draft.menuIdx);
  lastFromEdit=false;
 }
 tab=t;render();window.scrollTo(0,0);
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('[data-a]');if(!b)return;
 const a=b.dataset.a,D=b.dataset,ei=+D.e,si=+D.s,mi=+D.m;
 switch(a){
  case 'tab':showTab(D.t);break;
  case 'tgo':T.run?tStop():tStart();break;
  case 'trs':tReset();break;
  case 'pre':T.dur=+D.s;S.settings.rest=T.dur;save();if(!T.run)T.left=T.dur;else{T.left=T.dur;T.end=Date.now()+T.dur*1000}tShow();break;
  case 'menu':{const i=+D.i;if(i===draft.menuIdx)break;if(dirty(draft)&&!confirm('入力中の内容は破棄されます。メニューを切り替えますか？'))break;draft=build(i);saveDraft();renderRec();break}
  case 'tip':{const n=draft.exercises[ei].name,p=$('#tip'+ei);if(openTip.has(n)){openTip.delete(n);p.hidden=true}else{openTip.add(n);p.hidden=false}break}
  case 'mhist':{const n=draft.exercises[ei].name,list=$('#mh'+ei),btn=b.querySelector('.mhist-btn');if(openMemo.has(n)){openMemo.delete(n);if(list)list.hidden=true;if(btn)btn.textContent=btn.textContent.replace('▴','▾')}else{openMemo.add(n);if(list)list.hidden=false;if(btn)btn.textContent=btn.textContent.replace('▾','▴')}break}
  case 'notireq':if('Notification' in window){Notification.requestPermission().then(()=>renderHist())}else toast('ホーム画面に追加したアプリから許可してください');break;
  case 'goal':{const cur=S.settings.goal||((S.settings.gymDays||[1,3,5]).length||3);S.settings.goal=Math.min(7,Math.max(1,cur+(+D.k)));save();renderRec();break}
  case 'st':stepVal(ei,si,D.g,+D.k);break;
  case 'chview':chartView=D.v;renderChart();break;
  case 'chcat':chartCat=D.c;updChartFilter();break;
  case 'balp':balP=D.p;renderChart();break;
  case 'volm':volM=+D.m;renderChart();break;
  case 'reload':location.replace(location.pathname+'?v='+Date.now());break;
  case 'tclose':$('#talert').hidden=true;break;
  case 'gotop':window.scrollTo({top:0,behavior:'smooth'});break;
  case 'gobot':window.scrollTo({top:document.documentElement.scrollHeight,behavior:'smooth'});break;
  case 'rpe':{const x=draft.exercises[ei].sets[si];x.q=((x.q||0)+1)%4;saveDraft();updRow(ei,si);break}
  case 'swap':showPicker('swap',ei);break;
  case 'addex':showPicker('addex',mi);break;
  case 'edswap':showPicker('editex',mi,ei);break;
  case 'pkcat':pk.cat=D.c;updPickerList();break;
  case 'pksort':pk.sort=D.s;updPickerList();break;
  case 'pkpick':applyPick(D.n,D.t);break;
  case 'pktognew':{pk.addOpen=!pk.addOpen;const f=$('#pkNewForm');if(f)f.hidden=!pk.addOpen;break}
  case 'pkcreate':{const nm=($('#pkNewName').value||'').trim(),tg=($('#pkNewTarget').value||'').trim()||'10回×3',ct=$('#pkNewCat').value||'その他';if(!nm){toast('種目名を入力してください');break}applyPick(nm,tg,ct);break}
  case 'saveedit':save();if(mi===draft.menuIdx){syncDraftMenu(mi);lastFromEdit=true}toast('保存しました（記録タブにも即反映されます）');break;
  case 'calprev':cal.m--;if(cal.m<0){cal.m=11;cal.y--}cal.sel='';renderHist();break;
  case 'calnext':cal.m++;if(cal.m>11){cal.m=0;cal.y++}cal.sel='';renderHist();break;
  case 'calday':cal.sel=cal.sel===D.d?'':D.d;renderHist();break;
  case 'calset':{S.calOv=S.calOv||{};if(D.v)S.calOv[D.d]=D.v;else delete S.calOv[D.d];save();renderHist();break}
  case 'gymdow':{const dw=+D.dow,arr=new Set(S.settings.gymDays||[1,3,5]);if(arr.has(dw))arr.delete(dw);else arr.add(dw);S.settings.gymDays=[...arr].sort((a,b)=>a-b);save();renderHist();break}
  case 'bwmode':{S.settings.bwMode=D.mode;save();renderHist();break}
  case 'bwdow':{const dw=+D.dow,arr=new Set(S.settings.bwDays||[]);if(arr.has(dw))arr.delete(dw);else arr.add(dw);S.settings.bwDays=[...arr].sort((a,b)=>a-b);save();renderHist();break}
  case 'bwquick':saveBwQuick();break;
  case 'bwclose':forceBwOpen=false;S.bwDismiss=today();save();renderRec();break;
  case 'bwadd':saveBwForm();break;
  case 'bwdel':if(confirm('この体重記録を削除しますか？')){S.bw=S.bw.filter(x=>x.d!==D.d);save();tab==='chart'?updChartBody():renderHist()}break;
  case 'aiopen':aiOpen();break;
  case 'aiclose':if(b.id==='aimodal'&&ev.target!==b)break;aiClose();break;
  case 'aisend':aiSend();break;
  case 'aiquick':aiSend(D.q);break;
  case 'aiclear':if(confirm('AIチャットの会話履歴を消去しますか？')){aiChat=[];saveAiChat();renderAiModal()}break;
  case 'aigoto':aiClose();tab='hist';render();setTimeout(()=>{const el=$('#aiCard');if(el)el.scrollIntoView({behavior:'smooth',block:'start'})},60);break;
  case 'aimodels':aiFetchModels();break;
  case 'aitest':aiTest();break;
  case 'aikeytog':aiKeyShow=!aiKeyShow;renderHist();break;
  case 'aikeydel':if(confirm('保存したGemini APIキーを削除しますか？')){aiCfg.key='';aiCfg.models=[];aiModels=[];aiStatusMsg='キーを削除しました';saveAiCfg();renderHist()}break;
  case 'aievl':{const isSum=D.sum==='1',box=isSum?$('#aievSum'):$('#aiev_'+D.id);runAiEval(D.id,b,box,isSum);break}
  case 'aifollow':{const txt=(S.aiEvals||{})[String(D.id)];if(txt){const lg=S.logs.find(x=>String(x.id)===String(D.id));aiChat.push({role:'user',text:`${lg?lg.date+'（'+lg.menu+'）':'直近'}のトレーニング評価について続けて相談したいです。`,t:Date.now()});aiChat.push({role:'model',text:txt,t:Date.now()});if(aiChat.length>24)aiChat=aiChat.slice(-24);saveAiChat()}$('#zoom').hidden=true;aiOpen();break}
  case 'aigen':genTipFor(mi,ei,b);break;
  case 'aigenbatch':genTipsBatch(mi,b);break;
  case 'bknow':dl('gymlog-'+stamp()+'.json',exportObj(),'application/json');S.lastBackup=Date.now();S.snooze=0;save();render();toast('JSONを書き出しました');break;
  case 'bksnooze':S.snooze=Date.now()+3*864e5;save();renderRec();break;
  case 'addph':phName=D.n;$('#ph').click();break;
  case 'zoom':showZoom(D.n,D.id);break;
  case 'zclose':if(b.id==='zoom'&&ev.target!==b)break;$('#zoom').hidden=true;break;
  case 'zcap':{if(!zp)break;const p=zp,c=prompt('ひとこと説明',p.cap||'');if(c===null)break;p.cap=c;dbPut(p).then(loadPhotos).then(()=>{showZoom(p.name,p.id);if(tab==='rec')renderRec()});break}
  case 'zdel':{if(!zp||!confirm('この写真を削除しますか？'))break;dbDel(zp.id).then(loadPhotos).then(()=>{$('#zoom').hidden=true;if(tab==='rec')renderRec()});break}
  case 'expjsonp':{const o=JSON.parse(exportObj());o.photos=Object.values(PH).flat();dl('gymlog-photos-'+stamp()+'.json',JSON.stringify(o),'application/json');S.lastBackup=Date.now();S.snooze=0;save();if(tab==='hist')renderHist();toast('写真つきで書き出しました');break}
  case 'chk':chk(ei,si);break;
  case 'copy':copyPrev(ei);break;
  case 'addset':draft.exercises[ei].sets.push(blank());saveDraft();renderRec();break;
  case 'delset':{const ss=draft.exercises[ei].sets;if(ss.length>1)ss.splice(si,1);else ss[0]=blank();saveDraft();renderRec();break}
  case 'finish':finish();break;
  case 'metric':chartM=D.m;updChartBody();break;
  case 'delex':if(confirm('この種目を削除しますか？')){S.menus[mi].exercises.splice(ei,1);save();if(mi===draft.menuIdx){syncDraftMenu(mi);lastFromEdit=true}renderEdit()}break;
  case 'expjson':dl('gymlog-'+stamp()+'.json',exportObj(),'application/json');S.lastBackup=Date.now();S.snooze=0;save();render();toast('JSONを書き出しました');break;
  case 'cpjson':copyText(exportObj()).then(()=>{S.lastBackup=Date.now();S.snooze=0;save();render();toast('コピーしました')}).catch(()=>toast('コピーに失敗しました'));break;
  case 'expcsv':dl('gymlog-'+stamp()+'.csv',csv(),'text/csv;charset=utf-8');toast('CSVをダウンロードしました');break;
  case 'pickfile':$('#file').click();break;
  case 'restxt':restore($('#paste').value.trim());break;
  case 'dellog':if(confirm('この記録を削除しますか？')){S.logs=S.logs.filter(g=>String(g.id)!==D.id);if(S.aiEvals)delete S.aiEvals[String(D.id)];save();renderHist()}break;
 }});
document.addEventListener('keydown',ev=>{
 if(ev.key!=='Enter')return;
 if(ev.target.id==='bwqv'){ev.preventDefault();saveBwQuick()}
 else if(ev.target.id==='bwv'){ev.preventDefault();saveBwForm()}
 else if(ev.target.id==='aiIn'&&(ev.metaKey||ev.ctrlKey)){ev.preventDefault();aiSend()}
});
document.addEventListener('input',ev=>{
 const t=ev.target,D=t.dataset;
 if(t.id==='pkQ'){pk.q=t.value;updPickerList();return}
 if(t.id==='chQ'){chartQ=t.value;updChartFilter();return}
 if(t.id==='aiKey'){aiCfg.key=t.value.trim();saveAiCfg();return}
 if(t.id==='aiModel'){aiCfg.model=t.value.trim();saveAiCfg();return}
 if(t.id==='aiFallback'){aiCfg.fallback=t.value.trim();saveAiCfg();return}
 if(t.id==='aiProfile'){aiCfg.profile=t.value;saveAiCfg();return}
 if(t.id==='date'){draft.date=t.value;saveDraft()}
 else if(t.id==='memo'){draft.memo=t.value;saveDraft()}
 else if(t.id==='tauto'){S.settings.auto=t.checked;save()}
 else if(D.m!==undefined&&D.f){
  const mIdx=+D.m,m=S.menus[mIdx];if(!m)return;
  if(mIdx===draft.menuIdx)lastFromEdit=true;
  if(D.f==='name'||D.f==='sub')m[D.f]=t.value;
  else if(D.f==='wu'||D.f==='cd'){
   S.stretches=S.stretches||{};
   S.stretches[mIdx]=Object.assign({wu:strLines(mIdx,'wu').slice(),cd:strLines(mIdx,'cd').slice()},S.stretches[mIdx]||{});
   S.stretches[mIdx][D.f]=t.value.split('\n').map(x=>x.trim()).filter(Boolean);
  }else if(D.f==='ename'){m.exercises[+D.e].name=t.value;save();updEditTipButtons(mIdx);return}
  else if(D.f==='target'){m.exercises[+D.e].target=t.value}
  else if(D.f==='ew'){
   const nm=m.exercises[+D.e].name;
   S.tips=S.tips||{};S.tips[nm]=Object.assign({},S.tips[nm]||{},{w:t.value});
   if(S.cues&&S.cues[nm]!==undefined)delete S.cues[nm];
   save();updEditTipButtons(mIdx);return;
  }else if(D.f==='ek'){
   const nm=m.exercises[+D.e].name;
   S.tips=S.tips||{};S.tips[nm]=Object.assign({},S.tips[nm]||{},{k:t.value});
   save();updEditTipButtons(mIdx);return;
  }
  save();
 }
 else if(D.q!==undefined){
  S.tips=S.tips||{};S.tips[D.q]=Object.assign({},S.tips[D.q]||{},{w:t.value});
  if(S.cues&&S.cues[D.q]!==undefined)delete S.cues[D.q];
  save();
  const card=t.closest('section.card');
  if(card){
   let p=card.querySelector('.cue');
   if(t.value){if(!p){p=document.createElement('p');p.className='cue';card.querySelector('.eh').after(p)}p.textContent=t.value}
   else if(p)p.remove();
  }
 }
 else if(D.n!==undefined){S.notes=S.notes||{};S.notes[D.n]=t.value;save()}
 else if(D.f==='enote'){draft.exercises[+D.e].note=t.value;saveDraft()}
 else if(D.f==='qt'){
  const ex=draft.exercises[+D.e];
  ex.qtags=ex.qtags||{};ex.qtags[D.k]=t.value;
  S.qtags=S.qtags||{};S.qtags[ex.name]=Object.assign({},S.qtags[ex.name]||{},{[D.k]:t.value});
  saveDraft();save();
 }
 else if(D.f==='w'||D.f==='r'){draft.exercises[+D.e].sets[+D.s][D.f]=t.value;if(!draft.t0)draft.t0=Date.now();saveDraft();updLive()}
});
document.addEventListener('change',ev=>{
 const t=ev.target,D=t.dataset;
 if(t.id==='exSel'){chartEx=t.value;updChartBody()}
 else if(t.id==='aiModelSel'){aiCfg.model=t.value;saveAiCfg();const mi=$('#aiModel');if(mi)mi.value=t.value;aiStatusMsg='選択中のモデル：'+t.value;const st=$('#aiStatus');if(st)st.textContent=aiStatusMsg}
 else if(t.id==='aiUseData'){aiCfg.useData=t.checked;saveAiCfg()}
 else if(t.id==='tar'){S.settings.autoRest=t.checked;save()}
 else if(t.id==='kal'){S.settings.keepAlive=t.checked;save()}
 else if(D.cat!==undefined){S.cats=S.cats||{};S.cats[D.cat]=t.value;save();render()}
 else if(D.m!==undefined&&D.f==='ecat'){
  const mIdx=+D.m,nm=S.menus[mIdx].exercises[+D.e].name;
  S.cats=S.cats||{};S.cats[nm]=t.value;
  if(mIdx===draft.menuIdx)lastFromEdit=true;
  save();
 }
 else if(D.m!==undefined&&(D.f==='target'||D.f==='ename')){
  const mIdx=+D.m;if(mIdx===draft.menuIdx){syncDraftMenu(mIdx);lastFromEdit=true}
 }
 else if(D.r!==undefined){S.rest=S.rest||{};if(t.value)S.rest[D.r]=+t.value;else delete S.rest[D.r];save()}
 else if(t.id==='nextSel'){S.next=+t.value;save();toast('次回予定：'+S.menus[S.next].name)}
 else if(t.id==='tauto'){S.settings.auto=t.checked;save()}
 else if(t.id==='ph'&&t.files[0]){const f=t.files[0],n=phName;t.value='';shrink(f).then(d=>{const cap=prompt('ひとこと説明（例：スタート位置、パッドの高さ。空欄でもOK）','')||'';return dbPut({id:Date.now()+'_'+Math.random().toString(36).slice(2,6),name:n,data:d,cap:cap,t:Date.now()})}).then(loadPhotos).then(()=>{if(tab==='rec')renderRec();toast('写真を追加しました')}).catch(()=>toast('写真を追加できませんでした'))}
 else if(t.id==='file'&&t.files[0]){const r=new FileReader();r.onload=()=>restore(String(r.result));r.readAsText(t.files[0]);t.value=''}
});
window.addEventListener('resize',()=>{if(tab==='chart')updChartBody()});
const _urlMsg=handleUrlParams();
aiMount();
tShow();
loadPhotos().then(()=>{render();if(_urlMsg)toast(_urlMsg,3500)},()=>{render();if(_urlMsg)toast(_urlMsg,3500)});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});