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

module.exports={normalizeTeamName,teamSimilarity,matchFixtureToEvent};
