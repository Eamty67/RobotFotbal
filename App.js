import React, {useEffect, useMemo, useState, useRef} from 'react';
import {SafeAreaView, ScrollView, View, Text, TextInput, Pressable, ActivityIndicator, Alert, StyleSheet, Linking, AppState} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Speech from 'expo-speech';
import {ExpoSpeechRecognitionModule,useSpeechRecognitionEvent} from 'expo-speech-recognition';
const {isForbiddenMarket,isIntervalMarket,isAllowedGoalInterval,isHighOverUnder,isEligibleMarket,isCoreFallbackMarket}=require('./src/marketRules.cjs');
const {matchFixtureToEvent,getModelProbability,getApiFootballProbability,normalizeTeamName,teamSimilarity}=require('./src/footballFeed.cjs');
const {scoreInfo,settlePick}=require('./src/settlement.cjs');

const BASE='https://therundown.io/api/v2';
const FOOTBALL_FEED_URL='https://raw.githubusercontent.com/Eamty67/RobotFotbal/rebuild/AI-Hub-intelligence-2026-12-07/data/football-data.json';
const BOOKS='19,22,23';
const TICKET_TARGETS=[{min:50,max:100000},{min:50,max:100},{min:40,max:100000},{min:40,max:100000}];
const MIN_ODD=1.10;
const MAX_ODD=1.50;
const MAX_LEGS=30;
const MAX_MATCH_APPEARANCES=2;
const EUROPE_TOP_LEAGUES=[
 /\b(epl|english premier league)\b|england.*(premier league|epl)/,
 /\b(la liga|laliga|esp1)\b|spain.*(la liga|primera division)/,
 /\b(bundesliga|ger1)\b|germany.*bundesliga/,
 /\b(serie a|ita1)\b|italy.*serie a/,
 /\b(ligue 1|fra1)\b|france.*ligue 1/,
 /\beredivisie\b|netherlands.*eredivisie/,
 /\b(primeira liga|liga portugal)\b|portugal.*(primeira liga|liga portugal)/,
 /\b(scottish premiership)\b|scotland.*premiership/,
 /\b(super lig|super league)\b|turkey.*(super lig|super league)/,
 /\b(jupiler pro league|pro league)\b|belgium.*(pro league|jupiler)/,
 /\baustria.*bundesliga\b/,
 /\bswiss super league\b|switzerland.*super league/,
 /\b(greek super league)\b|greece.*super league/,
 /\b(hnl|1 hnl|croatian first league)\b|croatia.*(hnl|first league)/,
 /\b(chance liga|czech first league|1 liga)\b|czech.*(first league|chance liga)/,
 /\bekstraklasa\b|poland.*ekstraklasa/,
 /\b(romanian superliga|superliga|liga i)\b|romania.*(superliga|liga i|liga 1)/,
 /\b(danish superliga)\b|denmark.*superliga/,
 /\ballsvenskan\b|sweden.*allsvenskan/,
 /\beliteserien\b|norway.*eliteserien/,
 /\bveikkausliiga\b|finland.*veikkausliiga/,
 /\b(irish premier division)\b|ireland.*premier division/,
 /\bukrainian premier league\b|ukraine.*premier league/,
 /\bserbian superliga\b|serbia.*superliga/,
 /\b(parva liga|bulgarian first league)\b|bulgaria.*(first league|parva liga)/,
 /\bprva liga\b|slovenia.*prva liga/,
 /\b(super liga|nik[eé] liga)\b|slovakia.*(super liga|nik[eé] liga)/,
 /\b(nb i|nemzeti bajnoksag i)\b|hungary.*(nb i|nemzeti bajnoksag i)/,
 /\b(cyprus first division)\b|cyprus.*first division/,
 /\b(besta deild)\b|iceland.*(besta deild|premier league)/,
 /\bcymru premier\b|wales.*cymru premier/,
 /\bnorthern ireland.*premiership\b/
];
const EUROPE_NATIONAL_COMPETITIONS=[/uefa.*(champions league|europa league|conference league|nations league|euro|european championship|european qualifiers|euro qualification)/,/\b(ucl|uel|uecl)\b/,/international.*(europe|uefa).*national/];
const NON_EUROPE_WORDS=['mls','major league soccer','liga mx','jpn1','j league','a league','australia','k league','south korea','saudi','brasileirao','brazil','libertadores','sudamericana','concacaf','africa cup','caf','world cup','fifa club world cup'];
function sportLabel(s){return [s.sport_name,s.name,s.label,s.description,s.league_name,s.competition_name,s.sport,s.abbreviation,s.short_name,s.slug].filter(Boolean).join(' ').toLowerCase().replace(/[_–—]/g,' ').replace(/\s+/g,' ').trim();}
function datesForSport(response,sid){const roots=[response?.data,response?.sports,response];for(const root of roots){let node=Array.isArray(root)?root.find(x=>String(x.sport_id??x.id)===String(sid)):root?.[String(sid)];if(node===undefined||node===null)continue;const dates=node?.dates??node?.available_dates??node;if(Array.isArray(dates))return dates;if(dates&&typeof dates==='object')return Object.entries(dates).map(([date,value])=>value&&typeof value==='object'?({...value,date:value.date??date}):date);}return [];}
function responseList(response,key){const direct=response?.[key]??response?.data?.[key]??response?.data??response;if(Array.isArray(direct))return direct;if(direct&&typeof direct==='object')return Object.entries(direct).map(([id,value])=>value&&typeof value==='object'?(key==='markets'||key==='market_types'?({...value,market_id:value.market_id??value.id??id}):({...value,id:value.id??id})):null).filter(Boolean);return [];}
function extractEvents(response){
 const seen=new Set(),out=[];
 const visit=(node,depth=0)=>{
  if(!node||depth>5)return;
  if(Array.isArray(node)){for(const x of node)visit(x,depth+1);return;}
  if(typeof node!=='object')return;
  const looksLikeEvent=(node.event_id!==undefined||node.id!==undefined)&&(node.teams||node.home_team||node.away_team||node.event_date||node.start_time);
  if(looksLikeEvent){const id=String(node.event_id??node.id);if(!seen.has(id)){seen.add(id);out.push(node);}return;}
  for(const k of ['events','data','results','response','items','matches'])if(node[k]!==undefined)visit(node[k],depth+1);
 };
 visit(response);
 return out;
}
const EUROPE_COUNTRIES=['england','scotland','wales','northern ireland','ireland','france','spain','germany','italy','portugal','netherlands','belgium','turkey','austria','switzerland','greece','croatia','czech','poland','denmark','sweden','norway','finland','ukraine','serbia','bulgaria','slovenia','slovakia','hungary','romania','cyprus','iceland','luxembourg','malta','estonia','latvia','lithuania','bosnia','herzegovina','montenegro','albania','north macedonia','kosovo','moldova','georgia','armenia','azerbaijan','faroe'];
function isEuropeFootballSport(s){
 const n=sportLabel(s);
 if(!n||NON_EUROPE_WORDS.some(w=>n.includes(w)))return false;
 if(EUROPE_TOP_LEAGUES.some(rx=>rx.test(n))||EUROPE_NATIONAL_COMPETITIONS.some(rx=>rx.test(n)))return true;
 const soccer=/(soccer|football|futbol)/i.test(n);
 const country=EUROPE_COUNTRIES.some(x=>new RegExp('(^|[^a-z])'+x.replace(/ /g,'\\s+')+'([^a-z]|$)','i').test(n));
 return soccer&&country;
}
const norm=x=>String(x||'').toLowerCase();
const STORE_TICKETS='saved_tickets_v2',STORE_MATCHES='saved_matches_v2',STORE_API_COOLDOWN='api_cooldown_until_v1',STORE_MANUAL_TICKETS='manual_tickets_v1';
const STORE_DAILY_SCAN='daily_scan_cache_v1',STORE_DAILY_CATALOG='daily_catalog_cache_v1',STORE_FOOTBALL_FEED='football_feed_cache_v1';
const localDayKey=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const API_MIN_INTERVAL=1300; // Free tier: max 1 request/sec; throttling is enforced in request().
let lastApiRequestAt=0;
function eventTime(e){const v=e.event_date||e.start_time||e.event_start||e.date||'';if(!v)return '';if(typeof v==='number'||/^\d{10,13}$/.test(String(v))){const x=Number(v);return new Date(x<1e12?x*1000:x).toISOString();}return String(v);}
function ticketExpiryTime(ticket){
 const dates=arr(ticket?.legs).map(p=>p?.when||p?.event_date||p?.start_time||'').filter(Boolean).map(v=>{
  const n=typeof v==='number'||/^\d{10,13}$/.test(String(v))?Number(v):NaN;
  const d=Number.isFinite(n)?new Date(n<1e12?n*1000:n):new Date(v);
  return Number.isNaN(d.getTime())?null:d.getTime();
 }).filter(v=>v!==null);
 return dates.length?Math.max(...dates)+48*60*60*1000:null;
}
function isTicketExpired(ticket,now=Date.now()){const expiry=ticketExpiryTime(ticket);return expiry!==null&&now>=expiry;}
function isAllowedSavedPick(p){return !isForbiddenMarket(p?.market,p?.selection,p?.marketId)&&isAllowedGoalInterval(p?.selection,p?.line??'',p?.market)&&!isHighOverUnder(p?.selection,p?.line??'',p?.market);}
function cleanTicketMarkets(ticket){return {...ticket,legs:arr(ticket?.legs).filter(isAllowedSavedPick)};}
function cleanExpiredTickets(list){const now=Date.now();return arr(list).map(cleanTicketMarkets).filter(t=>arr(t.legs).length>0&&!isTicketExpired(t,now));}
function cleanExpiredManualTickets(list){const now=Date.now();return [0,1].map(i=>{const legs=arr(list?.[i]).filter(isAllowedSavedPick);return isTicketExpired({legs},now)?[]:legs;});}
function pruneMatches(matches,tickets){return [...new Map(arr(matches).filter(e=>e&&eventMarketRows(e,{includeAll:true,allowAnyOdds:true}).length>0).map(e=>[String(e.event_id??e.id),e])).values()];}
function marketCategory(market){const n=norm(market);if(/double chance/.test(n))return 'ȘANSE DUBLE';if(/both teams|btts|gg/.test(n))return 'AMBELE ECHIPE MARCHEAZĂ';if(/half|halftime|half-time|first period|second period|1st half|2nd half/.test(n))return 'REPRIZE';if(/total|goal|over|under|range|interval|team total/.test(n))return 'TOTALURI ȘI INTERVALE DE GOLURI';if(/moneyline|winner|1x2|match result/.test(n))return 'REZULTAT MECI';return 'ALTE PIEȚE';}
function eventMarketStats(e){const rows=eventMarketRows(e);return {marketCount:new Set(rows.map(r=>r.market)).size,selectionCount:rows.length};}
function expectedOutcomes(market){const n=norm(market);if(/double chance/.test(n))return null;if(/1x2|match result|three way|3-way|moneyline|winner|half.?time result|halftime result|full.?time result|first half result|second half result/.test(n))return 3;if(/both teams|btts|gg/.test(n))return 2;if(/total|over.?under|team total|over 2\.5|3\+|three or more/.test(n))return 2;return null;}
function bookmakerName(id){const names={'19':'DraftKings','22':'BetMGM','23':'FanDuel'};return names[String(id)]||('Bookmaker '+String(id||'necunoscut'));}
function pct(p,digits=2){return Number.isFinite(Number(p))?(Number(p)*100).toFixed(digits)+'%':'indisponibilă';}
function eventTeams(e){const ts=listify(e?.teams);return {home:ts.find(t=>t.is_home===true)?.name||ts.find(t=>t.is_away===false)?.name||e?.home_team||e?.home||'Gazde',away:ts.find(t=>t.is_away===true)?.name||ts.find(t=>t.is_home===false)?.name||e?.away_team||e?.away||'Oaspeți'};}
function eventMarketRows(ev,options={}){
 const includeAll=options.includeAll===true,allowAnyOdds=options.allowAnyOdds!==false;
 const result=[],teams=eventTeams(ev),model=ev?.matchIntelligence?.model,apiFootballPrediction=ev?.matchIntelligence?.apiFootballPrediction;
 for(const m of listify(ev?.markets)){
  const market=marketName(m);
  if(isForbiddenMarket(market,'',m.market_id??m.id))continue;
  if(!includeAll&&!eligible({name:market}))continue;
  const period=String(m.period_name||m.period||'').trim();
  const displayMarket=period&&!norm(market).includes(norm(period))?market+' · '+period:market;
  const groups=new Map();
  for(const p of arr(m.participants)){
   const outcome=p.name||p.participant_name||p.type||p.designation||'Selecție';
   const participantLines=listify(p.lines);const lines=participantLines.length?participantLines:[p];
   for(const ln of lines){
    const line=ln.value??ln.line??p.line??p.value??m.line??'';
    if(isForbiddenMarket(market,outcome,m.market_id??m.id)||!isAllowedGoalInterval(outcome,line,market)||isHighOverUnder(outcome,line,market))continue;
    const prices=ln.prices??p.prices;
    let priceRows=[];
    if(Array.isArray(prices))priceRows=prices;
    else if(prices&&typeof prices==='object')priceRows=Object.entries(prices).map(([affiliate_id,v])=>typeof v==='object'?({...v,affiliate_id}):({price:v,affiliate_id}));
    else priceRows=[ln.price!==undefined?ln:p];
    for(const pr of priceRows){
     const odd=dec(pr.price??pr.odds??pr.decimal_odds);
     // Afișează și permite selectarea numai cotelor din intervalul cerut.
     // Elimină liniile Over/Under absurde (10.5 și mai mult).
     if(!odd||(!allowAnyOdds&&(odd<MIN_ODD||odd>MAX_ODD)))continue;
     const book=String(pr.affiliate_id??pr.affiliate??pr.bookmaker_id??'necunoscut');
     const key=period+'|'+String(line)+'|'+book;
     if(!groups.has(key))groups.set(key,{line,period,book,rows:[]});
     groups.get(key).rows.push({outcome,odd});
    }
   }
  }
  for(const g of groups.values()){
   const uniqueRows=[...new Map(g.rows.map(x=>[String(x.outcome).trim().toLowerCase(),x])).values()];
   const expected=expectedOutcomes(market);
   const complete=expected!==null&&uniqueRows.length===expected&&!isIntervalMarket(market,'',g.line)&&!/double chance/i.test(market);
   const inv=uniqueRows.reduce((sum,x)=>sum+1/x.odd,0);
   for(const row of uniqueRows){const modelProb=getModelProbability({market,selection:row.outcome,line:g.line,period:g.period,model,home:teams.home,away:teams.away});const apiFootballProb=getApiFootballProbability({market,selection:row.outcome,apiFootballPrediction,home:teams.home,away:teams.away});result.push({market:displayMarket,baseMarket:market,marketId:m.market_id??m.id,period:g.period,line:g.line,book:g.book,selection:row.outcome,odd:row.odd,prob:complete?(1/row.odd)/inv:null,modelProb,apiFootballProb,modelVersion:model?.modelVersion||null,modelCalibration:model?.modelCalibration||null});}
  }
 }
 return result;
}
function ticketState(t){const s=arr(t.legs).map(p=>p.state||'pending');if(s.includes('lost'))return 'lost';if(s.length&&s.every(x=>x==='won'||x==='void'))return s.includes('won')?'won':'void';return 'pending';}

