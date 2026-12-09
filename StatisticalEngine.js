const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const poisson=(lambda,k)=>{let p=Math.exp(-lambda);for(let i=1;i<=k;i++)p*=lambda/i;return p;};
function marketMatrix(lambdaHome,lambdaAway,maxGoals=10){
 const h=Array.from({length:maxGoals+1},(_,i)=>poisson(lambdaHome,i));
 const a=Array.from({length:maxGoals+1},(_,i)=>poisson(lambdaAway,i));
 const rows=[];let total=0;
 for(let x=0;x<=maxGoals;x++)for(let y=0;y<=maxGoals;y++){const p=h[x]*a[y];rows.push({home:x,away:y,totalGoals:x+y,p});total+=p;}
 return rows.map(r=>({...r,p:r.p/total}));
}
function sum(rows,test){return rows.reduce((v,r)=>v+(test(r)?r.p:0),0);}
function buildMarkets(rows){
 const lines=[0.5,1.5,2.5,3.5,4.5,5.5];
 const totals={},underTotals={};
 for(const line of lines){const key=String(line).replace('.','_');totals['over'+key]=sum(rows,r=>r.totalGoals>line);underTotals['under'+key]=sum(rows,r=>r.totalGoals<line);}
 const ranges={};
 for(let lo=0;lo<=8;lo++)for(let hi=lo;hi<=8;hi++)if(hi-lo<=4)ranges[lo+'-'+hi]=sum(rows,r=>r.totalGoals>=lo&&r.totalGoals<=hi);
 const exactScores=rows.slice().sort((a,b)=>b.p-a.p).slice(0,8).map(r=>({score:r.home+'-'+r.away,probability:r.p}));
 return {
  homeWin:sum(rows,r=>r.home>r.away),draw:sum(rows,r=>r.home===r.away),awayWin:sum(rows,r=>r.home<r.away),
  doubleChance:{'1X':sum(rows,r=>r.home>=r.away),'X2':sum(rows,r=>r.home<=r.away),'12':sum(rows,r=>r.home!==r.away)},
  btts:sum(rows,r=>r.home>0&&r.away>0),bttsNo:sum(rows,r=>r.home===0||r.away===0),totals,underTotals,ranges,exactScores,
  teamGoals:{homeOver05:sum(rows,r=>r.home>=1),homeOver15:sum(rows,r=>r.home>=2),homeOver25:sum(rows,r=>r.home>=3),awayOver05:sum(rows,r=>r.away>=1),awayOver15:sum(rows,r=>r.away>=2),awayOver25:sum(rows,r=>r.away>=3)},
  exactTotalGoals:Object.fromEntries(Array.from({length:9},(_,i)=>[String(i),sum(rows,r=>r.totalGoals===i)]))
 };
}
function firstHalfModel(home,away){
 const hf=home?.firstHalf,af=away?.firstHalf;
 if(!hf||!af||hf.played<3||af.played<3||![hf.avgFor,hf.avgAgainst,af.avgFor,af.avgAgainst].every(Number.isFinite)){
  return {firstHalfAvailable:false,firstHalfReason:'Sunt necesare minimum 3 reprize cu scor la pauză verificat pentru fiecare echipă.'};
 }
 const expectedHome=clamp((hf.avgFor+af.avgAgainst)/2,0.05,2.5);
 const expectedAway=clamp((af.avgFor+hf.avgAgainst)/2,0.05,2.5);
 const expectedTotal=expectedHome+expectedAway;
 const over05=1-Math.exp(-expectedTotal);
 const confidence=Math.min(1,Math.min(hf.played,af.played)/10);
 const over15=clamp(1-Math.exp(-expectedTotal)*(1+expectedTotal),0,1);
 return {firstHalfAvailable:true,firstHalfExpectedHome:expectedHome,firstHalfExpectedAway:expectedAway,firstHalfExpectedTotal:expectedTotal,firstHalfOver05:clamp(over05,0,1),firstHalfUnder05:clamp(1-over05,0,1),firstHalfOver15:over15,firstHalfUnder15:1-over15,firstHalfSampleSize:hf.played+af.played,firstHalfHomeSample:hf.played,firstHalfAwaySample:af.played,firstHalfConfidence:confidence,firstHalfMethod:'Poisson · goluri la pauză din rezultate istorice verificate'};
}
export function buildStatisticalModel(api){
 if(!api?.available||!api.home||!api.away)return {available:false,reason:api?.reason||'Datele API-Football nu sunt disponibile.',firstHalfAvailable:false};
 const h=api.home,a=api.away;
 if((h.played||0)<5||(a.played||0)<5)return {available:false,reason:'Sunt necesare minimum 5 rezultate verificate pentru fiecare echipă.',firstHalfAvailable:false};
 const homeVenue=h.homeVenue?.played>=3?h.homeVenue:h;
 const awayVenue=a.awayVenue?.played>=3?a.awayVenue:a;
 const ha=Number(homeVenue.avgFor),hd=Number(homeVenue.avgAgainst),aa=Number(awayVenue.avgFor),ad=Number(awayVenue.avgAgainst);
 if(![ha,hd,aa,ad].every(Number.isFinite))return {available:false,reason:'Statisticile de goluri sunt incomplete.',firstHalfAvailable:false};
 const expectedHome=clamp((ha+ad)/2,0.15,4.5),expectedAway=clamp((aa+hd)/2,0.15,4.5);
 const distribution=marketMatrix(expectedHome,expectedAway,10),markets=buildMarkets(distribution);
 const confidence=Math.min(1,Math.min(homeVenue.played,awayVenue.played)/12);
 const confidenceIndex=Math.min(100,Math.round(20+Math.min(homeVenue.played,10)*2+Math.min(awayVenue.played,10)*2+Math.min((api.h2h||[]).length,5)*2+(api.injuries?.available?5:0)+(api.lineups?.available?5:0)));
 return {available:true,method:'Poisson · medii atac/apărare · avantaj teren propriu',confidenceIndex,expectedHome,expectedAway,expectedTotal:expectedHome+expectedAway,...markets,...firstHalfModel(h.homeVenue?.firstHalf?.played>=3?h.homeVenue:h, a.awayVenue?.firstHalf?.played>=3?a.awayVenue:a),distribution,confidence,confidenceLabel:confidence>=0.8?'eșantion bun':confidence>=0.5?'eșantion mediu':'eșantion redus',sampleSize:homeVenue.played+awayVenue.played,homeSample:homeVenue.played,awaySample:awayVenue.played,venueFallback:homeVenue===h||awayVenue===a,limitations:['Modelul estimează piețele de goluri și rezultat din scorurile istorice.','Estimarea primei reprize folosește exclusiv scorurile la pauză returnate de API-Football.','Nu estimează cornere, cartonașe, șuturi sau statistici de jucători fără seturi istorice specifice.','Modelul Poisson presupune independența golurilor echipelor.']};
}
const marketText=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9x-]+/g,' ').replace(/\s+/g,' ').trim();
const percentLine=x=>{const m=String(x??'').match(/(\d+(?:[.,]\d+)?)/);return m?Number(m[1].replace(',','.')):null;};
function poissonAtLeast(lambda,threshold){let p=0;for(let k=0;k<threshold;k++)p+=poisson(lambda,k);return clamp(1-p,0,1);}
export function probabilityForMarket(model,market,selection,homeTeam='',awayTeam=''){
 if(!model?.available)return null;
 const m=marketText(market),s=marketText(selection),both=m+' '+s;
 if(/first half|1st half|first period|prima repriza|totals first half/.test(both)){
  if(!model.firstHalfAvailable)return null;
  const line=percentLine(selection)??percentLine(market)??0.5;
  if(/under|sub/.test(s))return line===0.5?model.firstHalfUnder05:clamp(1-poissonAtLeast(model.firstHalfExpectedTotal,Math.floor(line)+1),0,1);
  if(/over|peste/.test(s))return line===0.5?model.firstHalfOver05:poissonAtLeast(model.firstHalfExpectedTotal,Math.floor(line)+1);
  return null;
 }
 if(/double chance|sansa dubla/.test(m)){
  if(/1x/.test(s))return model.doubleChance['1X'];
  if(/x2/.test(s))return model.doubleChance.X2;
  if(/12|no draw|fara egal/.test(s))return model.doubleChance['12'];
  return null;
 }
 if(/both teams|btts|ambele marcheaza|gg/.test(both))return /no|nu|fara/.test(s)?model.bttsNo:model.btts;
 if(/exact score|correct score|scor exact/.test(m)){
  const score=s.match(/(\d+)\s*[-:]\s*(\d+)/);
  if(!score)return null;
  return model.distribution?.find(x=>x.home===Number(score[1])&&x.away===Number(score[2]))?.p??null;
 }
 if(/goal range|goal interval|goals range|interval goluri|range/.test(m)||/^\d+\s*[-–]\s*\d+$/.test(s)){
  const range=(s+' '+m).match(/(\d+)\s*[-–]\s*(\d+)/);
  return range?model.ranges[Number(range[1])+'-'+Number(range[2])]??null:null;
 }
 if(/team total|team goals|goluri echipa/.test(m)){
  const line=percentLine(selection)??percentLine(m);
  const isHome=(m.includes(marketText(homeTeam))||/home|gazde/.test(m));
  const isAway=(m.includes(marketText(awayTeam))||/away|oaspeti/.test(m));
  if(!Number.isFinite(line)||line>2.5||(!isHome&&!isAway))return null;
  const key=(isHome?'home':'away')+(line<=0.5?'Over05':line<=1.5?'Over15':'Over25');
  const over=model.teamGoals[key];
  return /under|sub/.test(s)?1-over:over;
 }
 if(/moneyline|match result|1x2|winner|rezultat meci/.test(m)){
  if(/draw|tie|egal/.test(s))return model.draw;
  if(/home|gazde/.test(s)||marketText(homeTeam)&&s===marketText(homeTeam))return model.homeWin;
  if(/away|oaspeti/.test(s)||marketText(awayTeam)&&s===marketText(awayTeam))return model.awayWin;
  return null;
 }
 if(/total|goals|over|under|goluri/.test(m+' '+s)){
  const line=percentLine(selection)??percentLine(market);
  if(!Number.isFinite(line))return null;
  const key=String(line).replace('.','_');
  const over=model.totals['over'+key];
  const under=model.underTotals?.['under'+key]??model.totals['under'+key];
  if(/under|sub/.test(s))return under??(Number.isFinite(over)?1-over:null);
  if(/over|peste/.test(s))return over??null;
 }
 return null;
}
export function evaluateMarketValue(model,row,homeTeam='',awayTeam=''){
 const probability=probabilityForMarket(model,row.baseMarket||row.market,row.selection+(row.line!==''&&row.line!==undefined?' '+row.line:''),homeTeam,awayTeam);
 const odds=Number(row.odd);
 if(!Number.isFinite(probability)||!Number.isFinite(odds)||odds<=1)return null;
 const marketProbability=Number.isFinite(row.prob)?row.prob:1/odds;
 const edge=probability-marketProbability;
 const expectedReturn=probability*odds-1;
 return {probability,marketProbability,fairOdds:1/probability,edge,expectedReturn,label:edge>=0.05?'AVANTAJĂ MODEL ≥5 pp':edge>=0.02?'AVANTAJĂ MICĂ':'FĂRĂ AVANTAJ CLAR'};
}
