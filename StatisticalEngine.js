const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function poisson(lambda,k){let p=Math.exp(-lambda);for(let i=1;i<=k;i++)p*=lambda/i;return p;}
export function buildStatisticalModel(api){
 if(!api?.available||!api.home||!api.away)return {available:false,reason:api?.reason||'Datele API-Football nu sunt disponibile.'};
 const h=api.home,a=api.away;
 if((h.played||0)<3||(a.played||0)<3)return {available:false,reason:'Sunt necesare minimum 3 rezultate jucate pentru fiecare echipă.'};
 const homeVenue=h.homeVenue?.played>=3?h.homeVenue:h;
 const awayVenue=a.awayVenue?.played>=3?a.awayVenue:a;
 const ha=Number(homeVenue.avgFor),hd=Number(homeVenue.avgAgainst),aa=Number(awayVenue.avgFor),ad=Number(awayVenue.avgAgainst);
 if(![ha,hd,aa,ad].every(Number.isFinite))return {available:false,reason:'Statisticile de goluri sunt incomplete.'};
 const expectedHome=clamp((ha+ad)/2,.15,4.2),expectedAway=clamp((aa+hd)/2,.15,4.2);
 const hp=Array.from({length:9},(_,i)=>poisson(expectedHome,i)),ap=Array.from({length:9},(_,i)=>poisson(expectedAway,i));
 let homeWin=0,draw=0,awayWin=0,btts=0,over25=0;const ranges={};
 for(let x=0;x<9;x++)for(let y=0;y<9;y++){const p=hp[x]*ap[y],sum=x+y;if(x>y)homeWin+=p;else if(x===y)draw+=p;else awayWin+=p;if(x&&y)btts+=p;if(sum>=3)over25+=p;for(const key of ['1-3','1-4','1-5','2-4','2-6','3-5','3-6']){const [lo,hi]=key.split('-').map(Number);if(sum>=lo&&sum<=hi)ranges[key]=(ranges[key]||0)+p;}}
 return {available:true,method:'Poisson cu avantaj teren propriu',expectedHome,expectedAway,homeWin,draw,awayWin,btts,over25,ranges,sampleSize:homeVenue.played+awayVenue.played,homeSample:homeVenue.played,awaySample:awayVenue.played,venueFallback:homeVenue===h||awayVenue===a};
}