const arr=x=>Array.isArray(x)?x:[];
const listify=x=>Array.isArray(x)?x:(x&&typeof x==='object'?Object.values(x):[]);
const fmtDate=d=>d.toISOString().slice(0,10);
function marketName(m){return m.name||m.market_name||m.description||m.label||('Market '+(m.market_id??m.id??'?'));}
function eligible(m){return isEligibleMarket(marketName(m),m?.market_id??m?.id);}
function dec(price){if(price===null||price===undefined)return null;const p=Number(price);if(!Number.isFinite(p)||p===0||p===0.0001)return null;if(Math.abs(p)>=100)return p>0?1+p/100:1+100/Math.abs(p);if(p>1)return p;return p>0?1+100/p:null;}
function collectPicks(events){
 const out=[];
 for(const ev of arr(events)){
  const teams=listify(ev.teams);
  const home=teams.find(t=>t.is_home===true)?.name||teams.find(t=>t.is_away===false)?.name||ev.home_team||ev.home||'Gazde';
  const away=teams.find(t=>t.is_away===true)?.name||teams.find(t=>t.is_home===false)?.name||ev.away_team||ev.away||'Oaspeți';
  for(const m of listify(ev.markets)){
   const mid=m.market_id??m.id,mname=marketName(m);
   if(isForbiddenMarket(mname,'',mid)||!eligible({name:mname}))continue;
   const period=String(m.period_name||m.period||'').trim();
   const displayMarket=period&&!norm(mname).includes(norm(period))?mname+' · '+period:mname;
   const groups=new Map();
   for(const p of arr(m.participants)){
    const outcome=p.name||p.participant_name||p.type||p.designation||'Selecție';
    const participantLines=listify(p.lines);const lines=participantLines.length?participantLines:[p];
    for(const ln of lines){
     const line=ln.value??ln.line??p.line??p.value??m.line??'';
     if(isForbiddenMarket(mname,outcome,mid)||!isAllowedGoalInterval(outcome,line,mname)||isHighOverUnder(outcome,line,mname))continue;
     const key=period+'|'+String(line);
     if(!groups.has(key))groups.set(key,[]);
     const prices=ln.prices??p.prices;
     let priceRows=[];
     if(Array.isArray(prices))priceRows=prices;
     else if(prices&&typeof prices==='object')priceRows=Object.entries(prices).map(([affiliate_id,v])=>typeof v==='object'?({...v,affiliate_id}):({price:v,affiliate_id}));
     else priceRows=[ln.price!==undefined?ln:p];
     for(const pr of priceRows){
      const odd=dec(pr.price??pr.odds??pr.decimal_odds);
      // Aceleași filtre sunt aplicate analizei automate și listei de meciuri.
      if(!odd||odd<MIN_ODD||odd>MAX_ODD||isHighOverUnder(outcome,line,mname))continue;
      groups.get(key).push({outcome,line,odd,book:pr.affiliate_id??pr.affiliate??pr.bookmaker_id});
     }
    }
   }
   for(const [,rows] of groups){
    const byBook=new Map();
    for(const row of rows){const k=String(row.book??'unknown');if(!byBook.has(k))byBook.set(k,[]);byBook.get(k).push(row);}
    for(const [,same] of byBook){
     const uniqueSame=[...new Map(same.map(x=>[String(x.outcome).trim().toLowerCase(),x])).values()];
     const expected=expectedOutcomes(mname);
     const canNormalize=expected!==null&&uniqueSame.length===expected&&!isIntervalMarket(mname,'',uniqueSame[0]?.line)&&!/double chance/i.test(mname);
     const inv=canNormalize?uniqueSame.reduce((s,x)=>s+1/x.odd,0):0;
     for(const row of uniqueSame){
      const prob=canNormalize?(1/row.odd)/inv:1/row.odd;
      const modelProb=getModelProbability({market:mname,selection:row.outcome,line:row.line,period,model:ev?.matchIntelligence?.model,home,away});
      const apiFootballProb=getApiFootballProbability({market:mname,selection:row.outcome,apiFootballPrediction:ev?.matchIntelligence?.apiFootballPrediction,home,away});
      out.push({eventId:ev.event_id??ev.id,match:home+' – '+away,selection:row.outcome+(row.line!==''?' '+row.line:''),odd:row.odd,prob,marketProb:prob,modelProb,apiFootballProb,modelVersion:ev?.matchIntelligence?.model?.modelVersion||null,modelCalibration:ev?.matchIntelligence?.model?.modelCalibration||null,modelMethod:modelProb!==null?'Poisson-Dixon-Coles':null,modelEdge:modelProb!==null?modelProb-prob:null,probMethod:canNormalize?'no-vig':'implied',when:eventTime(ev),marketId:mid,market:displayMarket,period,book:row.book,footballFixtureId:ev?.footballFixtureId??null});
     }
    }
   }
  }
 }
 return out;
}
function enrichEventsWithFeed(events,feed){
 const fixtures=arr(feed?.fixtures),intelligence=feed?.matchIntelligence||{};
 return arr(events).map(ev=>{
  const found=matchFixtureToEvent(ev,fixtures);
  if(!found)return ev;
  const f=found.fixture;
  const key=String(f.date||'').slice(0,10)+'|'+String(f.home||f.teams?.home?.name||'')+'|'+String(f.away||f.teams?.away?.name||'');
  const intel=intelligence[key]||null;
  return {...ev,footballFixtureId:f.fixtureId??f.id??null,footballLeagueId:f.leagueId??null,
   footballSeason:f.season??null,footballHomeTeamId:f.homeTeamId??f.teams?.home?.id??null,
   footballAwayTeamId:f.awayTeamId??f.teams?.away?.id??null,feedMatch:f,
   feedMatchConfidence:{home:found.homeSimilarity,away:found.awaySimilarity},matchIntelligence:intel};
 });
}
function mergeApiFootballFixture(old,row){
 const fx=row?.fixture||{},status=fx.status||{},goals=row?.goals||{},score=row?.score||{};
 const half=score.halftime||{},full=score.fulltime||{};
 const statusText=status.long||status.short||old?.event_status||old?.status||'';
 const oldScore=old?.score||{};
 const home=fx.teams?.home,away=fx.teams?.away;
 return {...(old||{}),event_status:statusText,status:statusText,apiFootballStatus:status.short||'',
  event_date:fx.date||old?.event_date,
  score:{...oldScore,score_home:goals.home??full.home??oldScore.score_home,
    score_away:goals.away??full.away??oldScore.score_away,
    halftime:{home:half.home??oldScore.halftime?.home,away:half.away??oldScore.halftime?.away},
    fulltime:{home:full.home??goals.home??oldScore.fulltime?.home,away:full.away??goals.away??oldScore.fulltime?.away}},
  score_home:goals.home??full.home??old?.score_home,
  score_away:goals.away??full.away??old?.score_away,
  teams:arr(old?.teams).length?old.teams:[{name:home?.name||'Gazde',is_home:true},{name:away?.name||'Oaspeți',is_away:true}]
 };
}
function mergeApiFootballStatistics(old,rows){
 const records=arr(rows);
 const eventTeamsList=arr(old?.teams);
 const homeName=eventTeamsList.find(t=>t.is_home===true)?.name||old?.home_team||'';
 const awayName=eventTeamsList.find(t=>t.is_away===true)?.name||old?.away_team||'';
 const parsed=records.map(record=>{
  const values={};
  for(const item of arr(record.statistics)){
   const key=norm(item.type).replace(/[^a-z]/g,'');
   const value=item.value===null||item.value===undefined?null:Number(String(item.value).replace('%',''));
   values[key]=Number.isFinite(value)?value:null;
  }
  return {name:record.team?.name||'',values};
 });
 const pick=name=>parsed.find(x=>normalizeTeamName(x.name)===normalizeTeamName(name))||null;
 const toStats=record=>{
  const v=record?.values||{};
  return {corners:v.cornerkicks??null,yellowCards:v.yellowcards??null,redCards:v.redcards??null,
   offsides:v.offsides??null,saves:v.goalkeepersaves??null,shotsOnTarget:v.shotsongoal??null,
   shots:v.totalshots??null,fouls:v.fouls??null};
 };
 const home=pick(homeName)||parsed[0]||null,away=pick(awayName)||parsed[1]||null;
 return {...(old||{}),apiStats:{home:toStats(home),away:toStats(away),updatedAt:new Date().toISOString()}};
}
function mergeApiFootballPlayers(old,rows){
 const players={};
 for(const team of arr(rows)){
  for(const entry of arr(team.players)){
   const player=entry.player||{},stats=arr(entry.statistics)[0]||{},goals=stats.goals||{},shots=stats.shots||{},cards=stats.cards||{};
   if(!player.name)continue;
   players[normalizeTeamName(player.name)]={name:player.name,goals:Number(goals.total??0),assists:Number(goals.assists??0),
    shots:Number(shots.total??0),shotsOnTarget:Number(shots.on??0),yellowCards:Number(cards.yellow??0),
    redCards:Number(cards.red??0),minutes:Number(stats.games?.minutes??0)};
  }
 }
 return {...(old||{}),apiPlayerStats:players};
}
function buildTickets(picks){
 const unique=[...new Map(arr(picks)
  .filter(p=>Number.isFinite(Number(p.odd))&&p.odd>=MIN_ODD&&p.odd<=MAX_ODD&&Number.isFinite(Number(p.prob))&&p.prob>0&&p.prob<1&&p.eventId!==undefined&&p.eventId!==null)
  .map(p=>[String(p.eventId)+'|'+String(p.marketId)+'|'+String(p.period||'')+'|'+String(p.selection)+'|'+String(p.book),p])).values()];
 const byEvent=new Map();
 for(const p of unique){
  const id=String(p.eventId);
  if(!byEvent.has(id))byEvent.set(id,[]);
  byEvent.get(id).push(p);
 }
 const appearances=new Map(),tickets=[],signatures=new Set();
 const beamWidth=5000,bucketWidth=0.035;
 for(let ticketNo=1;ticketNo<=TICKET_TARGETS.length;ticketNo++){
  const target=TICKET_TARGETS[ticketNo-1],logTarget=Math.log(target.min),logMax=Math.log(target.max);
  const eventOptions=[];
  for(const [id,options] of byEvent){
   if((appearances.get(id)||0)>=MAX_MATCH_APPEARANCES)continue;
   const ranked=[...options].sort((a,b)=>{
    const ea=-Math.log(a.prob)/Math.log(a.odd),eb=-Math.log(b.prob)/Math.log(b.odd);
    return ea-eb||b.prob-a.prob;
   });
   if(ranked.length)eventOptions.push(ranked.slice(0,6));
  }
  eventOptions.sort((a,b)=>Math.max(...b.map(x=>x.odd))-Math.max(...a.map(x=>x.odd)));
  let beam=[{lo:0,lp:0,legs:[]}];
  for(const options of eventOptions){
   const expanded=beam.slice();
   for(const state of beam){
    if(state.legs.length>=MAX_LEGS||state.lo>=logTarget)continue;
    for(const p of options){
     const lo=state.lo+Math.log(p.odd);
     if(lo>logMax)continue;
     expanded.push({lo,lp:state.lp+Math.log(p.prob),legs:state.legs.concat(p)});
    }
   }
   const buckets=new Map();
   for(const state of expanded){
    const key=state.legs.length+'|'+Math.floor(state.lo/bucketWidth);
    const group=buckets.get(key)||[];
    group.push(state);
    group.sort((a,b)=>b.lp-a.lp);
    if(group.length>2)group.length=2;
    buckets.set(key,group);
   }
   beam=[...buckets.values()].flat().sort((a,b)=>b.lp-a.lp).slice(0,beamWidth);
   if(!beam.length)break;
  }
  const solutions=beam.filter(s=>s.legs.length>0&&s.legs.length<=MAX_LEGS&&s.lo>=logTarget&&s.lo<=logMax);
  solutions.sort((a,b)=>b.lp-a.lp);
  let chosen=null;
  for(const s of solutions){
   const signature=s.legs.map(p=>String(p.eventId)+'|'+p.marketId+'|'+p.selection+'|'+p.book).sort().join('||');
   if(!signatures.has(signature)){chosen={...s,signature};break;}
  }
  if(!chosen)continue;
  signatures.add(chosen.signature);
  const total=Math.exp(chosen.lo),chance=Math.exp(chosen.lp);
  for(const p of chosen.legs){const id=String(p.eventId);appearances.set(id,(appearances.get(id)||0)+1);}
  tickets.push({id:ticketNo,legs:chosen.legs,total,chance,algorithmVersion:3});
 }
 return tickets;
}
function ticketProbability(t){return Number.isFinite(t.chance)?t.chance:arr(t.legs).reduce((v,p)=>v*(Number(p.prob)||0),1);}
function ticketSignature(t){return arr(t.legs).map(p=>String(p.eventId)+'|'+String(p.marketId)+'|'+String(p.selection)+'|'+String(p.book)).sort().join('||');}
function mergeTicketsUnique(list){const map=new Map();for(const t of arr(list)){const k=ticketSignature(t);if(!map.has(k))map.set(k,t);}return cleanExpiredTickets([...map.values()]);}
export default function App(){
 const [key,setKey]=useState(''),[saved,setSaved]=useState(false),[mateiKey,setMateiKey]=useState(''),[mateiKeySaved,setMateiKeySaved]=useState(false),[mateiMessages,setMateiMessages]=useState([{role:'model',text:'Salut! Eu sunt Matei, asistentul AI HUB FOTBAL. Întreabă-mă despre meciuri, echipe, statistici sau despre aplicație.'}]),[mateiInput,setMateiInput]=useState(''),[mateiListening,setMateiListening]=useState(false),[mateiThinking,setMateiThinking]=useState(false),[mateiVoiceStatus,setMateiVoiceStatus]=useState('Apasă microfonul și vorbește cu mine în română.'),[footballKey,setFootballKey]=useState(''),[footballSaved,setFootballSaved]=useState(false),[footballStatus,setFootballStatus]=useState('Cheia API-Football nu este configurată.'),[footballFeed,setFootballFeed]=useState(null),[footballFeedStatus,setFootballFeedStatus]=useState('Feed-ul statistic nu este încărcat.'),[busy,setBusy]=useState(false),[status,setStatus]=useState('Introdu cheia TheRundown API v2 pentru a începe.'),[sports,setSports]=useState([]),[markets,setMarkets]=useState([]),[events,setEvents]=useState([]),[tickets,setTickets]=useState([]),[history,setHistory]=useState([]),[tab,setTab]=useState('hub'),[catalogCount,setCatalogCount]=useState(0),[eligibleCount,setEligibleCount]=useState(0),[lastUpdate,setLastUpdate]=useState(''),[progress,setProgress]=useState(''),[savedTickets,setSavedTickets]=useState([]),[savedMatches,setSavedMatches]=useState([]),[selectedEventId,setSelectedEventId]=useState(null),[manualTickets,setManualTickets]=useState([[],[]]),[manualMatchQuery,setManualMatchQuery]=useState(''),[manualMatchDate,setManualMatchDate]=useState(localDayKey()),[manualCalcMatches,setManualCalcMatches]=useState([]),[showMarketCatalog,setShowMarketCatalog]=useState(false),[manualCalcSelectedId,setManualCalcSelectedId]=useState(null),[manualCalcStatus,setManualCalcStatus]=useState('Introdu echipele și data, apoi apasă CAUTĂ MECIUL PE INTERNET.');
 const autoVerifyRunningRef=useRef(false),lastAutoVerifyRef=useRef(0);
 const loadFootballFeed=async(force=false)=>{
  let cached=null;
  try{cached=JSON.parse(await AsyncStorage.getItem(STORE_FOOTBALL_FEED)||'null');}catch{}
  const savedAt=Date.parse(cached?.savedAt||'');
  if(!force&&cached?.data&&Number.isFinite(savedAt)&&Date.now()-savedAt<6*60*60*1000){
   setFootballFeed(cached.data);const learning=cached.data.modelLearning||{};setFootballFeedStatus('Feed statistic actualizat '+new Date(cached.data.intelligenceUpdatedAt||cached.data.generatedAt||cached.savedAt).toLocaleString()+' · '+Number(learning.totalSamples||0)+' rezultate evaluate · '+Number(learning.calibratedBins||0)+' clase calibrate.');return cached.data;
  }
  try{
   const response=await fetch(FOOTBALL_FEED_URL,{headers:{Accept:'application/json'}});
   if(!response.ok)throw new Error('HTTP '+response.status);
   const data=await response.json();
   if(!data||typeof data!=='object'||!Array.isArray(data.fixtures))throw new Error('Feed-ul nu conține lista de meciuri.');
   const record={savedAt:new Date().toISOString(),data};
   await AsyncStorage.setItem(STORE_FOOTBALL_FEED,JSON.stringify(record));
   setFootballFeed(data);const learning=data.modelLearning||{};setFootballFeedStatus('Feed statistic actualizat '+new Date(data.intelligenceUpdatedAt||data.generatedAt||record.savedAt).toLocaleString()+' · '+data.fixtures.length+' meciuri · '+Number(learning.totalSamples||0)+' rezultate evaluate · '+Number(learning.calibratedBins||0)+' clase calibrate.');
   return data;
  }catch(e){
   if(cached?.data){setFootballFeed(cached.data);const learning=cached.data.modelLearning||{};setFootballFeedStatus('Feed offline; folosesc copia salvată · '+Number(learning.totalSamples||0)+' rezultate evaluate · '+Number(learning.calibratedBins||0)+' clase calibrate. '+e.message);return cached.data;}
   setFootballFeedStatus('Feed statistic indisponibil: '+e.message);return null;
  }
 };
 const enrichWithDeviceFixtureIds=async(events)=>{
  if(!footballKey.trim())return arr(events);
  const output=arr(mappedEvents).map(e=>({...e}));
  const missing=output.filter(e=>!e.footballFixtureId);
  const dates=[...new Set(missing.map(e=>eventTime(e).slice(0,10)).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)))].slice(0,5);
  if(!dates.length)return output;
  const cacheKey='api_football_fixtures_by_date_v1',usageKey='api_football_date_usage_'+localDayKey();
  let cache={},used=Number(await AsyncStorage.getItem(usageKey)||0);
  try{cache=JSON.parse(await AsyncStorage.getItem(cacheKey)||'{}')||{};}catch{}
  for(const date of dates){
   let fixtures=null;const saved=cache[date],savedAt=Date.parse(saved?.savedAt||'');
   if(saved?.fixtures&&Number.isFinite(savedAt)&&Date.now()-savedAt<6*60*60*1000)fixtures=saved.fixtures;
   else if(used<5){
    try{
     const response=await fetch('https://v3.football.api-sports.io/fixtures?date='+encodeURIComponent(date)+'&timezone=UTC',{headers:{'x-apisports-key':footballKey.trim(),'Accept':'application/json'}});
     const body=await response.json();
     if(!response.ok||Object.keys(body.errors||{}).length)throw new Error(JSON.stringify(body.errors||('HTTP '+response.status)));
     fixtures=arr(body.response);cache[date]={savedAt:new Date().toISOString(),fixtures};used++;
     await AsyncStorage.setItem(cacheKey,JSON.stringify(cache));await AsyncStorage.setItem(usageKey,String(used));
    }catch(e){setFootballStatus('Nu am putut mapa meciurile la ID-urile API-Football: '+e.message);if(/429|rate limit/i.test(String(e.message)))break;}
   }
   if(!fixtures)continue;
   for(const event of output){
    if(event.footballFixtureId||eventTime(event).slice(0,10)!==date)continue;
    const teams=eventTeams(event);
    let best=null,bestScore=0;
    for(const fixture of fixtures){
     const homeSim=teamSimilarity(teams.home,fixture.teams?.home?.name);
     const awaySim=teamSimilarity(teams.away,fixture.teams?.away?.name);
     const score=homeSim+awaySim;
     if(homeSim>=0.68&&awaySim>=0.68&&score>bestScore){best=fixture;bestScore=score;}
    }
    if(best){
     event.footballFixtureId=best.fixture?.id??null;
     event.footballLeagueId=best.league?.id??null;
     event.footballSeason=best.league?.season??null;
     event.footballHomeTeamId=best.teams?.home?.id??null;
     event.footballAwayTeamId=best.teams?.away?.id??null;
     event.apiFootballFixture=best;
    }
   }
  }
  const mapped=output.filter(e=>e.footballFixtureId).length;
  if(mapped)setFootballStatus('ID-uri API-Football asociate la '+mapped+' meciuri. Căutări de calendar folosite azi: '+used+'/5.');
  return output;
 };
 const enrichWithDevicePredictions=async(events)=>{
  if(!footballKey.trim())return arr(events);
  const mappedEvents=await enrichWithDeviceFixtureIds(events);
  const usageKey='api_football_prediction_usage_'+localDayKey();
  const cacheKey='api_football_prediction_cache_v1';
  let cache={},used=Number(await AsyncStorage.getItem(usageKey)||0);
  try{cache=JSON.parse(await AsyncStorage.getItem(cacheKey)||'{}')||{};}catch{}
  const output=arr(events).map(e=>({...e}));
  const missing=output.filter(e=>e.footballFixtureId&&!e.matchIntelligence?.apiFootballPrediction&&!cache[String(e.footballFixtureId)]?.prediction);
  let remaining=Math.max(0,3-used),updated=0;
  for(const event of output){
   const id=String(event.footballFixtureId||'');
   if(!id)continue;
   let prediction=event.matchIntelligence?.apiFootballPrediction||cache[id]?.prediction||null;
   if(!prediction&&remaining>0){
    try{
     const response=await fetch('https://v3.football.api-sports.io/predictions?fixture='+encodeURIComponent(id),{headers:{'x-apisports-key':footballKey.trim(),'Accept':'application/json'}});
     const body=await response.json();
     if(!response.ok||Object.keys(body.errors||{}).length)throw new Error(JSON.stringify(body.errors||('HTTP '+response.status)));
     const row=body.response?.[0];
     if(row){
      prediction={predictions:row.predictions||{},comparison:row.comparison||{},teams:row.teams||{},updatedAt:new Date().toISOString()};
      cache[id]={savedAt:new Date().toISOString(),prediction};used++;remaining--;updated++;
      await AsyncStorage.setItem(cacheKey,JSON.stringify(cache));
      await AsyncStorage.setItem(usageKey,String(used));
     }
    }catch(e){setFootballStatus('Predicția API-Football nu a putut fi încărcată pentru '+(event.match||id)+': '+e.message);if(/429|rate limit/i.test(String(e.message)))break;}
   }
   if(prediction)event.matchIntelligence={...(event.matchIntelligence||{}),apiFootballPrediction:prediction};
  }
  if(updated)setFootballStatus('API-Football a completat '+updated+' predicții noi. Limită locală de siguranță: 3 solicitări/zi; folosite '+used+'.');
  else if(missing.length&&remaining===0)setFootballStatus('Limita locală zilnică de predicții API-Football a fost atinsă (3/zi). Modelul statistic local rămâne disponibil.');
  return output;
 };
 useSpeechRecognitionEvent('start',()=>{setMateiListening(true);setMateiVoiceStatus('Te ascult…');});
 useSpeechRecognitionEvent('end',()=>setMateiListening(false));
 useSpeechRecognitionEvent('error',event=>{setMateiListening(false);setMateiVoiceStatus('Microfon: '+(event.message||event.error||'recunoașterea vocală nu este disponibilă.'));});
 useSpeechRecognitionEvent('result',event=>{const transcript=event.results?.[0]?.transcript||'';if(transcript){setMateiInput(transcript);if(event.isFinal)askMatei(transcript);}});
 useEffect(()=>{loadFootballFeed(false);},[]);
 useEffect(()=>{let mounted=true;(async()=>{try{const k=await AsyncStorage.getItem('api_key'),mk=await SecureStore.getItemAsync('matei_gemini_key').catch(()=>null)||await AsyncStorage.getItem('matei_gemini_key'),fk=await AsyncStorage.getItem('api_football_key'),h=await AsyncStorage.getItem('history'),st=JSON.parse(await AsyncStorage.getItem(STORE_TICKETS)||'[]'),sm=JSON.parse(await AsyncStorage.getItem(STORE_MATCHES)||'[]'),mt=JSON.parse(await AsyncStorage.getItem(STORE_MANUAL_TICKETS)||'[[],[]]'),kept=cleanExpiredTickets(st),keptMatches=pruneMatches(sm,kept);if(!mounted)return;if(k){setKey(k);setSaved(true);}if(mk){setMateiKey(mk);setMateiKeySaved(true);}if(fk){setFootballKey(fk);setFootballSaved(true);setFootballStatus('Cheia API-Football este salvată pe acest telefon.');}if(h)setHistory(JSON.parse(h));setSavedTickets(kept);setSavedMatches(keptMatches);const validManual=cleanExpiredManualTickets(Array.isArray(mt)?[0,1].map(i=>arr(mt[i]).filter(p=>Number.isFinite(Number(p.odd))&&Number(p.odd)>1)):[[],[]]);setManualTickets(validManual);if(JSON.stringify(validManual)!==JSON.stringify(Array.isArray(mt)?[0,1].map(i=>arr(mt[i])):[[],[]]))await AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(validManual));if(kept.length!==st.length)await AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(kept));if(keptMatches.length!==sm.length)await AsyncStorage.setItem(STORE_MATCHES,JSON.stringify(keptMatches));}catch(e){if(mounted)setStatus('Eroare la datele salvate: '+e.message);}})();const timer=setInterval(()=>{setSavedTickets(prev=>{const next=cleanExpiredTickets(prev);if(next.length!==prev.length){AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(next));setSavedMatches(old=>{const keep=pruneMatches(old,next);AsyncStorage.setItem(STORE_MATCHES,JSON.stringify(keep));return keep;});}return next;});setManualTickets(prev=>{const next=cleanExpiredManualTickets(prev);if(JSON.stringify(next)!==JSON.stringify(prev))AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));return next;});},60000);return()=>{mounted=false;clearInterval(timer);};},[]);
 useEffect(()=>{(async()=>{try{
  const day=localDayKey();
  const catalog=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_CATALOG)||'null');
  if(catalog?.day===day){setSports(arr(catalog.sports));setMarkets(arr(catalog.markets));setCatalogCount(arr(catalog.markets).length);setEligibleCount(arr(catalog.markets).filter(eligible).length);}
  const cache=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_SCAN)||'null');
  if(cache?.day===day&&Array.isArray(cache.events)){
   setSports(arr(cache.sports));setMarkets(arr(cache.markets));setEvents(cache.events.filter(e=>eventMarketRows(e).length>0));
   setCatalogCount(arr(cache.markets).length);setEligibleCount(arr(cache.markets).filter(eligible).length);
   setLastUpdate(new Date(cache.scannedAt||Date.now()).toLocaleString());
   setStatus('Scanarea zilnică este disponibilă local: '+cache.events.length+' meciuri salvate. Cererile noi vor folosi aceste date fără apel API.');
  }
 }catch(e){setStatus('Nu am putut încărca memoria scanării zilnice: '+e.message);}})();},[]);
 const request=async(path)=>{
  const savedUntil=Number(await AsyncStorage.getItem(STORE_API_COOLDOWN)||0);
  if(savedUntil>Date.now()){
   const seconds=Math.ceil((savedUntil-Date.now())/1000);
   throw new Error('Limită API 429 activă. Mai așteaptă aproximativ '+Math.ceil(seconds/60)+' minute. Aplicația nu trimite solicitări în perioada de blocare.');
  }
  if(savedUntil)await AsyncStorage.removeItem(STORE_API_COOLDOWN);
  const wait=Math.max(0,API_MIN_INTERVAL-(Date.now()-lastApiRequestAt));
  if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
  lastApiRequestAt=Date.now();
  const response=await fetch(BASE+path,{headers:{'X-TheRundown-Key':key.trim(),'Accept':'application/json'}});
  const remainingHeader=response.headers?.get?.('X-Datapoints-Remaining'),limitHeader=response.headers?.get?.('X-Datapoints-Limit'),usedHeader=response.headers?.get?.('X-Datapoints-Used');
  const quotaRemaining=remainingHeader===null||remainingHeader===undefined?NaN:Number(remainingHeader);
  const quotaLimit=limitHeader===null||limitHeader===undefined?NaN:Number(limitHeader);
  const quotaUsed=usedHeader===null||usedHeader===undefined?NaN:Number(usedHeader);
  if(Number.isFinite(quotaRemaining))await AsyncStorage.setItem(STORE_RUNDOWN_QUOTA,JSON.stringify({remaining:quotaRemaining,limit:Number.isFinite(quotaLimit)?quotaLimit:null,used:Number.isFinite(quotaUsed)?quotaUsed:null,period:response.headers?.get?.('X-Datapoints-Period')||null,utcDay:new Date().toISOString().slice(0,10),updatedAt:new Date().toISOString()}));
  const body=await response.text();
  if(response.status===429){
   const header=response.headers?.get?.('Retry-After');
   const parsed=Number(header);
   const retryMs=Number.isFinite(parsed)&&parsed>0?parsed*1000:3600000;
   const until=Date.now()+retryMs;
   await AsyncStorage.setItem(STORE_API_COOLDOWN,String(until));
   let detail=body.slice(0,260).replace(/\s+/g,' ').trim();
   throw new Error('Limită API 429. TheRundown a refuzat temporar solicitarea. Pauză: aproximativ '+Math.ceil(retryMs/60000)+' minute. '+(detail?'Detalii API: '+detail:'Aplicația a salvat perioada de pauză și nu va mai trimite cereri până expiră.'));
  }
  if(!response.ok)throw new Error('HTTP '+response.status+': '+body.slice(0,220));
  try{return JSON.parse(body);}catch(e){throw new Error('Răspuns API invalid.');}
 };
 const searchManualMatch=async()=>{
  const q=manualMatchQuery.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  const date=String(manualMatchDate||'').trim();
  if(!q){Alert.alert('Introdu meciul','Scrie numele echipelor, de exemplu Arsenal Chelsea.');return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){Alert.alert('Data invalidă','Introdu data în format AAAA-LL-ZZ.');return;}
  if(!key.trim()){Alert.alert('Cheie API lipsă','Salvează cheia TheRundown în Setări pentru căutarea online.');return;}
  const tokens=q.split(' ').filter(x=>x.length>1&&!['vs','v','the','fc','cf','ac','sc'].includes(x));
  if(!tokens.length){Alert.alert('Căutare prea scurtă','Introdu numele ambelor echipe.');return;}
  setBusy(true);setManualCalcMatches([]);setManualCalcSelectedId(null);setManualCalcStatus('Conectare la TheRundown…');
  setProgress('Încarc lista competițiilor de fotbal și caut meciul online…');
  try{
   let soccerSports=responseList({sports},'sports');
   if(!soccerSports.length){
    const catalog=await request('/sports');
    soccerSports=responseList(catalog,'sports');
    setSports(soccerSports);
   }
   soccerSports=soccerSports.filter(isEuropeFootballSport);
   if(!soccerSports.length)throw new Error('Catalogul /sports este gol sau are un format necunoscut. Verifică cheia API și accesul la TheRundown.');
   let marketCatalog=responseList({markets},'markets');
   if(!marketCatalog.length){const mc=await request('/markets');marketCatalog=responseList(mc,'markets');setMarkets(marketCatalog);}
   const coreMarketIds=[...new Set(marketCatalog.filter(m=>isCoreFallbackMarket(marketName(m),m.market_id??m.id)).map(m=>String(m.market_id??m.id??'')).filter(x=>/^\d+$/.test(x)))];
   const found=new Map();let quotaExhausted=false;
   for(let i=0;i<soccerSports.length;i++){
    if(quotaExhausted)break;
    const sp=soccerSports[i],sid=sp.sport_id??sp.id;
    if(!sid)continue;
    const progressText='Caut '+tokens.join(' + ')+' · '+date+' · '+sportLabel(sp)+' ('+(i+1)+'/'+soccerSports.length+')';setProgress(progressText);setManualCalcStatus(progressText);
    let availableIds=[];
    try{
     const dailyMarkets=await request('/sports/'+encodeURIComponent(String(sid))+'/markets/'+date);
     try{const q=JSON.parse(await AsyncStorage.getItem(STORE_RUNDOWN_QUOTA)||'{}');if(q.utcDay===new Date().toISOString().slice(0,10)&&Number.isFinite(Number(q.remaining))&&Number(q.remaining)<500){quotaExhausted=true;setStatus('Căutare oprită preventiv: '+q.remaining+' puncte TheRundown rămase azi.');}}catch{}
     let definitions=responseList(dailyMarkets,'markets');
     if(!definitions.length)definitions=responseList(dailyMarkets,'market_definitions');
     availableIds=[...new Set(definitions.filter(m=>!isForbiddenMarket(marketName(m),'',m.market_id??m.id)).map(m=>String(m.market_id??m.id??'')).filter(x=>/^\d+$/.test(x)))];
    }catch(catalogError){
     setStatus('Catalogul zilnic de piețe nu este disponibil pentru '+sportLabel(sp)+': '+catalogError.message);
    }
    if(!availableIds.length)availableIds=coreMarketIds;
    if(!availableIds.length)throw new Error('Nu am putut încărca un catalog de piețe eligibile. Nu folosesc ID-uri presupuse care ar putea reprezenta handicap.');
    const mergedEvents=new Map();
    for(let offset=0;offset<availableIds.length;offset+=12){
     if(quotaExhausted)break;
     const batch=availableIds.slice(offset,offset+12);
     const path='/sports/'+encodeURIComponent(String(sid))+'/events/'+date+'?market_ids='+encodeURIComponent(batch.join(','))+'&affiliate_ids='+encodeURIComponent(BOOKS)+'&main_line=true&hide_closed=true';
     const data=await request(path);
     try{const q=JSON.parse(await AsyncStorage.getItem(STORE_RUNDOWN_QUOTA)||'{}');if(q.utcDay===new Date().toISOString().slice(0,10)&&Number.isFinite(Number(q.remaining))&&Number(q.remaining)<500){quotaExhausted=true;setStatus('Scanare oprită preventiv: '+q.remaining+' puncte TheRundown rămase azi.');}}catch{}
     for(const ev of extractEvents(data)){
      const teams=eventTeams(ev);
      const hay=(teams.home+' '+teams.away).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ');
      const score=tokens.reduce((n,w)=>n+(hay.includes(w)?1:0),0);
      if(score!==tokens.length)continue;
      const id=String(ev.event_id??ev.id??'');
      if(!id)continue;
      if(!mergedEvents.has(id))mergedEvents.set(id,{...ev,markets:[]});
      const target=mergedEvents.get(id),known=new Set(listify(target.markets).map(m=>String(m.market_id??m.id)+'|'+String(m.period_name??m.period??'')+'|'+marketName(m)));
      for(const market of listify(ev.markets)){
       const mk=String(market.market_id??market.id)+'|'+String(market.period_name??market.period??'')+'|'+marketName(market);
       if(!known.has(mk)){target.markets.push(market);known.add(mk);}
      }
     }
    }
    for(const [id,event] of mergedEvents)found.set(id,{...event,_manualSport:sportLabel(sp),_manualSportId:String(sid)});
    if(found.size)break;
   }
   if(!found.size){
    const msg='Nu am găsit meciul în competițiile europene pentru '+date+'. Verifică data și numele echipelor. Au fost verificate '+soccerSports.length+' competiții. Dacă meciul este în altă ligă sau API-ul nu îl acoperă, nu există cote de afișat.';
    setManualCalcMatches([]);setManualCalcStatus(msg);setStatus(msg);
    return;
   }
   const feed=await loadFootballFeed(false);
   const detailed=[];
   for(const [id,baseEvent] of found){
    setProgress('Am găsit '+eventTeams(baseEvent).home+' – '+eventTeams(baseEvent).away+'. Încarc toate piețele și cotele disponibile…');
    let fullEvent=baseEvent;
    try{
     const detail=await request('/events/'+encodeURIComponent(id)+'/markets?affiliate_ids='+encodeURIComponent(BOOKS)+'&main_line=true&hide_closed=true');
     const detailEvent=extractEvents(detail).find(x=>String(x.event_id??x.id??'')===id)||arr(detail?.events||detail?.data?.events)[0]||detail?.event||detail?.data;
     if(detailEvent&&typeof detailEvent==='object'){
      const merged={...baseEvent,...detailEvent};
      if(!arr(merged.markets).length&&arr(detailEvent.markets).length)merged.markets=detailEvent.markets;
      fullEvent=merged;
     }
    }catch(detailError){
     setStatus('Meci găsit. Nu am putut încărca toate piețele; afișez cotele returnate la căutarea meciului. '+detailError.message);
    }
    fullEvent=enrichEventsWithFeed([fullEvent],feed)[0]||fullEvent;
    fullEvent=(await enrichWithDevicePredictions([fullEvent]))[0]||fullEvent;
    const rows=eventMarketRows(fullEvent,{includeAll:true,allowAnyOdds:true});
    detailed.push({event:fullEvent,score:tokens.length,teams:eventTeams(fullEvent),rowsCount:rows.length});
   }
   setManualCalcMatches(detailed);
   const successMessage='Meci găsit: '+detailed.length+'. Încarc selecțiile și cotele…';setManualCalcStatus(successMessage);
   setManualCalcSelectedId(String(detailed[0].event.event_id??detailed[0].event.id));
   setEvents(prev=>[...new Map([...arr(prev),...detailed.map(x=>x.event)].map(e=>[String(e.event_id??e.id),e])).values()]);
   await AsyncStorage.setItem(STORE_MATCHES,JSON.stringify([...new Map([...arr(savedMatches),...detailed.map(x=>x.event)].map(e=>[String(e.event_id??e.id),e])).values()]));
   setSavedMatches(prev=>[...new Map([...arr(prev),...detailed.map(x=>x.event)].map(e=>[String(e.event_id??e.id),e])).values()]);
   const finalMessage='Căutare online reușită: '+detailed.length+' meci găsit pentru '+date+'. Datele și piețele au fost cerute direct de la TheRundown, fără filtrele robotului.';setManualCalcStatus(finalMessage);setStatus(finalMessage);
  }catch(e){const msg='Eroare la căutarea online: '+e.message;setManualCalcStatus(msg);setStatus(msg);}
  finally{setProgress('');setBusy(false);}
 };
 const addCalculatorSelection=(ticketIndex,event,row)=>{
  const t=eventTeams(event);
  const p={eventId:event.event_id??event.id,footballFixtureId:event.footballFixtureId??null,match:t.home+' – '+t.away,selection:row.selection+(row.line!==''?' '+row.line:''),odd:row.odd,prob:Number.isFinite(row.prob)?row.prob:1/row.odd,marketProb:Number.isFinite(row.prob)?row.prob:1/row.odd,modelProb:Number.isFinite(row.modelProb)?row.modelProb:null,apiFootballProb:Number.isFinite(row.apiFootballProb)?row.apiFootballProb:null,modelVersion:event.matchIntelligence?.model?.modelVersion||null,modelCalibration:event.matchIntelligence?.model?.modelCalibration||null,modelMethod:Number.isFinite(row.modelProb)?'Poisson-Dixon-Coles':null,probMethod:Number.isFinite(row.prob)?'no-vig':'implied',when:eventTime(event),marketId:row.marketId,market:row.market,book:row.book,state:'pending'};
  addManualPick(ticketIndex,p);
 };
 const addManualPick=(ticketIndex,pick)=>{if(!isAllowedSavedPick(pick)){Alert.alert('Piață exclusă','Handicapul, spread-ul, intervalele neacceptate și totalurile extreme nu pot fi adăugate pe bilete.');return;}if(!Number.isFinite(Number(pick.odd))||Number(pick.odd)<=1){Alert.alert('Cotă invalidă','Selecția nu are o cotă zecimală validă mai mare decât 1,00.');return;}setManualTickets(prev=>{const next=[0,1].map(i=>arr(prev[i]));const list=next[ticketIndex];const duplicate=list.some(x=>String(x.eventId)===String(pick.eventId)&&String(x.market)===String(pick.market)&&String(x.selection)===String(pick.selection)&&String(x.book)===String(pick.book));if(duplicate){Alert.alert('Selecție existentă','Acest pariu este deja pe biletul ales.');return prev;}list.push(pick);AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));Alert.alert('Adăugat','Selecția a fost adăugată pe biletul '+(ticketIndex+1)+'.');return next;});};
 const removeManualPick=(ticketIndex,pickIndex)=>{setManualTickets(prev=>{const next=[0,1].map(i=>arr(prev[i]));next[ticketIndex]=next[ticketIndex].filter((_,i)=>i!==pickIndex);AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));return next;});};
 const clearManualTicket=ticketIndex=>{Alert.alert('Golești biletul '+(ticketIndex+1)+'?','Toate selecțiile manuale de pe acest bilet vor fi șterse.',[{text:'Renunță',style:'cancel'},{text:'Golește',style:'destructive',onPress:()=>setManualTickets(prev=>{const next=[0,1].map(i=>arr(prev[i]));next[ticketIndex]=[];AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));return next;})}]);};

 const saveMateiKey=async()=>{if(!mateiKey.trim())return Alert.alert('Cheie lipsă','Introdu cheia Google Gemini pentru asistentul Matei.');await SecureStore.setItemAsync('matei_gemini_key',mateiKey.trim());await AsyncStorage.removeItem('matei_gemini_key');setMateiKeySaved(true);setMateiVoiceStatus('Cheia Gemini este salvată securizat pe acest telefon.');Alert.alert('Matei configurat','Cheia Gemini a fost salvată securizat. Apasă TESTEAZĂ CONEXIUNEA pentru verificare.');};
 const testMateiKey=async()=>{
  const candidate=mateiKey.trim();
  if(!candidate)return Alert.alert('Cheie lipsă','Introdu cheia Google Gemini înainte de test.');
  setMateiVoiceStatus('Verific cheia și conexiunea Gemini…');
  try{
   const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key='+encodeURIComponent(candidate),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{role:'user',parts:[{text:'Răspunde exact: Conexiunea Gemini funcționează.'}]}],generationConfig:{temperature:0,maxOutputTokens:40}})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error?.message||('HTTP '+response.status));
   const answer=data.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim();
   if(!answer)throw new Error('Gemini nu a returnat un răspuns.');
   await SecureStore.setItemAsync('matei_gemini_key',candidate);
   await AsyncStorage.removeItem('matei_gemini_key');
   setMateiKeySaved(true);
   setMateiVoiceStatus('Conexiune Gemini verificată cu succes. Matei este gata de dialog.');
   Alert.alert('Gemini conectat','Cheia este validă, iar Gemini a răspuns. Matei poate conversa.');
  }catch(e){setMateiVoiceStatus('Test Gemini nereușit: '+e.message);Alert.alert('Conexiune Gemini nereușită',e.message+' Verifică cheia, internetul și accesul API în Google AI Studio.');}
 };
 const askMatei=async(rawText)=>{
  const question=String(rawText||'').trim();
  if(!question||mateiThinking)return;
  if(!mateiKey.trim()){setMateiVoiceStatus('Lipsește cheia Google Gemini. Adaug-o în CONFIGURARE → MATEI.');setMateiMessages(prev=>[...prev,{role:'user',text:question},{role:'model',text:'Ca să-ți pot răspunde inteligent, configurează cheia Google Gemini în Setări → Matei. Recunoașterea vocală și vocea sunt integrate.'}]);setMateiInput('');return;}
  const next=[...mateiMessages,{role:'user',text:question}];
  setMateiMessages(next);setMateiInput('');setMateiThinking(true);setMateiVoiceStatus('Matei analizează întrebarea…');
  const matchContext=[...arr(events),...arr(savedMatches)].slice(0,12).map(e=>{const t=eventTeams(e);return t.home+' – '+t.away+'; '+(eventTime(e)||'dată indisponibilă')+'; '+eventMarketRows(e).length+' selecții cu cote returnate';}).join('\n');
  const ticketContext=arr(savedTickets).slice(0,12).map(t=>'Bilet '+t.id+': cotă '+t.total+', stare '+ticketState(t)+', '+arr(t.legs).length+' selecții').join('\n');
  const systemText='Ești MATEI, asistentul vocal general al utilizatorului, integrat în AI HUB FOTBAL. Poți discuta despre orice subiect: cultură generală, știință, tehnologie, telefoane, sănătate generală (fără diagnostic), călătorii, drumuri, calcule, educație, știri, sport și fotbal. Vorbești natural, clar și exclusiv în limba română. Răspunzi concis, dar util; dacă utilizatorul cere explicații, detaliezi. Nu pretinde că ai acces la internet, știri sau date live dacă nu ai primit aceste informații. Nu inventa fapte, cifre, cote, statistici, rezultate sau surse. Spune clar când nu știi ori când informația trebuie verificată. Pentru subiecte medicale, juridice sau financiare, oferă informații generale și precizează limitele. Pentru pariuri, nu promite câștiguri și nu prezenta selecțiile ca sigure. Context opțional din aplicație (poate fi incomplet):\nMECIURI:\n'+(matchContext||'Nu există meciuri încărcate local.')+'\nBILETE SALVATE:\n'+(ticketContext||'Nu există bilete salvate.')+'\nFolosește contextul fotbalistic numai dacă întrebarea are legătură cu fotbalul.';
  try{
   const contents=next.slice(-12).map(m=>({role:m.role==='model'?'model':'user',parts:[{text:m.text}]}));
   const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key='+encodeURIComponent(mateiKey.trim()),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({system_instruction:{parts:[{text:systemText}]},contents,generationConfig:{temperature:0.65,maxOutputTokens:700}})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error?.message||('HTTP '+response.status));
   const answer=data.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim();
   if(!answer)throw new Error('Modelul nu a returnat un răspuns text.');
   setMateiMessages(prev=>[...prev,{role:'model',text:answer}].slice(-30));
   setMateiVoiceStatus('Matei a răspuns. Poți continua conversația.');
   Speech.stop();Speech.speak(answer,{language:'ro-RO',rate:0.96,pitch:1.0});
  }catch(e){const msg='Nu am putut contacta motorul AI: '+e.message;setMateiMessages(prev=>[...prev,{role:'model',text:msg}]);setMateiVoiceStatus(msg);}
  finally{setMateiThinking(false);}
 };
 const startMateiListening=async()=>{
  if(mateiListening){ExpoSpeechRecognitionModule.stop();return;}
  try{
   Speech.stop();
   const permission=await ExpoSpeechRecognitionModule.requestPermissionsAsync();
   if(!permission.granted){setMateiVoiceStatus('Permite accesul la microfon și recunoașterea vocală în setările telefonului.');return;}
   setMateiVoiceStatus('Pregătesc microfonul…');
   ExpoSpeechRecognitionModule.start({lang:'ro-RO',interimResults:true,continuous:false,maxAlternatives:1,addsPunctuation:true});
  }catch(e){setMateiListening(false);setMateiVoiceStatus('Nu pot porni microfonul: '+e.message);}
 };
 const saveKey=async()=>{if(!key.trim()){Alert.alert('Cheie lipsă','Introdu cheia TheRundown API.');return;}await AsyncStorage.setItem('api_key',key.trim());setSaved(true);setStatus('Cheia TheRundown a fost salvată local pe telefon.');};
 const saveFootballKey=async()=>{if(!footballKey.trim()){Alert.alert('Cheie lipsă','Introdu cheia API-Football.');return;}await AsyncStorage.setItem('api_football_key',footballKey.trim());setFootballSaved(true);setFootballStatus('Cheia API-Football a fost salvată local. Apasă VERIFICĂ pentru testarea conexiunii.');};
 const testFootballKey=async()=>{if(!footballKey.trim())return Alert.alert('Cheie lipsă','Introdu și salvează cheia API-Football.');setBusy(true);setFootballStatus('Verific cheia API-Football…');try{const response=await fetch('https://v3.football.api-sports.io/status',{method:'GET',headers:{'x-apisports-key':footballKey.trim()}});const body=await response.json();if(!response.ok)throw new Error('HTTP '+response.status+' · '+JSON.stringify(body).slice(0,240));const account=body.response||{};setFootballStatus('Conexiune API-Football reușită. Cereri rămase astăzi: '+(account.requests?.current??'necunoscut')+' / '+(account.requests?.limit??'necunoscut')+'.');}catch(e){setFootballStatus('Verificare eșuată: '+e.message);}finally{setBusy(false);}};
 const loadCatalog=async()=>{
  if(!key.trim())return Alert.alert('Cheie lipsă','Introdu cheia TheRundown.');
  setBusy(true);
  try{
   const day=localDayKey();
   const cached=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_CATALOG)||'null');
   if(cached?.day===day&&Array.isArray(cached.sports)&&Array.isArray(cached.markets)){
    setSports(cached.sports);setMarkets(cached.markets);
    const elig=cached.markets.filter(eligible);setCatalogCount(cached.markets.length);setEligibleCount(elig.length);
    setStatus('Catalogul zilnic este deja salvat: '+cached.sports.length+' competiții și '+cached.markets.length+' piețe. Nu s-a consumat niciun credit API.');
    return;
   }
   const s=await request('/sports');const m=await request('/markets');
   const ss=responseList(s,'sports'),mm=responseList(m,'markets');
   await AsyncStorage.setItem(STORE_DAILY_CATALOG,JSON.stringify({day,sports:ss,markets:mm,savedAt:new Date().toISOString()}));
   setSports(ss);setMarkets(mm);const elig=mm.filter(eligible);setCatalogCount(mm.length);setEligibleCount(elig.length);
   setStatus('Catalog zilnic salvat: '+ss.length+' competiții, '+mm.length+' piețe totale. Nu va fi cerut din nou API-ului astăzi.');
  }catch(e){setStatus(e.message);}finally{setBusy(false);}
 };
 const analyze=async()=>{
   if(!key.trim())return Alert.alert('Cheie lipsă','Introdu cheia API.');
   const day=localDayKey();
   const dailyCache=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_SCAN)||'null');
   if(dailyCache?.day===day&&Array.isArray(dailyCache.events)){
    setBusy(true);setProgress('Folosesc scanarea zilnică salvată. Nu apelez TheRundown…');
    try{
     const feed=await loadFootballFeed(false);
     const cachedEvents=await enrichWithDevicePredictions(enrichEventsWithFeed(dailyCache.events,feed));
     setSports(dailyCache.sports||[]);setMarkets(dailyCache.markets||[]);
     setCatalogCount(arr(dailyCache.markets).length);setEligibleCount(arr(dailyCache.markets).filter(eligible).length);
     const visible=cachedEvents.filter(e=>eventMarketRows(e).length>0);
     setEvents(visible);
     const picks=collectPicks(cachedEvents),built=buildTickets(picks);
     const added=built.map(t=>({...t,createdAt:new Date().toISOString(),legs:t.legs.map(p=>({...p,state:'pending'}))}));await archiveGeneratedTickets(added);
     const stored=mergeTicketsUnique([...added,...savedTickets]);setSavedTickets(stored);
     await AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(stored));
     setTickets(built);setLastUpdate(new Date(dailyCache.scannedAt||Date.now()).toLocaleString());
     setStatus('Scanarea de astăzi reutilizată: '+cachedEvents.length+' meciuri memorate · '+picks.length+' selecții eligibile · '+built.length+' bilete generate. 0 solicitări API pentru scanare.');
    }catch(e){setStatus('Eroare la folosirea scanării salvate: '+e.message);}
    finally{setProgress('');setBusy(false);}
    return;
   }
   if(!markets.length)return Alert.alert('Catalog necesar','Apasă mai întâi „Încarcă catalogul”.');
   setBusy(true);setEvents([]);setTickets([]);setProgress('Pregătesc piețele eligibile din catalog…');
   try{
    const eligibleMarkets=markets.filter(eligible);
    const eligibleIds=[...new Set(eligibleMarkets.map(m=>Number(m.market_id??m.id)).filter(n=>Number.isInteger(n)&&n>0))];
    const fallbackIds=[...new Set(eligibleMarkets.filter(m=>isCoreFallbackMarket(marketName(m),m.market_id??m.id)).map(m=>String(m.market_id??m.id)).filter(x=>/^\d+$/.test(x)))];
    setCatalogCount(markets.length);setEligibleCount(eligibleIds.length);
    if(!eligibleIds.length)throw new Error('Catalogul nu conține ID-uri valide pentru piețele cerute. Verifică /markets și numele piețelor.');
    const eligibleIdSet=new Set(eligibleIds.map(String));
    const soccer=sports.filter(isEuropeFootballSport);
    if(!soccer.length){
     const found=sports.map(s=>(s.sport_id??s.id??'?')+': '+sportLabel(s)).join(' | ');
     throw new Error('Nu am identificat competiții europene de fotbal. Catalog API: '+found.slice(0,900));
    }
    const ids=soccer.map(s=>s.sport_id??s.id).filter(Boolean);
    setProgress('Verific calendarul TheRundown pentru '+ids.length+' competiții europene…');
    const datesResponse=await request('/sports/dates?format=epoch&exclude_canceled=true&sport_ids='+ids.join(','));
    const today=new Date();today.setUTCHours(0,0,0,0);
    const limit=new Date(today);limit.setUTCDate(limit.getUTCDate()+7);
    const tasks=[];
    const toApiDate=(v)=>{
     if(typeof v==='number'||/^\d{10,13}$/.test(String(v))){
      const n=Number(v);return new Date(n<1e12?n*1000:n).toISOString().slice(0,10);
     }
     const s=String(v||'').trim(),m=s.match(/^(\d{4}-\d{2}-\d{2})/);
     return m?m[1]:'';
    };
    for(const sp of soccer){
     const sid=String(sp.sport_id??sp.id);
     const raw=datesForSport(datesResponse,sid);
     let ds=arr(raw).map(toApiDate).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d))
      .filter(d=>{const x=new Date(d+'T00:00:00Z');return x>=today&&x<=limit;});
     // Unele sporturi lipsesc din răspunsul /sports/dates. Nu abandonăm acele ligi:
     // verificăm explicit fiecare zi din fereastra de 7 zile.
     if(!ds.length){ds=[];for(let offset=0;offset<=7;offset++){const d=new Date(today);d.setUTCDate(d.getUTCDate()+offset);ds.push(d.toISOString().slice(0,10));}}
     for(const d of [...new Set(ds)])tasks.push({sp,date:d});
    }
    if(!tasks.length){
     setProgress('Calendar fără date utilizabile. Verific direct următoarele 7 zile pentru fiecare competiție europeană…');
     for(const sp of soccer){
      for(let offset=0;offset<=7;offset++){
       const d=new Date(today);d.setUTCDate(d.getUTCDate()+offset);
       tasks.push({sp,date:d.toISOString().slice(0,10)});
      }
     }
    }
    const allEvents=new Map();let calls=0,marketCatalogCalls=0,marketsRequested=0,quotaExhausted=false;
    for(let ti=0;ti<tasks.length;ti++){
     if(quotaExhausted)break;
     const task=tasks[ti],sid=task.sp.sport_id??task.sp.id;
     setProgress('Catalog piețe: '+sportLabel(task.sp)+' · '+task.date+' · '+(ti+1)+'/'+tasks.length);
     let availableIds=[];
     try{
      const catalog=await request('/sports/'+sid+'/markets/'+task.date);
      try{const q=JSON.parse(await AsyncStorage.getItem(STORE_RUNDOWN_QUOTA)||'{}');if(q.utcDay===new Date().toISOString().slice(0,10)&&Number.isFinite(Number(q.remaining))&&Number(q.remaining)<500){quotaExhausted=true;setStatus('Scanare oprită preventiv: '+q.remaining+' puncte TheRundown rămase azi.');}}catch{}
      let defs=responseList(catalog,'markets');if(!defs.length)defs=responseList(catalog,'market_definitions');
      availableIds=[...new Set(defs.map(m=>String(m.market_id??m.id??'')).filter(id=>eligibleIdSet.has(id)))];
      marketCatalogCalls++;
     }catch(catalogError){
      setStatus('Catalogul pe zi nu a putut fi citit pentru '+sportLabel(task.sp)+': '+catalogError.message+' · folosesc ID-urile eligibile globale.');
     }
     if(!availableIds.length)availableIds=fallbackIds;
     if(!availableIds.length){setStatus('Nu există piețe eligibile disponibile pentru '+sportLabel(task.sp)+' · '+task.date+'.');continue;}
     const batches=[];
     for(let i=0;i<availableIds.length;i+=12)batches.push(availableIds.slice(i,i+12));
     for(let bi=0;bi<batches.length;bi++){
      const batch=batches[bi];
      setProgress('Citesc '+sportLabel(task.sp)+' · '+task.date+' · lot piețe '+(bi+1)+'/'+batches.length+' · '+(calls+1)+' solicitări de cote');
      const path='/sports/'+sid+'/events/'+task.date+'?market_ids='+batch.join(',')+'&affiliate_ids='+BOOKS+'&main_line=true&hide_closed=true';
      const data=await request(path);
      calls++;marketsRequested+=batch.length;
      for(const event of extractEvents(data)){
       const eid=String(event.event_id??event.id??'');
       if(!eid)continue;
       if(!allEvents.has(eid))allEvents.set(eid,{...event,markets:[]});
       const target=allEvents.get(eid);
       const known=new Set(arr(target.markets).map(m=>String(m.market_id??m.id)+'|'+String(m.period_name??m.period??'')+'|'+marketName(m)));
       for(const market of arr(event.markets)){
        const mk=String(market.market_id??market.id)+'|'+String(market.period_name??market.period??'')+'|'+marketName(market);
        if(!known.has(mk)){target.markets.push(market);known.add(mk);}
       }
      }
     }
     const current=[...allEvents.values()].filter(e=>eventMarketRows(e).length>0);
     setEvents(current);
    }
    const ev=[...allEvents.values()];
    const feed=await loadFootballFeed(false);
    const enrichedEvents=await enrichWithDevicePredictions(enrichEventsWithFeed(ev,feed));
    const dailySnapshot={day:localDayKey(),scannedAt:new Date().toISOString(),sports,markets,events:enrichedEvents,stats:{competitions:soccer.length,calendarTasks:tasks.length,marketCatalogCalls,calls,marketsRequested,matches:ev.length}};
    await AsyncStorage.setItem(STORE_DAILY_SCAN,JSON.stringify(dailySnapshot));
    const picks=collectPicks(enrichedEvents);
    const withOdds=enrichedEvents.filter(e=>eventMarketRows(e).length>0);
    const cached=withOdds.map(e=>({...e,event_date:eventTime(e)}));
    const merged=[...new Map([...savedMatches,...cached].map(e=>[String(e.event_id),e])).values()];
    const keptMatches=pruneMatches(merged,savedTickets);setSavedMatches(keptMatches);await AsyncStorage.setItem(STORE_MATCHES,JSON.stringify(keptMatches));
    const built=buildTickets(picks);
    const added=built.map(t=>({...t,createdAt:new Date().toISOString(),legs:t.legs.map(p=>({...p,state:'pending'}))}));await archiveGeneratedTickets(added);
    const stored=mergeTicketsUnique([...added,...savedTickets]);
    setSavedTickets(stored);
    await AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(stored));
    setTickets(built);setLastUpdate(new Date().toLocaleString());setProgress('');
    setEvents(withOdds);
    const message='Scanare și generare automată terminate: '+soccer.length+' competiții europene · '+tasks.length+' zile/competiție · '+marketCatalogCalls+' cataloage zilnice · '+calls+' solicitări de cote · '+marketsRequested+' ID-uri de piață cerute · '+withOdds.length+' meciuri cu piețe/cote · '+(ev.length-withOdds.length)+' meciuri fără cote · '+picks.length+' selecții eligibile · '+built.length+' bilete generate și salvate. '+(built.length?'Biletele respectă cota totală minimă 40 și limitele configurate.':'Nu există suficiente selecții reale eligibile pentru cota totală 40; nu au fost completate artificial.');
    setStatus(message);
   }catch(e){setProgress('');setStatus(e.message);}
   finally{setBusy(false);}
  };
 const refreshOdds=async()=>{
  if(!key.trim())return Alert.alert('Cheie API lipsă','Salvează cheia TheRundown în Setări pentru actualizarea online.');
  const source=[...new Map([...arr(events),...arr(savedMatches)].filter(e=>e&&(e.event_id??e.id)!==undefined).map(e=>[String(e.event_id??e.id),e])).values()];
  const now=Date.now();
  const upcoming=source.filter(e=>{const t=new Date(eventTime(e)||0).getTime();return Number.isFinite(t)&&t>=now-3*60*60*1000&&t<=now+72*60*60*1000;}).slice(0,30);
  if(!upcoming.length)return Alert.alert('Nu există meciuri de actualizat','Scanează mai întâi meciurile. Actualizarea verifică meciurile din ultimele 3 ore și următoarele 72 de ore.');
  setBusy(true);setProgress('Actualizez online cotele și scorurile pentru '+upcoming.length+' meciuri…');
  try{
   const updated=new Map(source.map(e=>[String(e.event_id??e.id),e]));
   let success=0,failed=0;
   for(let i=0;i<upcoming.length;i++){
    const baseEvent=upcoming[i],id=String(baseEvent.event_id??baseEvent.id);
    setProgress('Actualizare cote și rezultate · '+(i+1)+'/'+upcoming.length+' · '+eventTeams(baseEvent).home+' – '+eventTeams(baseEvent).away);
    try{
     const detail=await request('/events/'+encodeURIComponent(id)+'/markets?affiliate_ids='+encodeURIComponent(BOOKS)+'&main_line=true&hide_closed=true');
     const detailEvent=extractEvents(detail).find(x=>String(x.event_id??x.id??'')===id)||detail?.event||detail?.data?.event||detail?.data;
     if(detailEvent&&typeof detailEvent==='object'){
      const merged={...baseEvent,...detailEvent};
      if(!arr(detailEvent.markets).length)merged.markets=arr(baseEvent.markets);
      updated.set(id,merged);success++;
     }else failed++;
    }catch(e){failed++;if(/429/.test(String(e.message)))throw e;}
   }
   const next=[...updated.values()];
   setEvents(next.filter(e=>eventMarketRows(e).length>0));
   setSavedMatches(next);
   await AsyncStorage.setItem(STORE_MATCHES,JSON.stringify(next));
   const cache=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_SCAN)||'null');
   if(cache&&cache.day===localDayKey()){
    const mergedCache={...cache,events:[...new Map([...arr(cache.events),...next].map(e=>[String(e.event_id??e.id),e])).values()],scannedAt:new Date().toISOString()};
    await AsyncStorage.setItem(STORE_DAILY_SCAN,JSON.stringify(mergedCache));
   }
   const picks=collectPicks(next),rebuilt=buildTickets(picks);
   setTickets(rebuilt);setLastUpdate(new Date().toLocaleString());
   setStatus('Actualizare online terminată: '+success+' meciuri actualizate, '+failed+' fără răspuns nou. Au fost recalculate '+picks.length+' selecții și '+rebuilt.length+' bilete propuse. Biletele deja salvate nu au fost înlocuite.');
  }catch(e){setStatus('Actualizarea online s-a oprit: '+e.message);}
  finally{setProgress('');setBusy(false);}
 };
