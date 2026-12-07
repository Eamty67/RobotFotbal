const APIFOOTBALL='https://v3.football.api-sports.io';
const SPORTMONKS='https://api.sportmonks.com/v3/football';

async function readJson(url,headers={}){
 const response=await fetch(url,{headers});
 const raw=await response.text();
 let data={};try{data=raw?JSON.parse(raw):{};}catch(_){throw new Error('Răspuns JSON invalid de la furnizor.');}
 if(!response.ok)throw new Error(data?.errors?.token||data?.errors?.requests||data?.message||('HTTP '+response.status));
 if(data?.errors&&Object.keys(data.errors).length)throw new Error(JSON.stringify(data.errors).slice(0,240));
 return data;
}
const list=x=>Array.isArray(x)?x:[];
const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
const sameTeam=(a,b)=>{const x=clean(a),y=clean(b);return !!x&&!!y&&(x===y||x.includes(y)||y.includes(x));};
const fixtureTeams=f=>{const t=list(f?.teams);return {home:t.find(x=>x.home)?.team?.name||f?.home_team||'',away:t.find(x=>!x.home)?.team?.name||f?.away_team||''};};
const goals=f=>({home:Number(f?.goals?.home??f?.score?.fulltime?.home),away:Number(f?.goals?.away??f?.score?.fulltime?.away),date:f?.fixture?.date||f?.starting_at||''});
function summarizeFixtures(fixtures,teamName,homeOnly=false){
 const rows=list(fixtures).filter(f=>{const t=fixtureTeams(f);return t.home&&t.away;}).map(f=>{const t=fixtureTeams(f),g=goals(f),isHome=sameTeam(t.home,teamName);return {...t,...g,isHome,played:Number.isFinite(g.home)&&Number.isFinite(g.away)};}).filter(f=>f.played).slice(0,5);
 const won=rows.filter(f=>f.isHome?f.home>f.away:f.away>f.home).length;
 const drawn=rows.filter(f=>f.home===f.away).length;
 const lost=rows.length-won-drawn;
 const gf=rows.reduce((s,f)=>s+(f.isHome?f.home:f.away),0),ga=rows.reduce((s,f)=>s+(f.isHome?f.away:f.home),0);
 return {matches:rows,played:rows.length,won,drawn,lost,goalsFor:gf,goalsAgainst:ga,avgFor:rows.length?+(gf/rows.length).toFixed(2):null,avgAgainst:rows.length?+(ga/rows.length).toFixed(2):null,btts:rows.length?rows.filter(f=>f.home>0&&f.away>0).length/rows.length:null,over25:rows.length?rows.filter(f=>f.home+f.away>2.5).length/rows.length:null};
}
async function apiFootballGet(path,key){return readJson(APIFOOTBALL+path,{'x-apisports-key':key,'Accept':'application/json'});}
async function findApiTeam(name,key){
 const data=await apiFootballGet('/teams?search='+encodeURIComponent(name),key);
 const teams=list(data.response);
 const exact=teams.find(x=>sameTeam(x.team?.name,name));
 return exact||teams[0]||null;
}
async function apiFootballAnalysis(home,away,date,key){
 if(!key)return {available:false,reason:'Cheia API-Football nu este configurată.'};
 const [h,a]=await Promise.all([findApiTeam(home,key),findApiTeam(away,key)]);
 if(!h||!a)return {available:false,reason:'API-Football nu a identificat ambele echipe.'};
 const [hf,af,hh]=await Promise.all([
  apiFootballGet('/fixtures?team='+h.team.id+'&last=5',key),
  apiFootballGet('/fixtures?team='+a.team.id+'&last=5',key),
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
 const h2h=list(hh.response).map(f=>{const t=fixtureTeams(f),g=goals(f);return {home:t.home,away:t.away,homeGoals:g.home,awayGoals:g.away,date:g.date};}).filter(x=>Number.isFinite(x.homeGoals)&&Number.isFinite(x.awayGoals));
 return {available:true,source:'API-Football',homeTeam:h.team.name,awayTeam:a.team.name,home:summarizeFixtures(hf.response,h.team.name),away:summarizeFixtures(af.response,a.team.name),h2h:h2h.slice(0,5),prediction,fixture:fixture?{id:fixture.fixture.id,date:fixture.fixture.date,league:fixture.league?.name,season:fixture.league?.season}:null};
}
async function sportmonksGet(path,token){return readJson(SPORTMONKS+path+(path.includes('?')?'&':'?')+'api_token='+encodeURIComponent(token));}
async function sportmonksAnalysis(home,away,date,token){
 if(!token)return {available:false,reason:'Tokenul Sportmonks nu este configurat.'};
 const q=encodeURIComponent(home+' '+away);
 const search=await sportmonksGet('/fixtures/search/'+q+'?per_page=50&include=participants;metadata',token);
 const day=String(date||'').slice(0,10);
 const fixtures=list(search.data);
 const fixture=fixtures.find(f=>{
  const parts=list(f.participants);
  const h=parts.find(p=>p.meta?.location==='home')?.name||'';
  const a=parts.find(p=>p.meta?.location==='away')?.name||'';
  return sameTeam(h,home)&&sameTeam(a,away)&&(!day||String(f.starting_at||'').slice(0,10)===day);
 })||fixtures.find(f=>{const n=clean(f.name);return n.includes(clean(home))&&n.includes(clean(away))&&(!day||String(f.starting_at||'').slice(0,10)===day);})||null;
 if(!fixture)return {available:false,reason:'Sportmonks nu a găsit fixture-ul în competițiile incluse în abonament.'};
 let predictions=[];
 try{const p=await sportmonksGet('/predictions/probabilities/fixtures/'+fixture.id+'?include=type;fixture',token);predictions=list(p.data);}catch(e){return {available:false,reason:'Fixture găsit, dar predicțiile Sportmonks nu sunt disponibile: '+e.message,fixtureId:fixture.id};}
 const predictable=fixture.metadata?.predictable;
 return {available:predictions.length>0,source:'Sportmonks',fixtureId:fixture.id,fixtureName:fixture.name,leagueId:fixture.league_id,predictable,predictions,reason:predictions.length?'':'Nu există probabilități pentru acest meci în abonamentul curent.'};
}
export async function analyzeFootballMatch({home,away,date,apiFootballKey,sportmonksToken}){
 const results=await Promise.allSettled([
  apiFootballAnalysis(home,away,date,apiFootballKey),
  sportmonksAnalysis(home,away,date,sportmonksToken)
 ]);
 return {
  apiFootball:results[0].status==='fulfilled'?results[0].value:{available:false,reason:results[0].reason?.message||'Eroare API-Football.'},
  sportmonks:results[1].status==='fulfilled'?results[1].value:{available:false,reason:results[1].reason?.message||'Eroare Sportmonks.'}
 };
}
export async function testSportmonksToken(token){
 const data=await sportmonksGet('/leagues?per_page=1',token);
 return 'Conexiune Sportmonks reușită. Acces la API confirmat.';
}
