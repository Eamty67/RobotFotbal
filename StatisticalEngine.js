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
 return {firstHalfAvailable:true,firstHalfExpectedHome:expectedHome,firstHalfExpectedAway:expectedAway,firstHalfExpectedTotal:expectedTotal,firstHalfOver05:clamp(over05,0,1),firstHalfUnder05:clamp(1-over05,0,1),firstHalfSampleSize:hf.played+af.played,firstHalfHomeSample:hf.played,firstHalfAwaySample:af.played,firstHalfConfidence:confidence,firstHalfMethod:'Poisson · goluri la pauză din rezultate istorice verificate'};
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