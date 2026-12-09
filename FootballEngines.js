import AsyncStorage from '@react-native-async-storage/async-storage';
const APIFOOTBALL='https://v3.football.api-sports.io';
const SPORTMONKS='https://api.sportmonks.com/v3/football';

function cacheHash(value){let h=2166136261;for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);}
function cacheDuration(url){
 const u=String(url).toLowerCase();
 if(u.includes('/teams?search='))return 30*24*60*60*1000;
 if(u.includes('/headtohead?'))return 24*60*60*1000;
 if(u.includes('/fixtures?team='))return 6*60*60*1000;
 if(u.includes('/fixtures?date='))return 30*60*1000;
 if(u.includes('/predictions?fixture='))return 6*60*60*1000;
 if(u.includes('/injuries?'))return 2*60*60*1000;
 if(u.includes('/lineups?'))return 30*60*1000;
 if(u.includes('/predictions/probabilities/fixtures/'))return 6*60*60*1000;
 if(u.includes('/fixtures/search/'))return 6*60*60*1000;
 return 24*60*60*1000;
}
async function readJson(url,headers={}){
 const cacheKey='football_engine_cache_v1_'+cacheHash(url+'|'+String(headers['x-apisports-key']||''));
 const ttl=cacheDuration(url);
 try{
  const cached=JSON.parse(await AsyncStorage.getItem(cacheKey)||'null');
  if(cached?.savedAt&&Date.now()-cached.savedAt<ttl&&cached.data)return cached.data;
 }catch(_){}
 const response=await fetch(url,{headers});
 const raw=await response.text();
 let data={};try{data=raw?JSON.parse(raw):{};}catch(_){throw new Error('Răspuns JSON invalid de la furnizor.');}
 if(!response.ok)throw new Error(data?.errors?.token||data?.errors?.requests||data?.message||('HTTP '+response.status));
 if(data?.errors&&Object.keys(data.errors).length)throw new Error(JSON.stringify(data.errors).slice(0,240));
 try{await AsyncStorage.setItem(cacheKey,JSON.stringify({savedAt:Date.now(),data}));}catch(_){}
 return data;
}
const list=x=>Array.isArray(x)?x:[];
const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
const sameTeam=(a,b)=>{const x=clean(a),y=clean(b);return !!x&&!!y&&(x===y||x.includes(y)||y.includes(x));};
const fixtureTeams=f=>({home:f?.teams?.home?.name||f?.home_team||'',away:f?.teams?.away?.name||f?.away_team||''});
const goals=f=>({home:Number(f?.goals?.home??f?.score?.fulltime?.home),away:Number(f?.goals?.away??f?.score?.fulltime?.away),halfHome:Number(f?.score?.halftime?.home??f?.scores?.halftime?.home??f?.half_time?.home),halfAway:Number(f?.score?.halftime?.away??f?.scores?.halftime?.away??f?.half_time?.away),date:f?.fixture?.date||f?.starting_at||''});
function summarizeFixtures(fixtures,teamName,venue='all'){
 const rows=list(fixtures).filter(f=>{const t=fixtureTeams(f);return t.home&&t.away;}).map(f=>{const t=fixtureTeams(f),g=goals(f),isHome=sameTeam(t.home,teamName);return {...t,...g,isHome,played:Number.isFinite(g.home)&&Number.isFinite(g.away)};}).filter(f=>f.played&&(venue==='all'||(venue==='home'&&f.isHome)||(venue==='away'&&!f.isHome))).sort((a,b)=>new Date(b.date||0)-new Date(a.date||0)).slice(0,20);
 const won=rows.filter(f=>f.isHome?f.home>f.away:f.away>f.home).length;
 const drawn=rows.filter(f=>f.home===f.away).length;
 const lost=rows.length-won-drawn;
 const gf=rows.reduce((s,f)=>s+(f.isHome?f.home:f.away),0),ga=rows.reduce((s,f)=>s+(f.isHome?f.away:f.home),0);
 const halfRows=rows.filter(f=>Number.isFinite(f.halfHome)&&Number.isFinite(f.halfAway));
 const halfFor=halfRows.reduce((s,f)=>s+(f.isHome?f.halfHome:f.halfAway),0),halfAgainst=halfRows.reduce((s,f)=>s+(f.isHome?f.halfAway:f.halfHome),0);
 const firstHalf={played:halfRows.length,goalsFor:halfFor,goalsAgainst:halfAgainst,avgFor:halfRows.length?+(halfFor/halfRows.length).toFixed(3):null,avgAgainst:halfRows.length?+(halfAgainst/halfRows.length).toFixed(3):null,over05:halfRows.length?halfRows.filter(f=>f.halfHome+f.halfAway>0).length/halfRows.length:null};
 const form=rows.slice(0,5).map(f=>{const scored=f.isHome?f.home:f.away,conceded=f.isHome?f.away:f.home;return scored>conceded?'V':scored===conceded?'E':'Î';}).join(' · ');
 return {matches:rows,form,played:rows.length,won,drawn,lost,goalsFor:gf,goalsAgainst:ga,avgFor:rows.length?+(gf/rows.length).toFixed(2):null,avgAgainst:rows.length?+(ga/rows.length).toFixed(2):null,btts:rows.length?rows.filter(f=>f.home>0&&f.away>0).length/rows.length:null,over25:rows.length?rows.filter(f=>f.home+f.away>2.5).length/rows.length:null,firstHalf,venue};
}
async function apiFootballGet(path,key){return readJson(APIFOOTBALL+path,{'x-apisports-key':key,'Accept':'application/json'});}
async function findApiTeam(name,key){
 const data=await apiFootballGet('/teams?search='+encodeURIComponent(name),key);
 const teams=list(data.response);
 return teams.find(x=>sameTeam(x.team?.name,name))||null;
}
function normalizeInjuries(rows,homeId,awayId){
 return list(rows).map(x=>({teamId:x.team?.id,team:x.team?.name||'',player:x.player?.name||'Jucător neidentificat',photo:x.player?.photo||null,type:x.player?.type||x.type||'Indisponibil',reason:x.player?.reason||x.reason||x.type||'Motiv nespecificat',date:x.fixture?.date||null,teamSide:String(x.team?.id)===String(homeId)?'home':String(x.team?.id)===String(awayId)?'away':'unknown'}));
}
function normalizeLineups(rows,homeId,awayId){
 return list(rows).map(x=>({teamId:x.team?.id,team:x.team?.name||'',formation:x.formation||'',coach:x.coach?.name||'',teamSide:String(x.team?.id)===String(homeId)?'home':String(x.team?.id)===String(awayId)?'away':'unknown',startXI:list(x.startXI).map(p=>({name:p.player?.name||'',number:p.player?.number??'',pos:p.player?.pos||''})),substitutes:list(x.substitutes).map(p=>({name:p.player?.name||'',number:p.player?.number??'',pos:p.player?.pos||''}))}));
}
async function apiFootballAnalysis(home,away,date,key){
 if(!key)return {available:false,reason:'Cheia API-Football nu este configurată.'};
 const [h,a]=await Promise.all([findApiTeam(home,key),findApiTeam(away,key)]);
 if(!h||!a)return {available:false,reason:'API-Football nu a identificat ambele echipe.'};
 const [hf,af,hh]=await Promise.all([
  apiFootballGet('/fixtures?team='+h.team.id+'&last=20',key),
  apiFootballGet('/fixtures?team='+a.team.id+'&last=20',key),
  apiFootballGet('/fixtures/headtohead?h2h='+h.team.id+'-'+a.team.id+'&last=5',key)
 ]);
 let prediction=null,fixture=null;
 if(date){
  const day=String(date).slice(0,10);
  try{
   const fd=await apiFootballGet('/fixtures?date='+encodeURIComponent(day)+'&team='+h.team.id,key);
   fixture=list(fd.response).find(f=>{const t=fixtureTeams(f);return sameTeam(t.home,home)&&sameTeam(t.away,away);})||null;
   if(fixture){const pd=await apiFootballGet('/predictions?fixture='+fixture.fixture.id,key);prediction=list(pd.response)[0]||null;}
  }catch(_){}
 }
 let injuryResult={available:false,items:[],reason:'Datele despre indisponibili nu au fost returnate de furnizor.'};
 let lineupResult={available:false,items:[],reason:'Echipele de start nu sunt încă disponibile.'};
 try{
  const day=String(date||new Date().toISOString()).slice(0,10);
  const year=Number(day.slice(0,4));
  const season=Number.isFinite(year)?(Number(day.slice(5,7))>=7?year:year-1):new Date().getFullYear();
  const injuryPath=fixture?'/injuries?fixture='+fixture.fixture.id:'/injuries?team='+h.team.id+'&season='+season;
  const injuriesHome=await apiFootballGet(injuryPath,key);
  let injuryRows=list(injuriesHome.response);
  if(!fixture){
   const injuriesAway=await apiFootballGet('/injuries?team='+a.team.id+'&season='+season,key);
   injuryRows=injuryRows.concat(list(injuriesAway.response));
  }
  injuryResult={available:true,items:normalizeInjuries(injuryRows,h.team.id,a.team.id),scope:fixture?'meci selectat':'indisponibili raportați în sezon',reason:''};
 }catch(e){injuryResult={available:false,items:[],reason:e.message||'Nu s-au putut verifica indisponibilitățile.'};}
 if(fixture){
  try{const lr=await apiFootballGet('/fixtures/lineups?fixture='+fixture.fixture.id,key);const items=normalizeLineups(lr.response,h.team.id,a.team.id);lineupResult={available:items.length>0,items,reason:items.length?'':'Formațiile oficiale nu au fost publicate încă.'};}
  catch(e){lineupResult={available:false,items:[],reason:e.message||'Formațiile nu sunt disponibile.'};}
 }
 const h2h=list(hh.response).map(f=>{const t=fixtureTeams(f),g=goals(f);return {home:t.home,away:t.away,homeGoals:g.home,awayGoals:g.away,date:g.date};}).filter(x=>Number.isFinite(x.homeGoals)&&Number.isFinite(x.awayGoals));
 return {available:true,source:'API-Football',homeTeam:h.team.name,awayTeam:a.team.name,home:{...summarizeFixtures(hf.response,h.team.name),homeVenue:summarizeFixtures(hf.response,h.team.name,'home'),awayVenue:summarizeFixtures(hf.response,h.team.name,'away')},away:{...summarizeFixtures(af.response,a.team.name),homeVenue:summarizeFixtures(af.response,a.team.name,'home'),awayVenue:summarizeFixtures(af.response,a.team.name,'away')},h2h:h2h.slice(0,5),prediction,injuries:injuryResult,lineups:lineupResult,fixture:fixture?{id:fixture.fixture.id,date:fixture.fixture.date,league:fixture.league?.name,season:fixture.league?.season}:null};
}
async function sportmonksGet(path,token){return readJson(SPORTMONKS+path+(path.includes('?')?'&':'?')+'api_token='+encodeURIComponent(token));}
async function sportmonksAnalysis(home,away,date,token){
 if(!token)return {available:false,reason:'Tokenul Sportmonks nu este configurat.'};
 const q=encodeURIComponent(home+' '+away);
 const search=await sportmonksGet('/fixtures/search/'+q+'?per_page=50&include=participants;metadata',token);
 const day=String(date||'').slice(0,10);
 const fixtures=list(search.data);
 const fixture=fixtures.find(f=>{const parts=list(f.participants);const h=parts.find(p=>p.meta?.location==='home')?.name||'';const a=parts.find(p=>p.meta?.location==='away')?.name||'';return sameTeam(h,home)&&sameTeam(a,away)&&(!day||String(f.starting_at||'').slice(0,10)===day);})||fixtures.find(f=>{const n=clean(f.name);return n.includes(clean(home))&&n.includes(clean(away))&&(!day||String(f.starting_at||'').slice(0,10)===day);})||null;
 if(!fixture)return {available:false,reason:'Sportmonks nu a găsit fixture-ul în competițiile incluse în abonament.'};
 let predictions=[];
 try{const p=await sportmonksGet('/predictions/probabilities/fixtures/'+fixture.id+'?include=type;fixture',token);predictions=list(p.data);}catch(e){return {available:false,reason:'Fixture găsit, dar predicțiile Sportmonks nu sunt disponibile: '+e.message,fixtureId:fixture.id};}
 return {available:predictions.length>0,source:'Sportmonks',fixtureId:fixture.id,fixtureName:fixture.name,leagueId:fixture.league_id,predictable:fixture.metadata?.predictable,predictions,reason:predictions.length?'':'Nu există probabilități pentru acest meci în abonamentul curent.'};
}
export async function analyzeFootballMatch({home,away,date,apiFootballKey,sportmonksToken}){
 const results=await Promise.allSettled([apiFootballAnalysis(home,away,date,apiFootballKey),sportmonksAnalysis(home,away,date,sportmonksToken)]);
 return {apiFootball:results[0].status==='fulfilled'?results[0].value:{available:false,reason:results[0].reason?.message||'Eroare API-Football.'},sportmonks:results[1].status==='fulfilled'?results[1].value:{available:false,reason:results[1].reason?.message||'Eroare Sportmonks.'}};
}
export async function testSportmonksToken(token){
 await sportmonksGet('/leagues?per_page=1',token);
 return 'Conexiune Sportmonks reușită. Acces la API confirmat.';
}
