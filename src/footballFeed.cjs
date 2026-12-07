'use strict';

const RANGE_RE=/(?:^|[^0-9])(\d{1,2})\s*(?:[-–]|to|p[aă]n[aă]\s+la)\s*(\d{1,2})(?:[^0-9]|$)/i;
const ALIASES={
  'man utd':'manchester united','man united':'manchester united',
  'man city':'manchester city','spurs':'tottenham','tottenham hotspur':'tottenham',
  'barca':'barcelona','fc barcelona':'barcelona','psg':'paris saint germain',
  'inter':'inter milan','bayern':'bayern munich','atletico':'atletico madrid',
  'atleti':'atletico madrid','real sociedad':'real sociedad'
};
const STOP_WORDS=new Set(['fc','afc','cf','sc','fk','club','football','the']);

function normalizeTeamName(value){
  let s=String(value||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  s=s.replace(/&/g,' and ').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  if(ALIASES[s])return ALIASES[s];
  const tokens=s.split(' ').filter(x=>x&&!STOP_WORDS.has(x));
  s=tokens.join(' ');
  return ALIASES[s]||s;
}

function levenshtein(a,b){
  const prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    let diagonal=prev[0];prev[0]=i;
    for(let j=1;j<=b.length;j++){
      const old=prev[j];
      prev[j]=Math.min(prev[j]+1,prev[j-1]+1,diagonal+(a[i-1]===b[j-1]?0:1));
      diagonal=old;
    }
  }
  return prev[b.length];
}

function teamSimilarity(a,b){
  const x=normalizeTeamName(a),y=normalizeTeamName(b);
  if(!x||!y)return 0;
  if(x===y)return 1;
  const max=Math.max(x.length,y.length);
  const edit=max?1-levenshtein(x,y)/max:0;
  const xs=new Set(x.split(' ')),ys=new Set(y.split(' '));
  const overlap=[...xs].filter(t=>ys.has(t)).length;
  const jaccard=overlap/Math.max(1,new Set([...xs,...ys]).size);
  return Math.max(edit,jaccard);
}

function dayNumber(value){
  const d=new Date(value);
  return Number.isNaN(d.getTime())?null:Math.floor(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())/86400000);
}

function matchFixtureToEvent(event,fixtures){
  const teams=event?.teams||[];
  const home=teams.find(t=>t.is_home===true)?.name||teams.find(t=>t.is_away===false)?.name||event?.home_team||event?.home||'';
  const away=teams.find(t=>t.is_away===true)?.name||teams.find(t=>t.is_home===false)?.name||event?.away_team||event?.away||'';
  const eventDate=event?.event_date||event?.start_time||event?.event_start||event?.date||'';
  const eventDay=dayNumber(eventDate);
  let best=null,bestScore=0;
  for(const f of Array.isArray(fixtures)?fixtures:[]){
    const fixtureDay=dayNumber(f.date||f.fixture?.date||'');
    if(eventDay!==null&&fixtureDay!==null&&Math.abs(eventDay-fixtureDay)>1)continue;
    const h=teamSimilarity(home,f.home||f.teams?.home?.name);
    const a=teamSimilarity(away,f.away||f.teams?.away?.name);
    const score=h+a;
    if(h>=0.68&&a>=0.68&&score>bestScore){best={fixture:f,homeSimilarity:h,awaySimilarity:a};bestScore=score;}
  }
  return best;
}

function resultToken(value,home,away){
  const s=String(value||'').toLowerCase().trim();
  if(/^(x|draw|tie|egal|remiza)$/.test(s)||/\b(draw|tie)\b/.test(s))return 'X';
  if(/^(1|home)$/.test(s)||/\b(home|gazd)/.test(s))return '1';
  if(/^(2|away)$/.test(s)||/\b(away|oaspet)/.test(s))return '2';
  if(home&&teamSimilarity(s,home)>=0.72)return '1';
  if(away&&teamSimilarity(s,away)>=0.72)return '2';
  return null;
}