const openPopularMatches=async()=>{try{await Linking.openURL('https://www.actionnetwork.com/soccer/public-betting');}catch(e){Alert.alert('Sursa nu poate fi deschisă','Deschide manual https://www.actionnetwork.com/soccer/public-betting');}};
  const generateManual=async()=>{if(busy)return;const source=[...new Map([...events,...savedMatches].filter(e=>e&&e.event_id!==undefined).map(e=>[String(e.event_id),e])).values()];if(!source.length){Alert.alert('Nu există meciuri','Scanează mai întâi meciurile și încarcă datele cu cote.');return;}setBusy(true);setProgress('Construiesc biletele din meciurile deja salvate. Nu se apelează API-ul…');try{const picks=collectPicks(source),built=buildTickets(picks);if(!built.length){setTickets([]);setStatus('Nu se poate construi niciun bilet care să respecte simultan cota totală minimă 40, cotele individuale între 1.10 și 1.50 și maximum 30 selecții. Nu au fost inventate selecții.');return;}const added=built.map(t=>({...t,createdAt:new Date().toISOString(),legs:t.legs.map(p=>({...p,state:'pending'}))}));await archiveGeneratedTickets(added);const stored=mergeTicketsUnique([...added,...savedTickets]);setSavedTickets(stored);await AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(stored));setTickets(built);setStatus('Generare manuală terminată: '+built.length+' bilete complete din '+source.length+' meciuri salvate și '+picks.length+' selecții eligibile.');setTab('analiza');}catch(e){setStatus('Eroare la generarea manuală: '+e.message);}finally{setProgress('');setBusy(false);}};
 const deleteAllTickets=()=>{Alert.alert('Ștergi toate biletele?','Vor fi șterse biletele generate și toate cele trei bilete personale salvate pe acest telefon. Istoricul arhivat nu va fi modificat.',[{text:'ANULEAZĂ',style:'cancel'},{text:'ȘTERGE TOATE',style:'destructive',onPress:async()=>{try{setTickets([]);setSavedTickets([]);setSavedMatches([]);setManualTickets([[],[]]);await AsyncStorage.multiRemove([STORE_TICKETS,STORE_MATCHES,STORE_MANUAL_TICKETS]);setStatus('Toate biletele active și selecțiile personale au fost șterse. Istoricul arhivat a fost păstrat.');}catch(e){setStatus('Eroare la ștergerea biletelor: '+e.message);}}}]);};
 const verifySaved=async({silent=false}={})=>{
  const manualLegs=manualTickets.flatMap((legs,ticketIndex)=>arr(legs).map((p,pickIndex)=>({...p,_manualTicket:ticketIndex,_manualPick:pickIndex})));
  if(!savedTickets.length&&!manualLegs.length){if(!silent)Alert.alert('Nu există bilete','Nu ai bilete generate sau manuale de verificat.');return;}
  setBusy(true);setProgress('Verific online rezultatele tuturor biletelor…');
  let checked=0,updatedCount=0,failed=0;
  try{
   const map=new Map(arr(savedMatches).map(e=>[String(e.event_id??e.id),e]));
   const ids=[...new Set([...savedTickets.flatMap(t=>arr(t.legs).map(p=>String(p.eventId))),...manualLegs.map(p=>String(p.eventId))].filter(x=>x&&x!=='undefined'&&x!=='null'))];
   for(let i=0;i<ids.length;i++){
    const id=ids[i];
    setProgress('Verific meciul '+(i+1)+'/'+ids.length+' · '+id);
    try{
     const detail=await request('/events/'+encodeURIComponent(id)+'/markets?affiliate_ids='+encodeURIComponent(BOOKS)+'&main_line=true&hide_closed=false');
     const found=extractEvents(detail).find(e=>String(e.event_id??e.id)===id)||detail?.event||detail?.data?.event||detail?.data;
     if(found&&typeof found==='object'){
      const old=map.get(id)||{};
      const merged={...old,...found,event_id:found.event_id??found.id??old.event_id??id};
      if(!arr(merged.markets).length)merged.markets=arr(old.markets);
      if(found.score||found.event_status||found.status||found.score_home!==undefined||found.score_away!==undefined){map.set(id,merged);checked++;}else{map.set(id,merged);failed++;}
     }else failed++;
    }catch(e){failed++;if(/429/.test(String(e.message)))throw e;}
   }
   // If TheRundown has no final score (or half-time data is needed), use the saved API-Football key as a batched fallback.
   const allTicketLegs=[...savedTickets.flatMap(t=>arr(t.legs)),...manualLegs];
   const apiRefs=[];
   for(const id of ids){
    const legs=allTicketLegs.filter(p=>String(p.eventId)===id);
    const q=scoreInfo(map.get(id));
    const needsHalf=legs.some(p=>/(first half|1st half|half time|halftime|second half|2nd half|ht\/ft|half time\/full time)/.test(norm(p.market)+' '+norm(p.period)));
    if(!q.final||(needsHalf&&(!Number.isFinite(q.halfH)||!Number.isFinite(q.halfA)))){
     const fixtureId=legs.find(p=>p.footballFixtureId)?.footballFixtureId;
     if(fixtureId)apiRefs.push({eventId:id,fixtureId:String(fixtureId)});
    }
   }
   if(footballKey.trim()&&apiRefs.length){
    const cacheKey='api_football_result_cache_v1',usageKey='api_football_result_usage_'+localDayKey();
    let cache={},used=Number(await AsyncStorage.getItem(usageKey)||0);
    try{cache=JSON.parse(await AsyncStorage.getItem(cacheKey)||'{}')||{};}catch{}
    const now=Date.now(),apiRows=new Map(),toFetch=[];
    for(const ref of apiRefs){
     const saved=cache[ref.fixtureId],savedAt=Date.parse(saved?.savedAt||''),short=saved?.row?.fixture?.status?.short||'';
     const ttl=['FT','AET','PEN','AWD','WO'].includes(short)?24*60*60*1000:30*60*1000;
     if(saved?.row&&Number.isFinite(savedAt)&&now-savedAt<ttl)apiRows.set(ref.fixtureId,saved.row);
     else toFetch.push(ref);
    }
    const chunks=[];
    for(let i=0;i<toFetch.length;i+=20)chunks.push(toFetch.slice(i,i+20));
    for(const chunk of chunks){
     if(used>=10)break;
     try{
      const fixtureIds=chunk.map(x=>x.fixtureId);
      const response=await fetch('https://v3.football.api-sports.io/fixtures?ids='+encodeURIComponent(fixtureIds.join('-')),{headers:{'x-apisports-key':footballKey.trim(),'Accept':'application/json'}});
      const body=await response.json();
      if(!response.ok||Object.keys(body.errors||{}).length)throw new Error(JSON.stringify(body.errors||('HTTP '+response.status)));
      for(const row of arr(body.response)){
       const fixtureId=String(row.fixture?.id??'');
       if(fixtureId){cache[fixtureId]={savedAt:new Date().toISOString(),row};apiRows.set(fixtureId,row);}
      }
      used++;await AsyncStorage.setItem(usageKey,String(used));await AsyncStorage.setItem(cacheKey,JSON.stringify(cache));
     }catch(apiError){setFootballStatus('Verificarea API-Football nu a reușit: '+apiError.message);if(/429|rate limit/i.test(String(apiError.message)))break;}
    }
    for(const ref of apiRefs){
     const row=apiRows.get(ref.fixtureId);
     if(!row)continue;
     const old=map.get(ref.eventId)||{};
     const merged=mergeApiFootballFixture(old,row);
     map.set(ref.eventId,merged);
     const q=scoreInfo(merged);
     if(q.final&&Number.isFinite(q.h)&&Number.isFinite(q.a)){checked++;if(failed>0)failed--;}
    }
    if(apiRows.size)setFootballStatus('API-Football a verificat '+apiRows.size+' meciuri suplimentare pentru scor final și pauză. Solicitări de rezultate folosite azi: '+used+'/10.');
   }
   if(footballKey.trim()){
    const statsRefs=[];
    for(const id of ids){
     const legs=allTicketLegs.filter(p=>String(p.eventId)===id);
     const needsStats=legs.some(p=>/(corner|card|booking|offside|save)/.test(norm(p.market))&&!/(first half|1st half|half time|second half|2nd half)/.test(norm(p.market)+' '+norm(p.period)));
     const q=scoreInfo(map.get(id));
     const fixtureId=legs.find(p=>p.footballFixtureId)?.footballFixtureId;
     if(needsStats&&q.final&&fixtureId&&!map.get(id)?.apiStats)statsRefs.push({eventId:id,fixtureId:String(fixtureId)});
    }
    const uniqueStatsRefs=[...new Map(statsRefs.map(x=>[x.fixtureId,x])).values()];
    if(uniqueStatsRefs.length){
     const cacheKey='api_football_stats_cache_v1',usageKey='api_football_stats_usage_'+localDayKey();
     let cache={},used=Number(await AsyncStorage.getItem(usageKey)||0);
     try{cache=JSON.parse(await AsyncStorage.getItem(cacheKey)||'{}')||{};}catch{}
     let updated=0;
     for(const ref of uniqueStatsRefs){
      let rows=null;const saved=cache[ref.fixtureId],savedAt=Date.parse(saved?.savedAt||'');
      if(saved&&Number.isFinite(savedAt)&&Date.now()-savedAt<24*60*60*1000)rows=saved.rows;
      else if(used<2){
       try{
        const response=await fetch('https://v3.football.api-sports.io/fixtures/statistics?fixture='+encodeURIComponent(ref.fixtureId),{headers:{'x-apisports-key':footballKey.trim(),'Accept':'application/json'}});
        const body=await response.json();
        if(!response.ok||Object.keys(body.errors||{}).length)throw new Error(JSON.stringify(body.errors||('HTTP '+response.status)));
        rows=arr(body.response);cache[ref.fixtureId]={savedAt:new Date().toISOString(),rows};used++;updated++;
        await AsyncStorage.setItem(cacheKey,JSON.stringify(cache));await AsyncStorage.setItem(usageKey,String(used));
       }catch(statsError){setFootballStatus('Statisticile API-Football nu au putut fi încărcate: '+statsError.message);if(/429|rate limit/i.test(String(statsError.message)))break;}
      }
      if(rows){
       for(const eventId of ids){
        const legs=allTicketLegs.filter(p=>String(p.eventId)===eventId);
        if(!legs.some(p=>String(p.footballFixtureId||'')===ref.fixtureId))continue;
        map.set(eventId,mergeApiFootballStatistics(map.get(eventId)||{},rows));
       }
      }
     }
     if(updated)setFootballStatus('API-Football a încărcat statistici pentru '+updated+' meciuri (cornere, cartonașe, șuturi, ofsaid, parade). Solicitări statistici azi: '+used+'/2.');
    }
   }
   if(footballKey.trim()){
    const playerRefs=[];
    for(const id of ids){
     const legs=allTicketLegs.filter(p=>String(p.eventId)===id);
     const needsPlayers=legs.some(p=>/player/.test(norm(p.market)));
     const q=scoreInfo(map.get(id));
     const fixtureId=legs.find(p=>p.footballFixtureId)?.footballFixtureId;
     if(needsPlayers&&q.final&&fixtureId&&!map.get(id)?.apiPlayerStats)playerRefs.push({eventId:id,fixtureId:String(fixtureId)});
    }
    const uniquePlayerRefs=[...new Map(playerRefs.map(x=>[x.fixtureId,x])).values()];
    if(uniquePlayerRefs.length){
     const cacheKey='api_football_players_cache_v1',usageKey='api_football_players_usage_'+localDayKey();
     let cache={},used=Number(await AsyncStorage.getItem(usageKey)||0);
     try{cache=JSON.parse(await AsyncStorage.getItem(cacheKey)||'{}')||{};}catch{}
     let updated=0;
     for(const ref of uniquePlayerRefs){
      let rows=null;const saved=cache[ref.fixtureId],savedAt=Date.parse(saved?.savedAt||'');
      if(saved&&Number.isFinite(savedAt)&&Date.now()-savedAt<24*60*60*1000)rows=saved.rows;
      else if(used<2){
       try{
        const response=await fetch('https://v3.football.api-sports.io/fixtures/players?fixture='+encodeURIComponent(ref.fixtureId),{headers:{'x-apisports-key':footballKey.trim(),'Accept':'application/json'}});
        const body=await response.json();
        if(!response.ok||Object.keys(body.errors||{}).length)throw new Error(JSON.stringify(body.errors||('HTTP '+response.status)));
        rows=arr(body.response);cache[ref.fixtureId]={savedAt:new Date().toISOString(),rows};used++;updated++;
        await AsyncStorage.setItem(cacheKey,JSON.stringify(cache));await AsyncStorage.setItem(usageKey,String(used));
       }catch(playerError){setFootballStatus('Statisticile jucătorilor API-Football nu au putut fi încărcate: '+playerError.message);if(/429|rate limit/i.test(String(playerError.message)))break;}
      }
      if(rows){
       for(const eventId of ids){
        const legs=allTicketLegs.filter(p=>String(p.eventId)===eventId);
        if(!legs.some(p=>String(p.footballFixtureId||'')===ref.fixtureId))continue;
        map.set(eventId,mergeApiFootballPlayers(map.get(eventId)||{},rows));
       }
      }
     }
     if(updated)setFootballStatus('API-Football a încărcat statistici individuale pentru '+updated+' meciuri. Solicitări jucători azi: '+used+'/2.');
    }
   }
   const allMatches=[...map.values()];
   const next=savedTickets.map(t=>({...t,legs:arr(t.legs).map(p=>{const e=map.get(String(p.eventId));return e?{...p,state:settlePick(p,e)}:p;})}));
   const nextManual=cleanExpiredManualTickets([0,1].map(i=>arr(manualTickets[i]).map(p=>{const e=map.get(String(p.eventId));return e?{...p,state:settlePick(p,e)}:{...p,state:p.state||'pending'};})));
   const kept=cleanExpiredTickets(next),matches=pruneMatches(allMatches,[...kept,{legs:nextManual.flat()}]);
   const archived=JSON.parse(await AsyncStorage.getItem('history')||'[]');
   const refreshedArchive=archived.map(batch=>({...batch,tickets:arr(batch.tickets).map(t=>next.find(x=>ticketSignature(x)===ticketSignature(t))||t)}));
   await AsyncStorage.multiSet([[STORE_TICKETS,JSON.stringify(kept)],[STORE_MATCHES,JSON.stringify(matches)],[STORE_MANUAL_TICKETS,JSON.stringify(nextManual)],['history',JSON.stringify(refreshedArchive)]]);
   setSavedTickets(kept);setSavedMatches(matches);setManualTickets(nextManual);setHistory(refreshedArchive);
   const won=next.filter(t=>ticketState(t)==='won').length+nextManual.filter(x=>x.length&&ticketState({legs:x})==='won').length;
   const lost=next.filter(t=>ticketState(t)==='lost').length+nextManual.filter(x=>x.length&&ticketState({legs:x})==='lost').length;
   const pending=next.filter(t=>ticketState(t)==='pending').length+nextManual.filter(x=>x.length&&ticketState({legs:x})==='pending').length;
   setProgress('');
   setStatus('Verificare terminată: '+ids.length+' meciuri · '+checked+' cu date de scor/status · '+failed+' fără rezultat disponibil. Bilete: '+won+' câștigate, '+lost+' pierdute, '+pending+' încă în așteptare. '+(failed?'Reîncearcă verificarea când sursa publică rezultatele.':'Toate meciurile au fost interogate online.'));
  }catch(e){setProgress('');setStatus('Verificare întreruptă: '+e.message+'. Rezultatele deja primite au fost păstrate la următoarea verificare.');}
  finally{setBusy(false);}
 };
 const runAutoVerify=async()=>{
  if(autoVerifyRunningRef.current||busy||Date.now()-lastAutoVerifyRef.current<10*60*1000)return;
  if(!savedTickets.length&&!manualTickets.some(x=>arr(x).length))return;
  lastAutoVerifyRef.current=Date.now();autoVerifyRunningRef.current=true;
  try{await verifySaved({silent:true});}finally{autoVerifyRunningRef.current=false;}
 };
 useEffect(()=>{
  let alive=true;
  const initial=setTimeout(()=>{if(alive)runAutoVerify();},15000);
  const interval=setInterval(()=>{if(alive)runAutoVerify();},30*60*1000);
  const subscription=AppState.addEventListener('change',state=>{if(state==='active'&&alive)runAutoVerify();});
  return ()=>{alive=false;clearTimeout(initial);clearInterval(interval);subscription?.remove?.();};
 },[savedTickets,manualTickets,footballKey,busy]);
 const dotColor=s=>s==='won'?'#35d17b':s==='lost'?'#ff5252':s==='void'?'#aab4c0':'#ffd34e';
 const dotLabel=s=>s==='won'?'CÂȘTIGAT':s==='lost'?'PIERDUT':s==='void'?'ANULAT':'ÎN AȘTEPTARE';
 const archiveGeneratedTickets=async(added)=>{if(!arr(added).length)return;const old=JSON.parse(await AsyncStorage.getItem('history')||'[]');const known=new Set(old.flatMap(b=>arr(b.tickets).map(ticketSignature)));const fresh=added.filter(t=>!known.has(ticketSignature(t)));if(!fresh.length)return;const next=[{savedAt:new Date().toISOString(),tickets:fresh},...old].slice(0,2000);await AsyncStorage.setItem('history',JSON.stringify(next));setHistory(next);};
 const totalEvents=events.length;
 return <SafeAreaView style={styles.safe}><View style={styles.header}><Text style={styles.brand}>AI HUB FOTBAL</Text><Text style={styles.sub}>ANALIZĂ DATE · PROBABILITĂȚI · INTELIGENȚĂ FOTBALISTICĂ</Text></View>
  {tab!=='hub'&&<View style={styles.pageNav}><Pressable onPress={()=>setTab('hub')} style={styles.homeButton}><Text style={styles.homeButtonText}>‹ CENTRUL AI HUB</Text></Pressable><Text style={styles.pageName}>{({analiza:'CENTRU AI',populare:'MECIURI POPULARE',meciuri:'MECIURI ȘI PIEȚE',bilete:'BILETE AI',istoric:'PERFORMANȚĂ',setari:'CONFIGURARE',matei:'MATEI · ASISTENT VOCAL'})[tab]||'AI HUB FOTBAL'}</Text></View>}
  <ScrollView contentContainerStyle={styles.content}>
  {tab==='hub'&&<><View style={styles.hubIntro}><Text style={styles.hubIntroTitle}>CENTRUL TĂU DE ANALIZĂ</Text><Text style={styles.hubIntroText}>Fotbalul, explicat prin date. Meciuri, cote reale și estimări transparente.</Text></View><View style={styles.hubGrid}>
  <Pressable style={[styles.hubTile,styles.tileMint]} onPress={()=>setTab('analiza')}><Text style={styles.tileIcon}>✦</Text><Text style={styles.tileTitle}>CENTRU AI</Text><Text style={styles.tileDesc}>Analiză și probabilități</Text></Pressable>
  <Pressable style={[styles.hubTile,styles.tileGold]} onPress={()=>setTab('meciuri')}><Text style={styles.tileIcon}>▦</Text><Text style={styles.tileTitle}>MECIURI</Text><Text style={styles.tileDesc}>Astăzi și următoarele 7 zile</Text></Pressable>
  <Pressable style={[styles.hubTile,styles.tileBlue]} onPress={()=>setTab('meciuri')}><Text style={styles.tileIcon}>▥</Text><Text style={styles.tileTitle}>PIEȚE</Text><Text style={styles.tileDesc}>Piețe, cote și selecții disponibile</Text></Pressable>
  <Pressable style={[styles.hubTile,styles.tilePurple]} onPress={()=>setTab('bilete')}><Text style={styles.tileIcon}>▣</Text><Text style={styles.tileTitle}>BILETE AI</Text><Text style={styles.tileDesc}>Bilete generate și manuale</Text></Pressable>
  <Pressable style={[styles.hubTile,styles.tileGold]} onPress={()=>setTab('istoric')}><Text style={styles.tileIcon}>★</Text><Text style={styles.tileTitle}>PERFORMANȚĂ</Text><Text style={styles.tileDesc}>Rezultate și evoluția analizelor</Text></Pressable>
  <Pressable style={[styles.hubTile,styles.tileMint]} onPress={()=>setTab('setari')}><Text style={styles.tileIcon}>⚙</Text><Text style={styles.tileTitle}>CONFIGURARE</Text><Text style={styles.tileDesc}>Surse API și actualizări</Text></Pressable>
  <Pressable style={[styles.hubTile,styles.tilePurple]} onPress={()=>setTab('matei')}><Text style={styles.tileIcon}>🎙</Text><Text style={styles.tileTitle}>MATEI · ASISTENT VOCAL</Text><Text style={styles.tileDesc}>Vorbește cu AI HUB în română</Text></Pressable>
  </View><View style={styles.hubFooter}><Text style={styles.hubFooterTitle}>DATE REALE. ESTIMĂRI TRANSPARENTE.</Text><Text style={styles.hubFooterText}>AI HUB nu inventează cote și nu promite câștiguri. Analizele depind de datele disponibile prin sursele conectate.</Text></View></>}
 {tab==='analiza'&&<><View style={styles.ticket}><Text style={styles.ticketTitle}>CONECTARE THE RUNDOWN API v2</Text><Text style={styles.note}>Introdu cheia API aici, direct pe această pagină. Cheia se salvează numai pe telefonul tău.</Text><TextInput value={key} onChangeText={setKey} placeholder="Lipește cheia TheRundown API v2" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input}/><Pressable style={styles.primary} onPress={saveKey}><Text style={styles.primaryText}>{saved?'ACTUALIZEAZĂ CHEIA API':'SALVEAZĂ CHEIA API'}</Text></Pressable><Text style={styles.pickProb}>{saved?'Cheia este salvată pe acest telefon.':'Cheia nu este salvată. Fără ea, aplicația nu poate descărca meciuri.'}</Text></View><View style={styles.hero}><Text style={styles.heroTitle}>Selecții cu cote mici și probabilitate ridicată</Text><Text style={styles.heroText}>Prioritate: probabilitate estimată descrescător · cote individuale 1,10–1,50 · maximum 30 selecții/bilet · țintă cotă totală 40 · maximum 4 bilete automate · maximum 2 apariții/meci.</Text></View>
 <View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNum}>{catalogCount}</Text><Text style={styles.metricLabel}>PIEȚE API</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{eligibleCount}</Text><Text style={styles.metricLabel}>ELIGIBILE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{totalEvents}</Text><Text style={styles.metricLabel}>MECIURI</Text></View></View>
 <Text style={styles.status}>{status}</Text>{busy?<><ActivityIndicator size="large" color="#46d18a" style={{margin:20}}/><Text style={styles.status}>{progress||"Se caută…"}</Text></>:<><Pressable style={styles.primary} onPress={loadCatalog}><Text style={styles.primaryText}>1. ÎNCARCĂ CATALOGUL API</Text></Pressable><Pressable style={styles.secondary} onPress={analyze}><Text style={styles.secondaryText}>2. SCANEAZĂ ȘI SALVEAZĂ MECIURILE</Text></Pressable><Pressable style={styles.primary} onPress={generateManual}><Text style={styles.primaryText}>3. GENEREAZĂ BILETE MANUAL</Text></Pressable><Pressable style={styles.secondary} onPress={refreshOdds} disabled={busy}><Text style={styles.secondaryText}>4. ACTUALIZEAZĂ COTELE ȘI REZULTATELE ONLINE</Text></Pressable><Pressable style={styles.secondary} onPress={openPopularMatches}><Text style={styles.secondaryText}>5. CELE MAI PARIATE MECIURI DE PE INTERNET</Text></Pressable></>}
 <Text style={styles.note}>Aplicația filtrează exclusiv competiții europene de fotbal. Catalogul de piețe al API este comun; se folosesc numai piețele eligibile pentru evenimentele europene returnate de API. Ținta este minimum 40 de piețe reale, dacă planul și competiția le oferă. Biletele se generează numai la cerere și ordonează selecțiile după probabilitatea estimată descrescător și acceptă automat numai cote 1,10–1,50; nu folosește cote peste 1,50 și nu repetă bilete identice. Sunt luate în calcul toate piețele reale returnate de API. Afișăm separat probabilitatea pieței și estimarea modelului Poisson-Dixon-Coles acolo unde există date istorice; nu inventăm estimări pentru piețele fără model. Generarea manuală folosește exclusiv meciurile și cotele deja salvate, fără apel API. Nu sunt fabricate cote sau probabilități.</Text>
 {tickets.length>0&&<><Text style={styles.section}>4 BILETE GENERATE · ȘANSE ESTIMATE</Text>{tickets.map(t=><View key={'generated-'+t.id} style={styles.ticket}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>BILET {t.id}</Text><Text style={styles.total}>COTĂ {Number(t.total).toFixed(2)}</Text></View><Text style={styles.ticketChance}>ȘANSĂ ESTIMATĂ BILET: {pct(ticketProbability(t),4)} (calcul orientativ, presupune selecții independente)</Text>{t.legs.map((p,j)=><View key={j} style={styles.pick}><Text style={styles.pickMatch}>{p.match}</Text><Text style={styles.pickChoice}>{p.selection} · cotă reală {p.odd.toFixed(2)}</Text><Text style={styles.pickProb}>Probabilitate piață: {pct(p.marketProb??p.prob,2)} · {p.when?new Date(p.when).toLocaleString():'dată indisponibilă'} · {bookmakerName(p.book)}</Text>{Number.isFinite(Number(p.modelProb))&&<Text style={styles.pickProb}>Estimare AI Poisson-Dixon-Coles: {pct(p.modelProb,2)} · {Number(p.modelCalibration?.sampleCount||0)} rezultate evaluate · {Number(p.modelCalibration?.calibratedBins||0)} clase calibrate</Text>}{Number.isFinite(Number(p.apiFootballProb))&&<Text style={styles.pickProb}>Estimare API-Football: {pct(p.apiFootballProb,2)}</Text>}</View>)}</View>)}</>}{lastUpdate?<Text style={styles.muted}>Ultima analiză: {lastUpdate}</Text>:null}</>}
 {tab==='populare'&&(()=>{const list=[...new Map([...events,...savedMatches].filter(e=>e&&e.event_id!==undefined).map(e=>[String(e.event_id),e])).values()].map(e=>({...e,_stats:eventMarketStats(e)})).sort((a,b)=>b._stats.selectionCount-a._stats.selectionCount||b._stats.marketCount-a._stats.marketCount||new Date(eventTime(a)||0)-new Date(eventTime(b)||0));return <><Text style={styles.section}>EVENIMENTE POPULARE ȘI PIEȚE DISPONIBILE</Text><Text style={styles.note}>Pentru popularitatea reală, deschide sursa de statistici publice. Lista de mai jos arată meciurile scanate de AI HUB, ordonate după numărul de piețe și selecții cu cote returnate de API — nu după numărul de bilete plasate.</Text><Pressable style={styles.primary} onPress={openPopularMatches}><Text style={styles.primaryText}>VEZI CELE MAI PARIATE MECIURI PE INTERNET</Text></Pressable><Text style={styles.note}>Action Network poate afișa procentele de bilete, procentele de bani și numărul total de tichete pentru meciurile unde datele sunt disponibile. Aceste statistici sunt externe și nu reprezintă o recomandare de pariu.</Text><Text style={styles.section}>MECIURI CU CELE MAI MULTE OPȚIUNI</Text>{list.length?list.map(e=>{const teams=eventTeams(e);return <View key={'popular-'+String(e.event_id)} style={styles.matchCard}><Text style={styles.ticketTitle}>{teams.home} – {teams.away}</Text><Text style={styles.pickProb}>{eventTime(e)?new Date(eventTime(e)).toLocaleString():'Data indisponibilă'} · {e._stats.marketCount} piețe · {e._stats.selectionCount} selecții cu cote</Text><Pressable style={styles.manualAddButton} onPress={()=>{setSelectedEventId(String(e.event_id));setTab('meciuri');}}><Text style={styles.manualAddText}>VEZI TOATE PARIURILE MECIULUI</Text></Pressable></View>; }):<Text style={styles.status}>Nu există încă meciuri scanate. Intră în ANALIZĂ și pornește scanarea.</Text>}</>;})()} {tab==='meciuri'&&(()=>{const list=[...new Map([...events,...savedMatches].filter(e=>e&&e.event_id!==undefined).map(e=>[String(e.event_id),e])).values()].sort((a,b)=>new Date(eventTime(a)||0)-new Date(eventTime(b)||0));const selected=list.find(e=>String(e.event_id)===String(selectedEventId));if(selected){const teams=eventTeams(selected),rows=eventMarketRows(selected);const grouped=[...new Set(rows.map(r=>r.market))];return <><Pressable style={styles.backButton} onPress={()=>setSelectedEventId(null)}><Text style={styles.secondaryText}>← ÎNAPOI LA LISTA MECIURILOR</Text></Pressable><Text style={styles.section}>{teams.home} – {teams.away}</Text><Text style={styles.note}>{eventTime(selected)?new Date(eventTime(selected)).toLocaleString():'Data indisponibilă'} · {grouped.length} piețe · {rows.length} cote disponibile</Text>{grouped.length?grouped.map((name,i)=><View key={name+'-'+i} style={styles.ticket}><Text style={styles.ticketTitle}>{marketCategory(name)} · {name}</Text>{rows.filter(r=>r.market===name).map((r,j)=><View key={j} style={styles.pick}><Text style={styles.pickMatch}>{r.selection}{r.line!==''?' · '+r.line:''}</Text><Text style={styles.pickChoice}>Cotă reală: {r.odd.toFixed(2)} · {r.prob===null?'Probabilitate indisponibilă (nu există toate rezultatele pieței)':('Probabilitate fără marjă: '+pct(r.prob,2))}</Text><Text style={styles.pickProb}>Sursă cote: {bookmakerName(r.book)}</Text><View style={styles.manualAddRow}><Pressable style={styles.manualAddButton} onPress={()=>addManualPick(0,{eventId:selected.event_id,match:teams.home+' – '+teams.away,selection:r.selection+(r.line!==''?' '+r.line:''),odd:r.odd,prob:r.prob,when:eventTime(selected),market:r.market,book:r.book,state:'pending'})}><Text style={styles.manualAddText}>＋ BILET 1</Text></Pressable><Pressable style={styles.manualAddButton} onPress={()=>addManualPick(1,{eventId:selected.event_id,match:teams.home+' – '+teams.away,selection:r.selection+(r.line!==''?' '+r.line:''),odd:r.odd,prob:r.prob,when:eventTime(selected),market:r.market,book:r.book,state:'pending'})}><Text style={styles.manualAddText}>＋ BILET 2</Text></Pressable></View></View>)}</View>):<Text style={styles.status}>API-ul nu a returnat cote pentru acest meci.</Text>}</>;}return <><Text style={styles.section}>MECIURI GĂSITE</Text><Text style={styles.note}>Apasă pe un meci pentru a vedea toate piețele și cotele returnate de API. Meciurile scanate rămân salvate local pentru verificarea piețelor și a biletelor.</Text>{list.length?list.map(e=>{const teams=eventTeams(e),count=eventMarketRows(e).length;return <Pressable key={String(e.event_id)} style={styles.matchCard} onPress={()=>setSelectedEventId(String(e.event_id))}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>{teams.home} – {teams.away}</Text><Text style={styles.matchArrow}>›</Text></View><Text style={styles.pickProb}>{eventTime(e)?new Date(eventTime(e)).toLocaleString():'Data indisponibilă'} · {arr(e.markets).length} piețe · {count} cote</Text></Pressable>; }):<Text style={styles.status}>Nu există meciuri salvate. Intră în ANALIZĂ și scanează meciurile.</Text>}</>})()} {tab==='bilete'&&<><Text style={styles.section}>BILETELE MELE · 2 BILETE MANUALE</Text><Pressable style={styles.removeManualButton} onPress={deleteAllTickets}><Text style={styles.removeManualText}>ȘTERGE TOATE BILETELE</Text></Pressable><Text style={styles.note}>Calculator independent: caută meciul direct online în competițiile europene, indiferent dacă AI HUB l-a selectat sau nu. Introdu echipele și data exactă; se cer apoi piețele și cotele disponibile de la TheRundown.</Text>
 <View style={styles.ticket}>
  <Text style={styles.ticketTitle}>CALCULATOR DE MECIURI · COTE ȘI PROBABILITĂȚI</Text>
  <TextInput value={manualMatchQuery} onChangeText={setManualMatchQuery} placeholder="Ex.: Arsenal Chelsea" placeholderTextColor="#8491a4" autoCapitalize="words" style={styles.input}/>
  <TextInput value={manualMatchDate} onChangeText={setManualMatchDate} placeholder="Data meciului: AAAA-LL-ZZ" placeholderTextColor="#8491a4" autoCapitalize="none" style={styles.input}/>
  <Pressable style={styles.primary} onPress={searchManualMatch} disabled={busy}><Text style={styles.primaryText}>CAUTĂ MECIUL PE INTERNET</Text></Pressable>
  <Text style={styles.status}>{busy?(progress||manualCalcStatus):manualCalcStatus}</Text>
  {manualCalcMatches.length>0&&<><Text style={styles.note}>Alege meciul corect:</Text>{manualCalcMatches.map(x=>{const id=String(x.event.event_id??x.event.id);return <Pressable key={'calc-'+id} style={[styles.matchCard,manualCalcSelectedId===id&&{borderColor:'#ffe27a',borderWidth:2}]} onPress={()=>setManualCalcSelectedId(id)}><Text style={styles.ticketTitle}>{x.teams.home} – {x.teams.away}</Text><Text style={styles.pickProb}>{eventTime(x.event)?new Date(eventTime(x.event)).toLocaleString():'Dată indisponibilă'} · {eventMarketRows(x.event).length} cote disponibile</Text></Pressable>;})}</>}
  {manualCalcSelectedId&&(()=>{const chosen=manualCalcMatches.find(x=>String(x.event.event_id??x.event.id)===manualCalcSelectedId)?.event;if(!chosen)return null;const rows=eventMarketRows(chosen,{includeAll:true,allowAnyOdds:true});const grouped=[...new Set(rows.map(r=>r.market))];return <>{chosen.matchIntelligence?.model&&<View style={styles.ticket}>
 <Text style={styles.section}>MODEL AI · POISSON / DIXON-COLES</Text>
 <Text style={styles.pickChoice}>Goluri estimate: {chosen.matchIntelligence.model.expectedGoals?.home??'—'} – {chosen.matchIntelligence.model.expectedGoals?.away??'—'} · total {chosen.matchIntelligence.model.expectedGoals?.total??'—'}</Text>
 <Text style={styles.pickProb}>1X2: 1 {pct(chosen.matchIntelligence.model.oneXTwo?.home,1)} · X {pct(chosen.matchIntelligence.model.oneXTwo?.draw,1)} · 2 {pct(chosen.matchIntelligence.model.oneXTwo?.away,1)}</Text>
 <Text style={styles.pickProb}>GG: Da {pct(chosen.matchIntelligence.model.btts?.yes,1)} · Nu {pct(chosen.matchIntelligence.model.btts?.no,1)}</Text>
 <Text style={styles.pickProb}>Intervale: {['1-3','1-4','1-5','2-4','2-5','2-6','3-5','3-6'].map(k=>k+' '+pct(chosen.matchIntelligence.model.goalIntervals?.[k],0)).join(' · ')}</Text>
 <Text style={styles.pickProb}>Istoric evaluat: {Number(chosen.matchIntelligence.model.modelCalibration?.sampleCount||0)} selecții · clase calibrate: {Number(chosen.matchIntelligence.model.modelCalibration?.calibratedBins||0)}</Text><Text style={styles.pickProb}>Formă: {Number(chosen.matchIntelligence.model.modelContext?.homeRecentVenueMatches||0)} meciuri acasă · {Number(chosen.matchIntelligence.model.modelContext?.awayRecentVenueMatches||0)} în deplasare · {Number(chosen.matchIntelligence.model.modelContext?.leagueResults||0)} rezultate în ligă</Text>
 </View>}
 {chosen.matchIntelligence?.apiFootballPrediction?.predictions&&<View style={styles.ticket}>
 <Text style={styles.section}>API-FOOTBALL · A DOUA OPINIE</Text>
 <Text style={styles.pickProb}>1: {chosen.matchIntelligence.apiFootballPrediction.predictions.percent?.home||'—'} · X: {chosen.matchIntelligence.apiFootballPrediction.predictions.percent?.draw||'—'} · 2: {chosen.matchIntelligence.apiFootballPrediction.predictions.percent?.away||'—'}</Text>
 <Text style={styles.pickProb}>Recomandare provider: {chosen.matchIntelligence.apiFootballPrediction.predictions.advice||'indisponibilă'} · câștigător estimat: {chosen.matchIntelligence.apiFootballPrediction.predictions.winner?.name||'nedeterminat'}</Text>
 </View>}
 <Pressable onPress={()=>setShowMarketCatalog(v=>!v)}><Text style={styles.section}>CATALOG THE RUNDOWN · {arr(markets).filter(x=>!isForbiddenMarket(x.name||x.market_name||x.description,x.market_id??x.id)).length} PIEȚE FĂRĂ HANDICAP · {showMarketCatalog?'ASCUNDE':'AFIȘEAZĂ'}</Text></Pressable>
 {showMarketCatalog&&<View style={styles.ticket}>
  <Text style={styles.note}>Lista vine din catalogul dinamic TheRundown. Marcăm separat piețele pentru care acest meci are cote efective; piețele fără cote nu sunt inventate. Planul Free poate limita cotele la liniile principale; piețele alternative și pariurile pe jucători depind de plan și de acoperirea competiției.</Text>
  {arr(markets).filter(x=>!isForbiddenMarket(x.name||x.market_name||x.description,x.market_id??x.id)).map(item=>{const id=item.market_id??item.id;const name=item.name||item.market_name||item.description||('Piață '+id);const available=rows.some(r=>String(r.marketId)===String(id));return <Text key={String(id)} style={styles.pickProb}>{name} · {available?'COTE DISPONIBILE':'fără cote returnate pentru acest meci'}</Text>;})}
 </View>}
 <Text style={styles.section}>PIEȚE ȘI PARIURI DISPONIBILE</Text><Text style={styles.note}>Probabilitatea fără marjă este afișată când toate rezultatele acelei piețe sunt disponibile pentru același bookmaker și aceeași linie. În rest este afișată probabilitatea implicită 1/cotă.</Text>{grouped.map((marketName,i)=><View key={'calc-market-'+i} style={styles.ticket}><Text style={styles.ticketTitle}>{marketName}</Text>{rows.filter(r=>r.market===marketName).map((r,j)=><View key={'calc-row-'+i+'-'+j} style={styles.pick}><Text style={styles.pickMatch}>{r.selection}{r.line!==''?' · '+r.line:''}</Text><Text style={styles.pickChoice}>Cotă: {r.odd.toFixed(2)} · Șansă piață {Number.isFinite(r.prob)?'fără marjă':'implicită'}: {pct(Number.isFinite(r.prob)?r.prob:1/r.odd,2)}</Text>{Number.isFinite(Number(r.modelProb))&&<Text style={styles.pickProb}>Estimare AI Poisson-Dixon-Coles: {pct(r.modelProb,2)} · {Number(r.modelCalibration?.sampleCount||0)} rezultate evaluate · {Number(r.modelCalibration?.calibratedBins||0)} clase calibrate</Text>}{Number.isFinite(Number(r.apiFootballProb))&&<Text style={styles.pickProb}>Estimare API-Football: {pct(r.apiFootballProb,2)}</Text>}<Text style={styles.pickProb}>Sursă: {bookmakerName(r.book)}</Text><View style={styles.manualAddRow}><Pressable style={styles.manualAddButton} onPress={()=>addCalculatorSelection(0,chosen,r)}><Text style={styles.manualAddText}>＋ BILET MANUAL 1</Text></Pressable><Pressable style={styles.manualAddButton} onPress={()=>addCalculatorSelection(1,chosen,r)}><Text style={styles.manualAddText}>＋ BILET MANUAL 2</Text></Pressable></View></View>)}</View>)}</>;})()}
 </View>{manualTickets.map((legs,i)=>{const total=legs.reduce((v,p)=>v*(Number(p.odd)||1),1);return <View key={'manual-'+i} style={styles.ticket}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>{'BILET MANUAL '+(i+1)} · {legs.length} selecții</Text><Text style={styles.total}>COTĂ {total.toFixed(2)}</Text></View>{legs.length?legs.map((p,j)=><View key={j} style={styles.pick}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={[styles.dot,{backgroundColor:dotColor(p.state||'pending')}]}/><Text style={styles.pickMatch}>{p.match}</Text></View><Text style={styles.pickProb}>{dotLabel(p.state||'pending')}</Text><Text style={styles.pickChoice}>{p.market}: {p.selection} · cotă {Number(p.odd).toFixed(2)}</Text><Text style={styles.pickProb}>Șansă piață: {p.prob!==null&&p.prob!==undefined&&Number.isFinite(Number(p.prob))?pct(Number(p.prob),2):pct(1/Number(p.odd),2)} · {p.probMethod==='no-vig'?'fără marjă':'implicită'}</Text>{Number.isFinite(Number(p.modelProb))&&<Text style={styles.pickProb}>Estimare AI: {pct(p.modelProb,2)} · {Number(p.modelCalibration?.sampleCount||0)} rezultate evaluate</Text>}{Number.isFinite(Number(p.apiFootballProb))&&<Text style={styles.pickProb}>Estimare API-Football: {pct(p.apiFootballProb,2)}</Text>}<Text style={styles.pickProb}>{p.when?new Date(p.when).toLocaleString():'dată indisponibilă'} · {bookmakerName(p.book)}</Text><Pressable style={styles.removeManualButton} onPress={()=>removeManualPick(i,j)}><Text style={styles.removeManualText}>ȘTERGE SELECȚIA</Text></Pressable></View>):<Text style={styles.pickProb}>Bilet gol. Mergi la MECIURI și adaugă pariurile dorite.</Text>}<Pressable style={styles.clearManualButton} onPress={()=>clearManualTicket(i)}><Text style={styles.removeManualText}>GOLEȘTE BILETUL</Text></Pressable></View>})}<View style={styles.dividerLine}/><Text style={styles.section}>BILETE GENERATE DE AI</Text><Text style={styles.note}>Există 4 bilete generate automat de AI și 2 bilete manuale, separate. Biletele automate sunt construite din selecțiile eligibile; cele manuale conțin numai selecțiile adăugate de tine.</Text><Text style={styles.section}>BILETE SALVATE</Text><Pressable style={styles.primary} onPress={verifySaved} disabled={busy}><Text style={styles.primaryText}>VERIFICĂ TOATE BILETELE</Text></Pressable><Text style={styles.note}>Biletele automate și manuale sunt păstrate pe telefon și se șterg automat la 48 de ore după ultimul meci de pe fiecare bilet. Verificarea rezultatelor pornește automat la deschiderea aplicației, la revenirea în prim-plan și la fiecare 30 de minute cât aplicația este deschisă.</Text>{savedTickets.length?savedTickets.map((t,i)=>{const st=ticketState(t);return <View key={String(t.id)+'-'+(t.createdAt||i)} style={styles.ticket}><View style={styles.ticketHead}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={[styles.dot,{backgroundColor:dotColor(st)}]}/><Text style={styles.ticketTitle}>BILET {t.id} · {dotLabel(st)}</Text></View><Text style={styles.total}>COTĂ {Number(t.total).toFixed(2)}</Text></View>{t.legs.map((p,j)=><View key={j} style={styles.pick}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={[styles.dot,{backgroundColor:dotColor(p.state||'pending')}]}/><Text style={styles.pickMatch}>{p.match}</Text></View><Text style={styles.pickChoice}>{p.selection} · cotă {p.odd.toFixed(2)}</Text><Text style={styles.pickProb}>Piață: {pct(p.marketProb??p.prob,2)} · {p.when?new Date(p.when).toLocaleString():'dată indisponibilă'} · {bookmakerName(p.book)}</Text>{Number.isFinite(Number(p.modelProb))&&<Text style={styles.pickProb}>AI: {pct(p.modelProb,2)}</Text>}</View>)}</View>;}):<Text style={styles.status}>Nu ai bilete salvate. Generează biletele în CENTRU AI pentru salvare automată.</Text>}</>}

 {tab==='matei'&&<><View style={styles.mateiHero}><Text style={styles.mateiTitle}>MATEI</Text><Text style={styles.mateiSubtitle}>ASISTENTUL TĂU VOCAL AI HUB FOTBAL</Text><Text style={styles.note}>Vorbește natural în română. Întreabă despre meciuri, echipe, statistici, cote sau despre funcțiile aplicației. Răspunsurile sunt generate de AI și citite cu voce.</Text></View>
  <View style={styles.mateiConversation}>{mateiMessages.map((m,i)=><View key={'matei-'+i} style={[styles.mateiBubble,m.role==='user'?styles.mateiUser:styles.mateiAssistant]}><Text style={styles.mateiBubbleLabel}>{m.role==='user'?'TU':'MATEI'}</Text><Text style={styles.mateiBubbleText}>{m.text}</Text></View>)}{mateiThinking&&<Text style={styles.status}>Matei se gândește…</Text>}</View>
  <Text style={styles.status}>{mateiVoiceStatus}</Text>
  <Pressable style={[styles.mateiMic,mateiListening&&styles.mateiMicActive]} onPress={startMateiListening} disabled={mateiThinking}><Text style={styles.mateiMicIcon}>{mateiListening?'■':'🎙'}</Text><Text style={styles.mateiMicText}>{mateiListening?'OPREȘTE ASCULTAREA':'VORBEȘTE CU MATEI'}</Text></Pressable>
  <TextInput value={mateiInput} onChangeText={setMateiInput} placeholder="Sau scrie-i lui Matei…" placeholderTextColor="#8491a4" multiline style={styles.input}/>
  <Pressable style={styles.primary} onPress={()=>askMatei(mateiInput)} disabled={mateiThinking||!mateiInput.trim()}><Text style={styles.primaryText}>TRIMITE ÎNTREBAREA</Text></Pressable>
  <Pressable style={styles.secondary} onPress={()=>Speech.stop()}><Text style={styles.secondaryText}>OPREȘTE RĂSPUNSUL VOCAL</Text></Pressable>
  <Text style={styles.note}>Matei folosește recunoașterea vocală a telefonului și vocea română disponibilă pe Android. Pentru răspunsurile AI este necesară o cheie Google Gemini. Recunoașterea vocală poate folosi serviciile Google ale telefonului și poate necesita internet.</Text></>}
 {tab==='istoric'&&<><Text style={styles.section}>ISTORIC LOCAL</Text><Pressable style={styles.secondary} onPress={verifySaved}><Text style={styles.secondaryText}>VERIFICĂ BILETELE SALVATE</Text></Pressable>{history.length?history.map((h,i)=><View key={i} style={styles.ticket}><Text style={styles.ticketTitle}>{new Date(h.savedAt).toLocaleString()}</Text><Text style={styles.pickChoice}>{h.tickets.length} bilete arhivate</Text></View>):<Text style={styles.status}>Istoricul se completează automat la salvarea biletelor.</Text>}</>}
 {tab==='setari'&&<><Text style={styles.section}>MATEI · PERMISIUNI MICROFON</Text><Text style={styles.note}>Gestionează permisiunea microfonului direct în setările Android. Alege permisiunea disponibilă pentru AI HUB FOTBAL și verifică să nu fie blocat accesul la microfon. Android nu oferă aplicațiilor o permisiune de microfon permanentă acordată automat.</Text><Pressable style={styles.primary} onPress={()=>Linking.openSettings()}><Text style={styles.primaryText}>DESCHIDE SETĂRILE DE PERMISIUNI ALE TELEFONULUI</Text></Pressable><View style={styles.dividerLine}/><Text style={styles.section}>MATEI · MOTORUL AI CONVERSAȚIONAL</Text><Text style={styles.note}>Introdu cheia Google Gemini pentru răspunsuri inteligente. Cheia se păstrează local pe telefon; nu o trimite în conversații și nu o publica în GitHub. Utilizarea API poate avea limite sau costuri în funcție de contul Google.</Text><TextInput value={mateiKey} onChangeText={setMateiKey} placeholder="Cheie Google Gemini API" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input}/><Pressable style={styles.primary} onPress={saveMateiKey}><Text style={styles.primaryText}>{mateiKeySaved?'SALVEAZĂ / ACTUALIZEAZĂ CHEIA MATEI':'SALVEAZĂ CHEIA MATEI'}</Text></Pressable><Pressable style={styles.secondary} onPress={testMateiKey}><Text style={styles.secondaryText}>TESTEAZĂ CONEXIUNEA GEMINI</Text></Pressable><Text style={styles.status}>{mateiKeySaved?'Cheia Matei este salvată local.':'Matei are nevoie de o cheie Gemini pentru conversații AI.'}</Text><View style={styles.dividerLine}/><Text style={styles.section}>API-FOOTBALL · ANALIZA ECHIPELOR ȘI JUCĂTORILOR</Text><Text style={styles.note}>Introdu aici cheia API-Football (API-Sports). Este separată de cheia TheRundown și se salvează local pe telefon, fără să fie publicată în GitHub.</Text><TextInput value={footballKey} onChangeText={setFootballKey} placeholder="Introdu cheia API-Football" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input}/><Pressable style={styles.primary} onPress={saveFootballKey}><Text style={styles.primaryText}>{footballSaved?'SALVEAZĂ / ACTUALIZEAZĂ API-FOOTBALL':'SALVEAZĂ CHEIA API-FOOTBALL'}</Text></Pressable><Pressable style={styles.secondary} onPress={testFootballKey} disabled={busy}><Text style={styles.secondaryText}>VERIFICĂ LEGĂTURA API-FOOTBALL</Text></Pressable><Text style={styles.status}>{footballStatus}</Text><Text style={styles.status}>{footballFeedStatus}</Text><View style={styles.dividerLine}/><Text style={styles.section}>CHEIE API THERUNDOWN</Text><Text style={styles.note}>Cheia este păstrată numai în memoria locală a aplicației. Nu o publica în repository sau în mesaje.</Text><TextInput value={key} onChangeText={setKey} placeholder="Introdu cheia API" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" style={styles.input}/><Pressable style={styles.primary} onPress={saveKey}><Text style={styles.primaryText}>SALVEAZĂ CHEIA</Text></Pressable><Text style={styles.status}>{saved?'Cheie salvată local.':'Cheia nu este încă salvată.'}</Text><Text style={styles.note}>Sursă cote: TheRundown API v2. Sursa de date pentru echipe/jucători: API-Football v3. Cererile de evenimente sunt limitate la 12 ID-uri de piață per solicitare și sunt separate de minimum 1,1 secunde. La HTTP 429 aplicația se oprește și nu reîncearcă automat.</Text></>}
 <Text style={styles.disclaimer}>Probabilitatea este estimată din cota reală: piețele complete cu rezultate exclusive sunt normalizate fără marjă; pentru piețe suprapuse sau incomplete se folosește probabilitatea implicită 1/cotă, care include marja bookmakerului. Șansa biletului este produsul probabilităților și presupune independența selecțiilor; corelațiile dintre meciuri o pot modifica. Nu reprezintă o garanție și aplicația nu plasează pariuri.</Text>
 </ScrollView></SafeAreaView>;
}
const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#080d20'},
 pageNav:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:14,paddingVertical:10,backgroundColor:'#101d35',borderBottomWidth:1,borderBottomColor:'#263b5d'},
 homeButton:{backgroundColor:'#1d3453',paddingVertical:9,paddingHorizontal:12,borderRadius:9,borderWidth:1,borderColor:'#4b7398'},
 homeButtonText:{color:'#78e5d4',fontSize:10,fontWeight:'900'},
 pageName:{color:'#e4eaf5',fontSize:11,fontWeight:'900',letterSpacing:0.6},
 hubIntro:{backgroundColor:'#172b46',borderRadius:16,padding:17,marginBottom:14,borderWidth:1,borderColor:'#31577b'},
 hubIntroTitle:{color:'#ffffff',fontSize:17,fontWeight:'900',letterSpacing:0.5},
 hubIntroText:{color:'#b9c9dc',fontSize:12,lineHeight:18,marginTop:7},
 hubGrid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:10},
 hubTile:{width:'48.2%',minHeight:142,borderRadius:15,padding:14,borderWidth:1.2,justifyContent:'center'},
 tileMint:{backgroundColor:'#172b46',borderColor:'#3c9f96'},
 tileGold:{backgroundColor:'#263052',borderColor:'#b18b43'},
 tileBlue:{backgroundColor:'#1b3150',borderColor:'#4d85b7'},
 tilePurple:{backgroundColor:'#26264d',borderColor:'#8870c9'},
 tileIcon:{fontSize:25,color:'#71e3d2',fontWeight:'900',marginBottom:9},
 tileTitle:{color:'#ffffff',fontSize:13,fontWeight:'900',letterSpacing:0.4},
 tileDesc:{color:'#c1ccdc',fontSize:10,lineHeight:15,marginTop:5},
 hubFooter:{marginTop:16,padding:14,borderRadius:12,backgroundColor:'#111f35',borderWidth:1,borderColor:'#2b4260'},
 hubFooterTitle:{color:'#70dfcf',fontSize:10,fontWeight:'900',letterSpacing:0.7},
 hubFooterText:{color:'#aebdd0',fontSize:10,lineHeight:15,marginTop:6},
 mateiHero:{backgroundColor:'#182b4d',borderWidth:1.5,borderColor:'#9b5de5',borderRadius:18,padding:16,marginBottom:14},
 mateiTitle:{color:'#63f5d6',fontSize:30,fontWeight:'900',letterSpacing:2,textAlign:'center'},
 mateiSubtitle:{color:'#ffe28a',fontSize:11,fontWeight:'900',textAlign:'center',marginTop:5},
 mateiConversation:{gap:10,marginTop:8},
 mateiBubble:{padding:13,borderRadius:14,borderWidth:1,marginVertical:3},
 mateiUser:{backgroundColor:'#213d62',borderColor:'#438fc0',marginLeft:25},
 mateiAssistant:{backgroundColor:'#29204f',borderColor:'#9270d5',marginRight:25},
 mateiBubbleLabel:{color:'#75e6d3',fontSize:9,fontWeight:'900',marginBottom:5},
 mateiBubbleText:{color:'#ffffff',fontSize:13,lineHeight:19},
 mateiMic:{backgroundColor:'#16b995',borderColor:'#83ffe0',borderWidth:2,borderRadius:18,padding:19,alignItems:'center',marginTop:12,elevation:5},
 mateiMicActive:{backgroundColor:'#b73558',borderColor:'#ffb2c2'},
 mateiMicIcon:{fontSize:30,color:'#ffffff',fontWeight:'900'},
 mateiMicText:{color:'#061c2b',fontWeight:'900',fontSize:13,marginTop:6},
 header:{paddingTop:20,paddingBottom:18,alignItems:'center',backgroundColor:'#171447',borderBottomWidth:3,borderBottomColor:'#20e3c2'},
 brand:{color:'#48f5d0',fontSize:29,fontWeight:'900',letterSpacing:2,textShadowColor:'#7c3aed',textShadowRadius:15},
 sub:{color:'#f9a8d4',fontSize:10,letterSpacing:1.6,marginTop:5,fontWeight:'800'},
 tabs:{flexDirection:'row',backgroundColor:'#171333',borderBottomWidth:1,borderBottomColor:'#453b78'},
 tab:{flex:1,paddingVertical:14,alignItems:'center',borderBottomWidth:3,borderBottomColor:'transparent'},
 activeTab:{borderBottomColor:'#ffcf4a',backgroundColor:'#34245f'},
 tabText:{fontSize:10,color:'#a5a0c8',fontWeight:'900'},
 activeTabText:{color:'#ffe27a'},
 content:{padding:15,paddingBottom:40},
 hero:{backgroundColor:'#25205c',borderWidth:1.5,borderColor:'#9b5de5',borderRadius:18,padding:17,marginBottom:14,elevation:6},
 heroTitle:{color:'#ffffff',fontSize:20,fontWeight:'900'},
 heroText:{color:'#d9d4ff',fontSize:12,lineHeight:19,marginTop:7},
 metrics:{flexDirection:'row',gap:8,marginBottom:14},
 metric:{flex:1,backgroundColor:'#182c55',padding:13,borderRadius:13,alignItems:'center',borderWidth:1.5,borderColor:'#36c9f0'},
 metricNum:{fontSize:24,color:'#58f2db',fontWeight:'900'},
 metricLabel:{fontSize:9,color:'#ffd479',fontWeight:'900',marginTop:3},
 status:{color:'#f3f2ff',backgroundColor:'#28204b',borderLeftWidth:4,borderLeftColor:'#ffbf4a',padding:13,borderRadius:10,fontSize:12,lineHeight:18,marginVertical:10},
 primary:{backgroundColor:'#19cba3',borderColor:'#74f7d4',borderWidth:1.2,padding:15,borderRadius:12,alignItems:'center',marginTop:8,elevation:4},
 primaryText:{color:'#07182a',fontWeight:'900',fontSize:12},
 secondary:{backgroundColor:'#30215e',borderColor:'#a78bfa',borderWidth:1.5,padding:14,borderRadius:12,alignItems:'center',marginTop:10},
 secondaryText:{color:'#e4d7ff',fontWeight:'900',fontSize:11},
 note:{color:'#b8b4d7',fontSize:11,lineHeight:17,marginTop:14},
 muted:{color:'#9cadd2',fontSize:10,marginTop:12},
 section:{color:'#ffe28a',fontWeight:'900',fontSize:18,marginBottom:12,letterSpacing:0.6},
 input:{backgroundColor:'#171d3d',borderWidth:1.5,borderColor:'#7c6ee6',borderRadius:12,padding:14,color:'#fff',marginTop:10},
 dot:{width:11,height:11,borderRadius:6,borderWidth:1,borderColor:'#ffffff88'},
 ticket:{backgroundColor:'#191f43',borderWidth:1.3,borderColor:'#7557c8',borderRadius:14,padding:13,marginTop:12,elevation:3},
 matchCard:{backgroundColor:'#152d50',borderWidth:1.3,borderColor:'#22c9c0',borderRadius:13,padding:14,marginTop:10},
 matchArrow:{color:'#ffcf5a',fontSize:24,fontWeight:'900'},
 backButton:{backgroundColor:'#30215e',borderColor:'#a78bfa',borderWidth:1,padding:12,borderRadius:10,alignItems:'center',marginBottom:14},
 ticketHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:10},
 ticketTitle:{color:'#fff',fontWeight:'900',fontSize:13},
 total:{color:'#5cf2c8',fontWeight:'900'},
 ticketChance:{color:'#ffd66b',fontWeight:'900',fontSize:12,marginBottom:8},
 pick:{borderTopWidth:1,borderTopColor:'#51457d',paddingVertical:10},
 pickMatch:{color:'#f1efff',fontWeight:'800',fontSize:12,flexShrink:1},
 pickChoice:{color:'#62ead0',fontWeight:'800',fontSize:12,marginTop:4},
 pickProb:{color:'#b9b8d5',fontSize:10,marginTop:4},
 manualAddRow:{flexDirection:'row',gap:8,marginTop:9},
 manualAddButton:{flex:1,backgroundColor:'#7c3aed',borderWidth:1,borderColor:'#c4b5fd',borderRadius:8,padding:10,alignItems:'center'},
 manualAddText:{color:'#ffffff',fontWeight:'900',fontSize:10},
 removeManualButton:{alignSelf:'flex-start',backgroundColor:'#7f294b',paddingVertical:6,paddingHorizontal:9,borderRadius:7,marginTop:6},
 removeManualText:{color:'#ffe0e8',fontSize:9,fontWeight:'900'},
 clearManualButton:{alignSelf:'flex-end',backgroundColor:'#9f3152',paddingVertical:8,paddingHorizontal:12,borderRadius:8,marginTop:10},
 dividerLine:{height:1,backgroundColor:'#51457d',marginVertical:20},
 disclaimer:{color:'#9e9abf',fontSize:10,lineHeight:15,marginTop:22,textAlign:'center'}
});
