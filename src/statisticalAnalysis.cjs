'use strict';

const ALIASES = Object.freeze({
  'man utd': 'manchester united', 'man united': 'manchester united',
  'man city': 'manchester city', 'spurs': 'tottenham',
  'barca': 'barcelona', 'psg': 'paris saint germain',
  'inter': 'inter milan', 'bayern': 'bayern munich'
});

function normalizeTeam(value) {
  let s = String(value || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return ALIASES[s] || s.split(' ').filter(x => x && !['fc','afc','cf','sc','fk','the'].includes(x)).join(' ');
}
function number(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function resultScore(r) {
  const hg = number(r.homeGoals ?? r.home_goals ?? r.goals?.home);
  const ag = number(r.awayGoals ?? r.away_goals ?? r.goals?.away);
  return hg === null || ag === null ? null : { hg, ag };
}
function dateValue(r) {
  const d = Date.parse(r.date || r.fixture?.date || '');
  return Number.isFinite(d) ? d : 0;
}
function summarize(matches, side, team) {
  let wins=0, draws=0, losses=0, scored=0, conceded=0, scoredIn=0, concededIn=0;
  const rows = matches.map(r => {
    const score = resultScore(r);
    if (!score) return null;
    const home = normalizeTeam(r.home || r.homeTeam || r.teams?.home?.name);
    const isHome = home === team;
    const gf = isHome ? score.hg : score.ag;
    const ga = isHome ? score.ag : score.hg;
    if (gf > ga) wins++; else if (gf === ga) draws++; else losses++;
    scored += gf; conceded += ga;
    if (gf > 0) scoredIn++;
    if (ga > 0) concededIn++;
    return { date:r.date || '', opponent:isHome ? (r.away || r.awayTeam || '') : (r.home || r.homeTeam || ''),
      result:gf>ga?'V':gf===ga?'E':'Î', goalsFor:gf, goalsAgainst:ga, score:score.hg+'-'+score.ag };
  }).filter(Boolean);
  const n=rows.length;
  return { played:n, wins, draws, losses, goalsFor:scored, goalsAgainst:conceded,
    goalsForAverage:n?round(scored/n):null, goalsAgainstAverage:n?round(conceded/n):null,
    scoredFrequency:n?round(scoredIn/n):null, concededFrequency:n?round(concededIn/n):null,
    matches:rows };
}
function round(n) { return Math.round(n*1000)/1000; }
function poisson(lambda, max=12) {
  if (!Number.isFinite(lambda) || lambda < 0) return null;
  const p = [Math.exp(-lambda)];
  for (let k=1;k<=max;k++) p[k]=p[k-1]*lambda/k;
  const total=p.reduce((a,b)=>a+b,0);
  return p.map(x=>x/total);
}
function analyzeMatch({home, away, results=[], matchDate=null}={}) {
  const h=normalizeTeam(home), a=normalizeTeam(away);
  if (!h || !a || h===a) return {available:false,reason:'Echipe invalide.'};
  const cutoff=matchDate ? Date.parse(matchDate) : Infinity;
  const valid=(Array.isArray(results)?results:[]).filter(r=>{
    const d=dateValue(r), score=resultScore(r);
    return score && (!Number.isFinite(cutoff) || !d || d<cutoff);
  }).sort((x,y)=>dateValue(y)-dateValue(x));
  const homeLast=valid.filter(r=>normalizeTeam(r.home||r.homeTeam||r.teams?.home?.name)===h).slice(0,5);
  const awayLast=valid.filter(r=>normalizeTeam(r.away||r.awayTeam||r.teams?.away?.name)===a).slice(0,5);
  const h2h=valid.filter(r=>{
    const rh=normalizeTeam(r.home||r.homeTeam||r.teams?.home?.name);
    const ra=normalizeTeam(r.away||r.awayTeam||r.teams?.away?.name);
    return (rh===h&&ra===a)||(rh===a&&ra===h);
  }).slice(0,5);
  const homeForm=summarize(homeLast,'home',h), awayForm=summarize(awayLast,'away',a);
  const h2hRows=h2h.map(r=>{const s=resultScore(r);return {date:r.date||'',home:r.home||'',away:r.away||'',score:s.hg+'-'+s.ag};});
  const enough=homeForm.played>=5 && awayForm.played>=5;
  let model=null;
  if(enough){
    const lambdaHome=Math.max(0.15,(homeForm.goalsForAverage+awayForm.goalsAgainstAverage)/2);
    const lambdaAway=Math.max(0.15,(awayForm.goalsForAverage+homeForm.goalsAgainstAverage)/2);
    const hp=poisson(lambdaHome), ap=poisson(lambdaAway);
    let homeWin=0,draw=0,awayWin=0,btts=0;
    const totalGoals=Array(13).fill(0);
    for(let i=0;i<hp.length;i++)for(let j=0;j<ap.length;j++){
      const p=hp[i]*ap[j]; if(i>j)homeWin+=p;else if(i===j)draw+=p;else awayWin+=p;
      if(i>0&&j>0)btts+=p;
      totalGoals[Math.min(12,i+j)]+=p;
    }
    model={method:'Poisson din ultimele 5 meciuri acasă/deplasare',lambdaHome:round(lambdaHome),lambdaAway:round(lambdaAway),
      oneXTwo:{home:round(homeWin),draw:round(draw),away:round(awayWin)},
      homeGoals:hp.map(round),awayGoals:ap.map(round),
      btts:{yes:round(btts),no:round(1-btts)},totalGoals:totalGoals.map(round),
      goalIntervals:{'1-3':round(totalGoals.slice(1,4).reduce((x,y)=>x+y,0)),
        '1-4':round(totalGoals.slice(1,5).reduce((x,y)=>x+y,0)),
        '1-5':round(totalGoals.slice(1,6).reduce((x,y)=>x+y,0)),
        '2-4':round(totalGoals.slice(2,5).reduce((x,y)=>x+y,0)),
        '2-5':round(totalGoals.slice(2,6).reduce((x,y)=>x+y,0)),
        '2-6':round(totalGoals.slice(2,7).reduce((x,y)=>x+y,0)),
        '3-5':round(totalGoals.slice(3,6).reduce((x,y)=>x+y,0)),
        '3-6':round(totalGoals.slice(3,7).reduce((x,y)=>x+y,0))}};
  }
  return {available:true,home,away,homeForm,awayForm,headToHead:h2hRows,
    dataCoverage:{homeMatches:homeForm.played,awayMatches:awayForm.played,requiredPerSide:5,
      complete:enough,confidence:enough?'medie':'date insuficiente',
      injuries:'indisponibile în feed-ul actual',suspensions:'indisponibile în feed-ul actual',
      playerForm:'indisponibilă în feed-ul actual',comparableOpponents:'datele de forță ale adversarilor nu sunt furnizate'},
    model,reason:enough?null:'Nu există minimum 5 rezultate valide acasă pentru gazde și 5 în deplasare pentru oaspeți. Procentele nu sunt afișate.'};
}
function estimateSelectionProbability(analysis, market, selection, line='') {
  const model=analysis?.model;
  if(!model)return null;
  const m=String(market||'').toLowerCase(),s=String(selection||'').toLowerCase();
  if(/double chance/.test(m)){
    if(/1x|home.*draw|gazd.*egal/.test(s))return round(model.oneXTwo.home+model.oneXTwo.draw);
    if(/12|home.*away|gazd.*oaspet/.test(s))return round(model.oneXTwo.home+model.oneXTwo.away);
    if(/x2|draw.*away|egal.*oaspet/.test(s))return round(model.oneXTwo.draw+model.oneXTwo.away);
  }
  if(/1x2|match result|match winner|moneyline|winner/.test(m)){
    if(/draw|tie|remiza|^x$/.test(s))return model.oneXTwo.draw;
    if(/away|visitor|oaspet/.test(s)||normalizeTeam(s)===normalizeTeam(analysis.away))return model.oneXTwo.away;
    if(/home|gazd/.test(s)||normalizeTeam(s)===normalizeTeam(analysis.home))return model.oneXTwo.home;
  }
  if(/both teams|btts|gg/.test(m))return /no|nu/.test(s)?model.btts.no:model.btts.yes;
  const range=(s+' '+String(line||'')).match(/(?:^|\D)(\d{1,2})\s*[-–]\s*(\d{1,2})(?:\D|$)/);
  if(range&&/range|interval|goal|total/.test(m+' '+s)){
    const lo=Number(range[1]),hi=Number(range[2]);
    return round(model.totalGoals.slice(lo,hi+1).reduce((x,y)=>x+y,0));
  }
  const totalLine=(s+' '+String(line||'')).match(/(over|under|peste|sub)\s*(\d+(?:[.,]\d+)?)/);
  if(totalLine&&/team total|team goals|home goals|away goals/.test(m)){
    const side=/away|visitor|oaspet/.test(m+' '+s)?'away':'home';
    const distribution=side==='home'?model.homeGoals:model.awayGoals;
    const n=Number(totalLine[2].replace(',','.'));
    return round(distribution.reduce((sum,p,g)=>sum+((/over|peste/.test(totalLine[1])?g>n:g<n)?p:0),0));
  }
  if(totalLine&&/goal|total|over|under/.test(m+' '+s)){
    const n=Number(totalLine[2].replace(',','.'));
    return round(model.totalGoals.reduce((sum,p,g)=>sum+((/over|peste/.test(totalLine[1])?g>n:g<n)?p:0),0));
  }
  return null;
}
module.exports={normalizeTeam,analyzeMatch,estimateSelectionProbability};