function getModelProbability({market,selection,line,period,model,home,away}={}){
  if(!model||typeof model!=='object')return null;
  const m=String(market||'').toLowerCase();
  const s=String(selection||'').toLowerCase();
  const context=m+' '+s+' '+String(period||'').toLowerCase();
  const isFirstHalf=/first half|1st half|half time|halftime|half-time|1st period/.test(context)&&!/half time\/full time|ht\/ft/.test(context);
  const isSecondHalf=/second half|2nd half|2nd period/.test(context);
  const periodModel=isFirstHalf?model.halfTime:isSecondHalf?model.secondHalf:model;
  const number=Number(String(line??'').replace(',','.').match(/\d+(?:\.\d+)?/)?.[0]||
    (s.match(/(?:over|under|peste|sub)\s*(\d+(?:[.,]\d+)?)/i)||[])[1]?.replace(',','.'));

  if(/half time\/full time|ht\/ft|half-time\/full-time/.test(m)){
    const parts=s.match(/(home|away|draw|tie|1|x|2)\s*[\/-]\s*(home|away|draw|tie|1|x|2)/i);
    if(parts){
      const ht=resultToken(parts[1],home,away),ft=resultToken(parts[2],home,away);
      return ht&&ft?model.halfFullTime?.[ht+'/'+ft]??null:null;
    }
    const compact=s.replace(/\s/g,'').toUpperCase();
    const compactMatch=compact.match(/^([1X2])\/([1X2])$/);
    return compactMatch?model.halfFullTime?.[compactMatch[1]+'/'+compactMatch[2]]??null:null;
  }

  if(/double chance/.test(m)){
    const code=s.replace(/[^1x2]/g,'').toUpperCase();
    const table=periodModel?.oneXTwo||model.doubleChance;
    if(code==='1X')return isFirstHalf||isSecondHalf?sum(table?.home,table?.draw):table?.['1X']??null;
    if(code==='12')return isFirstHalf||isSecondHalf?sum(table?.home,table?.away):table?.['12']??null;
    if(code==='X2')return isFirstHalf||isSecondHalf?sum(table?.draw,table?.away):table?.['X2']??null;
    if(/home.*draw|gazd.*egal/.test(s))return isFirstHalf||isSecondHalf?sum(table?.home,table?.draw):model.doubleChance?.['1X']??null;
    if(/draw.*away|egal.*oaspet/.test(s))return isFirstHalf||isSecondHalf?sum(table?.draw,table?.away):model.doubleChance?.['X2']??null;
    if(/home.*away|gazd.*oaspet/.test(s))return isFirstHalf||isSecondHalf?sum(table?.home,table?.away):model.doubleChance?.['12']??null;
    return null;
  }

  if(/1x2|match result|match winner|moneyline|winner|full.?time result|half.?time result|second.?half result/.test(m)){
    const token=resultToken(s,home,away);
    const table=periodModel?.oneXTwo||model.oneXTwo;
    return token==='1'?table?.home??null:token==='X'?table?.draw??null:token==='2'?table?.away??null:null;
  }

  if(/both teams|btts|gg/.test(m)){
    const table=periodModel?.btts||model.btts;
    if(/\b(no|nu)\b/.test(s))return table?.no??null;
    if(/\b(yes|da)\b/.test(s))return table?.yes??null;
    return null;
  }

  const range=s.match(RANGE_RE)||String(line||'').match(RANGE_RE);
  if(range&&(/range|interval|band|total goals/.test(m)||/goals/.test(s))){
    const key=Number(range[1])+'-'+Number(range[2]);
    return periodModel?.goalIntervals?.[key]??model.goalIntervals?.[key]??null;
  }

  if(/team total|team goals|home goals|away goals|goals scored/.test(m)){
    const side=/away|visitor|oaspet/.test(m+' '+s)?'away':'home';
    const distribution=side==='home'?periodModel?.homeGoals:periodModel?.awayGoals;
    if(!Number.isFinite(number)||!distribution)return null;
    const over=/over|peste/.test(s);
    const under=/under|sub/.test(s);
    if(!over&&!under)return null;
    return Object.entries(distribution).reduce((total,[goals,p])=>total+((over?Number(goals)>number:Number(goals)<number)?p:0),0);
  }

  if(/total|goals|over|under/.test(m+' '+s)&&Number.isFinite(number)){
    const table=periodModel?.totalGoals||model.totalGoals;
    const lineData=table?.[String(number)];
    if(!lineData)return null;
    if(/over|peste/.test(s))return lineData.over??null;
    if(/under|sub/.test(s))return lineData.under??null;
  }
  return null;
}

function parsePercent(value){
  const n=Number(String(value??'').replace('%','').trim());
  return Number.isFinite(n)&&n>=0&&n<=100?n/100:null;
}
function getApiFootballProbability({market,selection,apiFootballPrediction,home,away}={}){
  const m=String(market||'').toLowerCase(),s=String(selection||'').toLowerCase();
  const data=apiFootballPrediction?.predictions||apiFootballPrediction||{};
  const percent=data.percent||{};
  const h=parsePercent(percent.home),d=parsePercent(percent.draw),a=parsePercent(percent.away);
  if(h===null||d===null||a===null)return null;
  if(/double chance/.test(m)){
    if(/1x|home.*draw/.test(s))return h+d;
    if(/12|home.*away/.test(s))return h+a;
    if(/x2|draw.*away/.test(s))return d+a;
    return null;
  }
  if(/1x2|match result|match winner|moneyline|winner|full.?time result/.test(m)){
    const token=resultToken(s,home,away);
    return token==='1'?h:token==='X'?d:token==='2'?a:null;
  }
  return null;
}

function sum(a,b){return Number.isFinite(a)&&Number.isFinite(b)?a+b:null;}

module.exports={normalizeTeamName,teamSimilarity,matchFixtureToEvent,getModelProbability,getApiFootballProbability};
