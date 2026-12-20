import React, {useEffect, useMemo, useRef, useState} from 'react';
import {SafeAreaView, ScrollView, View, Text, TextInput, Pressable, ActivityIndicator, Alert, StyleSheet, Linking, AppState, BackHandler} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import {analyzeFootballMatch,testSportmonksToken} from './FootballEngines';
import {buildStatisticalModel,evaluateMarketValue} from './StatisticalEngine';

const BASE='https://therundown.io/api/v2';
const BOOKS='19,22,23';
const TARGET=40;
const MIN_ODD=1.10;
const MAX_ODD=1.50;
const MAX_LEGS=30;
const MAX_MATCH_APPEARANCES=2;
const ALLOWED_GOAL_RANGES=new Set(['1-3','1-4','1-5','2-4','2-5','2-6','3-5','3-6']);
function isAllowedGoalInterval(outcome,line,market){const text=String(outcome||'')+' '+String(line??'')+' '+String(market||'');const match=text.match(/(?:^|\D)(\d{1,2})\s*[-–]\s*(\d{1,2})(?:\D|$)/);if(!match)return !isIntervalMarket(market,outcome,line);return ALLOWED_GOAL_RANGES.has(Number(match[1])+'-'+Number(match[2]));}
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
function datesForSport(response,sid){const roots=[response?.data,response?.sports,response];for(const root of roots){let node=Array.isArray(root)?root.find(x=>String(x.sport_id??x.id)===String(sid)):root?.[String(sid)];if(node===undefined||node===null)continue;const dates=node?.dates??node?.available_dates??node;if(Array.isArray(dates))return dates;}return [];}
function responseList(response,key){const direct=response?.[key]??response?.data?.[key]??response?.data??response;if(Array.isArray(direct))return direct;if(direct&&typeof direct==='object')return Object.values(direct).filter(x=>x&&typeof x==='object');return [];}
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
  return false;
}
const BAD=['handicap','spread','correct score','exact score','futures','outright'];
const GOOD=['moneyline','winner','1x2','double chance','total','goals','goal range','goal interval','goals interval','goal band','goal bands','goal ranges','total goals range','total goal range','goals scored range','both teams','btts','gg','team total','first half','second half','half time','halftime','half-time','1st half','2nd half','first period','second period','over 2.5','3+','three or more','btts or','both teams to score or','corner','corners','booking','bookings','yellow card','red card','total cards','cards'];
const norm=x=>String(x||'').toLowerCase();
function roFootballText(value){
 let text=String(value??'');
 // Codurile tehnice ale piețelor sunt traduse ca expresii întregi.
 const slugs=[
  [/gazde_and_oaspeţi_team_goal_s_in_band|home_and_away_team_goals_in_band|team_goal_s_in_band/gi,'Interval de goluri pentru gazde și oaspeți'],
  [/totals_first_half|total_first_half|first_half_totals/gi,'Total goluri în prima repriză'],
  [/totals_second_half|total_second_half|second_half_totals/gi,'Total goluri în a doua repriză'],
  [/team_totals|team_total_goals/gi,'Total goluri echipă'],
  [/alternate_totals/gi,'Totaluri alternative'],
  [/goal_s_in_band|goals_in_band/gi,'Interval de goluri'],
  [/both_teams_to_score|both_teams_score/gi,'Ambele echipe marchează'],
  [/double_chance/gi,'Șansă dublă'],
  [/correct_score/gi,'Scor exact'],
  [/draw_no_bet/gi,'Egal fără pariu'],
  [/match_winner|moneyline/gi,'Câștigătorul meciului'],
  [/first_half/gi,'prima repriză'],
  [/second_half/gi,'a doua repriză'],
  [/home_team/gi,'echipa gazdă'],
  [/away_team/gi,'echipa oaspete'],
  [/over/gi,'Peste'],
  [/under/gi,'Sub'],
  [/yes/gi,'Da'],
  [/no_draw/gi,'fără egal']
 ];
 for(const [pattern,replacement] of slugs)text=text.replace(pattern,replacement);
 text=text.replace(/_/g,' ').replace(/\s+/g,' ').trim();
 const rules=[
  [/Both Teams To Score(?: \(BTTS\))?/gi,'Ambele echipe marchează'],
  [/Both Teams Score/gi,'Ambele echipe marchează'],
  [/Over\s*\/\s*Under/gi,'Peste / Sub'],
  [/Asian Handicap/gi,'Handicap asiatic'],
  [/First Half Total Goals/gi,'Total goluri în prima repriză'],
  [/Second Half Total Goals/gi,'Total goluri în a doua repriză'],
  [/Team Total Goals/gi,'Total goluri echipă'],
  [/Total Corners/gi,'Total cornere'],
  [/Total Shots on Target/gi,'Total șuturi pe poartă'],
  [/Total Shots/gi,'Total șuturi'],
  [/Player Props/gi,'Statistici jucători'],
  [/Team Props/gi,'Statistici echipe'],
  [/Anytime Goalscorer/gi,'Marcator oricând'],
  [/First Goalscorer/gi,'Primul marcator'],
  [/Last Goalscorer/gi,'Ultimul marcator'],
  [/To Score First/gi,'Marchează primul'],
  [/To Score Last/gi,'Marchează ultimul'],
  [/Clean Sheet/gi,'Fără gol primit'],
  [/Win To Nil/gi,'Victorie fără gol primit'],
  [/Both Halves/gi,'Ambele reprize'],
  [/Either Half/gi,'Oricare repriză'],
  [/Half Time\/Full Time/gi,'Pauză / Final'],
  [/Correct Score/gi,'Scor exact'],
  [/Winning Margin/gi,'Diferența victoriei'],
  [/Draw No Bet/gi,'Egal fără pariu'],
  [/No Draw/gi,'Fără egal'],
  [/Match Goals/gi,'Goluri în meci'],
  [/Game Total/gi,'Totalul meciului'],
  [/Total Points/gi,'Total puncte'],
  [/Money Line|Moneyline/gi,'Câștigător'],
  [/Match Winner/gi,'Câștigătorul meciului'],
  [/Full Time Result/gi,'Rezultatul final'],
  [/Half Time Result/gi,'Rezultatul la pauză'],
  [/Full Time/gi,'La final'],
  [/Half Time/gi,'La pauză'],
  [/First Half|First Period/gi,'Prima repriză'],
  [/Second Half|Second Period/gi,'A doua repriză'],
  [/Home Team/gi,'Echipa gazdă'],
  [/Away Team/gi,'Echipa oaspete'],
  [/Home Win/gi,'Victorie gazde'],
  [/Away Win/gi,'Victorie oaspeți'],
  [/Double Chance/gi,'Șansă dublă'],
  [/Match Result/gi,'Rezultatul meciului'],
  [/Total Goals/gi,'Total goluri'],
  [/Team Total/gi,'Total goluri echipă'],
  [/Goal Range|Goals Range|Goal Interval/gi,'Interval de goluri'],
  [/Exact Score/gi,'Scor exact'],
  [/Corners/gi,'Cornere'],
  [/Corner/gi,'Corner'],
  [/Yellow Cards/gi,'Cartonașe galbene'],
  [/Red Cards/gi,'Cartonașe roșii'],
  [/Total Cards/gi,'Total cartonașe'],
  [/Bookings/gi,'Cartonașe'],
  [/Shots on Target/gi,'Șuturi pe poartă'],
  [/Shots/gi,'Șuturi'],
  [/First Team To Score/gi,'Prima echipă care marchează'],
  [/Live Momentum/gi,'Presiunea în timp real'],
  [/Confidence Index/gi,'Indice de încredere statistică'],
  [/Machine Learning Predictions|Predictions Machine Learning/gi,'Predicții statistice automate'],
  [/Last Matches/gi,'Ultimele meciuri'],
  [/Fixture/gi,'Meci'],
  [/Predictable/gi,'Disponibil pentru analiză'],
  [/Balanced/gi,'Echilibrat'],
  [/Aggressive/gi,'Îndrăzneț'],
  [/Good Sample/gi,'Eșantion bun'],
  [/Medium Sample/gi,'Eșantion mediu'],
  [/Small Sample/gi,'Eșantion redus'],
  [/Not Available|Unavailable/gi,'Indisponibil'],
  [/Pending/gi,'În așteptare'],
  [/Won/gi,'Câștigat'],
  [/Lost/gi,'Pierdut'],
  [/Void/gi,'Anulat'],
  [/Average/gi,'Medie'],
  [/Goals For/gi,'Goluri marcate'],
  [/Goals Against/gi,'Goluri primite'],
  [/No Goal/gi,'Fără gol'],
  [/Not Started/gi,'Neînceput'],
  [/In Progress/gi,'În desfășurare'],
  [/Finished/gi,'Încheiat'],
  [/Cancelled/gi,'Anulat'],
  [/Postponed/gi,'Amânat'],
  [/Suspended/gi,'Suspendat'],
  [/Live/gi,'În direct'],
  [/Today/gi,'Astăzi'],
  [/Tomorrow/gi,'Mâine'],
  [/Yesterday/gi,'Ieri'],
  [/No Data/gi,'Nu există date'],
  [/No Results/gi,'Nu există rezultate'],
  [/No Matches/gi,'Nu există meciuri'],
  [/Loading/gi,'Se încarcă'],
  [/Refreshing|Updating/gi,'Se actualizează'],
  [/Statistics/gi,'Statistici'],
  [/Predictions/gi,'Predicții'],
  [/Prediction/gi,'Predicție'],
  [/Probability/gi,'Probabilitate'],
  [/Expected Goals/gi,'Goluri estimate'],
  [/Expected Return/gi,'Randament estimat'],
  [/Fair Odds/gi,'Cotă echitabilă'],
  [/Selection/gi,'Selecție'],
  [/Bookmaker/gi,'Casă de pariuri'],
  [/Competition/gi,'Competiție'],
  [/League/gi,'Campionat'],
  [/Season/gi,'Sezon'],
  [/Round/gi,'Etapă'],
  [/Venue/gi,'Stadion'],
  [/Referee/gi,'Arbitru'],
  [/Coach/gi,'Antrenor'],
  [/Lineup/gi,'Formație'],
  [/Injuries/gi,'Accidentări'],
  [/Suspensions/gi,'Suspendări'],
  [/Insufficient sample/gi,'Eșantion insuficient'],
  [/Large sample/gi,'Eșantion mare'],
  [/\bOver\b/gi,'Peste'],
  [/\bUnder\b/gi,'Sub'],
  [/\bHome\b/gi,'Gazde'],
  [/\bAway\b/gi,'Oaspeți'],
  [/\bDraw\b|\bTie\b/gi,'Egal'],
  [/\bYes\b/gi,'Da'],
  [/\bNo\b/gi,'Nu'],
  [/\bBTTS\b/gi,'Ambele echipe marchează']
 ];
 for(const [pattern,replacement] of rules)text=text.replace(pattern,replacement);
 text=text.replace(/\b(Sub|Peste)\s+(\d+)\.(\d+)\b/gi,(_,side,a,b)=>side+' '+a+','+b+' goluri');
 return text;
}

const STORE_TICKETS='saved_tickets_v2',STORE_MATCHES='saved_matches_v2',STORE_API_COOLDOWN='api_cooldown_until_v1',STORE_MANUAL_TICKETS='manual_tickets_v1';
const STORE_DAILY_SCAN='daily_scan_cache_v1',STORE_DAILY_CATALOG='daily_catalog_cache_v1';
const STORE_MATCHES_BACKUP='saved_matches_backup_v1';
function parseSavedArray(raw){try{const v=JSON.parse(raw||'[]');return Array.isArray(v)?v:[];}catch(_){return [];}}
function mergeSavedMatchLists(...lists){return [...new Map(lists.flat().filter(e=>e&&(e.event_id??e.id)!==undefined&&(e.event_id??e.id)!==null).map(e=>[String(e.event_id??e.id),e])).values()];}
async function persistSavedMatches(matches){const valid=mergeSavedMatchLists(arr(matches));const raw=JSON.stringify(valid);await AsyncStorage.multiSet([[STORE_MATCHES,raw],[STORE_MATCHES_BACKUP,raw]]);return valid;}
const localDayKey=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const API_MIN_INTERVAL=1300; // Free tier: max 1 request/sec; throttling is enforced in request().
let lastApiRequestAt=0;
function eventTime(e){const v=e.event_date||e.start_time||e.event_start||e.date||'';if(!v)return '';if(typeof v==='number'||/^\d{10,13}$/.test(String(v))){const x=Number(v);return new Date(x<1e12?x*1000:x).toISOString();}return String(v);}
function ticketExpiryTime(ticket){
 const dates=arr(ticket?.legs).map(p=>p?.when||p?.event_date||p?.start_time||'').filter(Boolean).map(v=>{
  const n=typeof v==='number'||/^\\d{10,13}$/.test(String(v))?Number(v):NaN;
  const d=Number.isFinite(n)?new Date(n<1e12?n*1000:n):new Date(v);
  return Number.isNaN(d.getTime())?null:d.getTime();
 }).filter(v=>v!==null);
 return dates.length?Math.max(...dates)+48*60*60*1000:null;
}
function isTicketExpired(ticket,now=Date.now()){const expiry=ticketExpiryTime(ticket);return expiry!==null&&now>=expiry;}
function cleanExpiredTickets(list){return arr(list);}
function isManualPickExpired(pick,now=Date.now()){
 const raw=pick?.when||pick?.event_date||pick?.start_time||'';
 if(!raw)return false;
 const n=typeof raw==='number'||/^\\d{10,13}$/.test(String(raw))?Number(raw):NaN;
 const date=Number.isFinite(n)?new Date(n<1e12?n*1000:n):new Date(raw);
 return !Number.isNaN(date.getTime())&&now>=date.getTime()+48*60*60*1000;
}
function cleanExpiredManualTickets(list){return [0,1].map(i=>arr(list?.[i]));}
function pruneMatches(matches,tickets){return [...new Map(arr(matches).filter(e=>e&&(e.event_id??e.id)!==undefined&&(e.event_id??e.id)!==null).map(e=>[String(e.event_id??e.id),e])).values()];}
function isGoalRangeOutcome(outcome,line=''){const s=String(outcome||'')+' '+String(line??'');return /(?:^|\D)([1-3])\s*[-–]\s*([3-6])(?:\D|$)/.test(s);}
function isIntervalMarket(market,outcome='',line=''){return /(goal.?range|goal.?interval|goals.?range|goals.?interval|goal.?band|total.?goals.?range|total.?goal.?range|goals.?scored.?range|exact.?goals.?range)/i.test(String(market||''))||isGoalRangeOutcome(outcome,line);}
function isHighOverUnder(outcome,line,market){const n=norm(String(market||'')+' '+String(outcome||''));if(!/(total|over|under|goals|team total)/.test(n))return false;const raw=String(line??'')||((String(outcome||'').match(/(?:over|under)\s*(\d+(?:[.,]\d+)?)/i)||[])[1]||'');const value=Number(String(raw).replace(',','.').match(/\d+(?:\.\d+)?/)?.[0]);return Number.isFinite(value)&&value>=6.5;}
function marketCategory(market){const n=norm(market);if(/double chance/.test(n))return 'ȘANSE DUBLE';if(/both teams|btts|gg/.test(n))return 'AMBELE ECHIPE MARCHEAZĂ';if(/half|halftime|half-time|first period|second period|1st half|2nd half/.test(n))return 'REPRIZE';if(/total|goal|over|under|range|interval|team total/.test(n))return 'TOTALURI ȘI INTERVALE DE GOLURI';if(/moneyline|winner|1x2|match result/.test(n))return 'REZULTAT MECI';return 'ALTE PIEȚE';}
function eventMarketStats(e){const rows=eventMarketRows(e);return {marketCount:new Set(rows.map(r=>r.market)).size,selectionCount:rows.length};}
function actionNetworkGames(response){
 const games=Array.isArray(response?.games)?response.games:Array.isArray(response?.data?.games)?response.data.games:[];
 return games.map((g,index)=>{
  const teams=Array.isArray(g?.teams)?g.teams:Object.values(g?.teams||{});
  const byId=new Map(teams.map(t=>[String(t?.id??t?.team_id??''),t?.full_name||t?.name||t?.display_name||'']));
  const home=teams.find(t=>t?.is_home===true||String(t?.home_away||'').toLowerCase()==='home');
  const away=teams.find(t=>t?.is_away===true||String(t?.home_away||'').toLowerCase()==='away');
  const root=g?.markets?.['15']?.event||g?.markets?.['15']||g?.market?.event||{};
  const markets=[];
  for(const key of ['moneyline','spread','total']){
   const sides=Array.isArray(root?.[key])?root[key]:[];
   const selections=sides.map(side=>{
    const tid=side?.team_id??side?.team?.id;
    const label=(tid!==undefined?byId.get(String(tid)):null)||side?.name||side?.label||side?.designation||side?.side||side?.outcome||side?.type||'Selecție';
    const tickets=side?.bet_info?.tickets?.percent??side?.bet_info?.ticket_percent??side?.tickets_percent??side?.ticketsPct;
    const money=side?.bet_info?.money?.percent??side?.bet_info?.money_percent??side?.money_percent??side?.moneyPct;
    const num=x=>x===null||x===undefined||x===''?null:Number(x);
    return {label,tickets:num(tickets),money:num(money),odds:side?.odds??side?.price??null,line:side?.line??null};
   }).filter(x=>x.tickets!==null||x.money!==null);
   if(selections.length)markets.push({name:key==='moneyline'?'REZULTAT MECI':key==='spread'?'HANDICAP':'TOTAL GOLURI',selections});
  }
  const count=Number(g?.num_bets??g?.bet_count??g?.total_bets??g?.bets_count??g?.ticket_count);
  return {id:String(g?.id??g?.game_id??g?.event_id??index),home:home?.full_name||home?.name||g?.home_team?.full_name||g?.home_team?.name||g?.home_team||'Gazde',away:away?.full_name||away?.name||g?.away_team?.full_name||g?.away_team?.name||g?.away_team||'Oaspeți',start:g?.start_time??g?.startTime??g?.event_date??g?.scheduled_at??null,league:g?.league?.name||g?.league_name||g?.competition?.name||'Fotbal',betCount:Number.isFinite(count)&&count>0?count:null,markets};
 }).filter(g=>g.markets.length>0).sort((a,b)=>(b.betCount??-1)-(a.betCount??-1));
}
function actionPercent(v){return Number.isFinite(Number(v))?Number(v).toFixed(0)+'%':'—';}
function liveMomentum(event){
 const roots=[event?.statistics,event?.stats,event?.live_stats,event?.boxscore,event?.live?.statistics].filter(Boolean);
 const values={home:{shots:0,onTarget:0,corners:0},away:{shots:0,onTarget:0,corners:0}};
 const read=(obj,side)=>{
  if(!obj||typeof obj!=='object')return;
  const raw=Array.isArray(obj)?obj:Object.entries(obj).map(([name,value])=>typeof value==='object'?{name,...value}:{name,value});
  for(const item of raw){
   const name=norm(item?.name||item?.type||item?.stat||item?.label||'');
   const val=Number(item?.value??item?.home??item?.total);
   if(!Number.isFinite(val))continue;
   const target=/on target|shots on target|accurate shots/.test(name)?'onTarget':/shot|attempt/.test(name)?'shots':/corner/.test(name)?'corners':null;
   if(target)values[side][target]=Math.max(values[side][target],val);
  }
 };
 for(const root of roots){
  if(Array.isArray(root)){for(const row of root){const side=norm(row?.team?.name||row?.side||row?.location);read(row?.statistics||row?.stats||row, /away|visitor|guest/.test(side)?'away':'home');}}
  else {read(root.home||root.home_team||root.localteam,'home');read(root.away||root.away_team||root.visitorteam,'away');}
 }
 const score=v=>v.shots+v.onTarget*1.5+v.corners*0.7;
 const h=score(values.home),a=score(values.away),total=h+a;
 if(!total)return null;
 return {home:Math.round(h/total*100),away:Math.round(a/total*100),homeStats:values.home,awayStats:values.away};
}

function expectedOutcomes(market){const n=norm(market);if(/double chance/.test(n))return null;if(/1x2|match result|three way|3-way|moneyline|winner|half.?time result|halftime result|full.?time result|first half result|second half result/.test(n))return 3;if(/both teams|btts|gg/.test(n))return 2;if(/total|over.?under|team total|over 2\.5|3\+|three or more/.test(n))return 2;return null;}
function bookmakerName(id){const names={'19':'DraftKings','22':'BetMGM','23':'FanDuel'};return names[String(id)]||('Casă de pariuri '+String(id||'necunoscut'));}
function pct(p,digits=2){return Number.isFinite(Number(p))?(Number(p)*100).toFixed(digits)+'%':'indisponibilă';}
function eventTeams(e){const ts=arr(e?.teams);return {home:ts.find(t=>t.is_home===true)?.name||ts.find(t=>t.is_away===false)?.name||e?.home_team||e?.home||'Gazde',away:ts.find(t=>t.is_away===true)?.name||ts.find(t=>t.is_home===false)?.name||e?.away_team||e?.away||'Oaspeți'};}
function eventMarketRows(ev,options={}){
 const includeAll=options.includeAll===true,allowAnyOdds=options.allowAnyOdds===true;
 const result=[];
 for(const m of arr(ev?.markets)){
  const market=marketName(m);
  if(includeAll?BAD.some(w=>norm(market).includes(w)):!eligible({name:market}))continue;
  const period=String(m.period_name||m.period||'').trim();
  const displayMarket=period&&!norm(market).includes(norm(period))?market+' · '+period:market;
  const groups=new Map();
  for(const p of arr(m.participants)){
   const outcome=p.name||p.participant_name||p.type||p.designation||'Selecție';
   const lines=arr(p.lines).length?arr(p.lines):[p];
   for(const ln of lines){
    const line=ln.value??ln.line??p.line??p.value??m.line??'';
    if(!isAllowedGoalInterval(outcome,line,market))continue;
    const prices=ln.prices??p.prices;
    let priceRows=[];
    if(Array.isArray(prices))priceRows=prices;
    else if(prices&&typeof prices==='object')priceRows=Object.entries(prices).map(([affiliate_id,v])=>typeof v==='object'?({...v,affiliate_id}):({price:v,affiliate_id}));
    else priceRows=[ln.price!==undefined?ln:p];
    for(const pr of priceRows){
     const odd=dec(pr.price??pr.odds??pr.decimal_odds);
     // Afișează și permite selectarea numai cotelor din intervalul cerut.
     // Elimină liniile Over/Under extreme (6.5 și mai mult).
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
   for(const row of uniqueRows)result.push({market:displayMarket,baseMarket:market,marketId:m.market_id??m.id,period:g.period,line:g.line,book:g.book,selection:row.outcome,odd:row.odd,prob:complete?(1/row.odd)/inv:null});
  }
 }
 return result;
}
function scoreInfo(e){const s=e?.score||e?.scores||e?.result||{};const rawH=s.score_home??s.home_score??s.home??s.homeTeam??e?.score_home??e?.home_score??e?.home_score_current??e?.homeScore??e?.scores?.home?.score??e?.scores?.home;const rawA=s.score_away??s.away_score??s.away??s.awayTeam??e?.score_away??e?.away_score??e?.away_score_current??e?.awayScore??e?.scores?.away?.score??e?.scores?.away;const h=rawH===null||rawH===undefined||rawH===''?NaN:Number(typeof rawH==='object'?(rawH.score??rawH.current??rawH.goals):rawH);const a=rawA===null||rawA===undefined||rawA===''?NaN:Number(typeof rawA==='object'?(rawA.score??rawA.current??rawA.goals):rawA);const st=norm(s.event_status||s.event_status_detail||s.status_detail||s.status||e?.event_status||e?.event_status_detail||e?.status_detail||e?.status||e?.event_status_name||e?.status_name||e?.time_status||'');const final=['ft','aet','pen','final','finished','complete','completed','ended','full time','after extra time','after penalties'].some(x=>st===x||st.includes(x));return {h,a,st,final,void:['cancel','postpon','void','abandon'].some(x=>st.includes(x))};}
function settlePick(p,e){const q=scoreInfo(e);if(q.void)return 'void';if(!q.final||!Number.isFinite(q.h)||!Number.isFinite(q.a))return 'pending';const m=norm(p.market),v=norm(p.selection),sum=q.h+q.a;if(/both teams.*or|btts.*or|gg.*or|or.*3\+|or.*over.?2\.5/.test(m+' '+v)){const yes=(q.h>0&&q.a>0)||sum>=3;return ((/no/.test(v)?!yes:yes)?'won':'lost');}if(/both teams|btts|gg/.test(m)){const yes=q.h>0&&q.a>0;return ((/no/.test(v)?!yes:yes)?'won':'lost');}if(/double chance/.test(m)){const r=q.h>q.a?'1':q.h<q.a?'2':'x';const s=v.replace(/[^1x2]/g,'');return (s.includes(r)||(/1x/.test(s)&&r==='x')||(/x2/.test(s)&&r==='x'))?'won':'lost';}if(/total|goals|range|interval/.test(m)){const range=v.match(/(?:^|\s)(\d+)\s*[-–]\s*(\d+)(?:\s|$)/);if(range){const lo=Number(range[1]),hi=Number(range[2]);return sum>=lo&&sum<=hi?'won':'lost';}const x=v.match(/(over|under)\s*(\d+(?:[.,]\d+)?)/);if(x){const line=Number(x[2].replace(',','.'));return (/over/.test(x[1])?sum>line:sum<line)?'won':'lost';}}if(/moneyline|winner|1x2|match result/.test(m)){const r=q.h>q.a?'1':q.h<q.a?'2':'x';if(/draw|tie/.test(v))return r==='x'?'won':'lost';if(/home/.test(v))return r==='1'?'won':'lost';if(/away/.test(v))return r==='2'?'won':'lost';const home=norm(e.teams?.find?.(t=>t.is_home)?.name||e.home_team||''),away=norm(e.teams?.find?.(t=>t.is_away)?.name||e.away_team||'');if(home&&v.includes(home))return r==='1'?'won':'lost';if(away&&v.includes(away))return r==='2'?'won':'lost';}return 'pending';}
function ticketState(t){const s=arr(t.legs).map(p=>p.state||'pending');if(s.includes('lost'))return 'lost';if(s.length&&s.every(x=>x==='won'||x==='void'))return s.includes('won')?'won':'void';return 'pending';}

const arr=x=>Array.isArray(x)?x:[];
const fmtDate=d=>d.toISOString().slice(0,10);
function marketName(m){return m.name||m.market_name||m.description||m.label||('Market '+(m.market_id??m.id??'?'));}
function eligible(m){const n=norm(marketName(m));return !!n&&GOOD.some(w=>n.includes(w))&&!BAD.some(w=>n.includes(w));}
function dec(price){if(price===null||price===undefined)return null;const p=Number(price);if(!Number.isFinite(p)||p===0||p===0.0001)return null;if(Math.abs(p)>=100)return p>0?1+p/100:1+100/Math.abs(p);if(p>1)return p;return p>0?1+100/p:null;}
function collectPicks(events){
 const out=[];
 for(const ev of arr(events)){
  const teams=arr(ev.teams);
  const home=teams.find(t=>t.is_home===true)?.name||teams.find(t=>t.is_away===false)?.name||ev.home_team||ev.home||'Gazde';
  const away=teams.find(t=>t.is_away===true)?.name||teams.find(t=>t.is_home===false)?.name||ev.away_team||ev.away||'Oaspeți';
  for(const m of arr(ev.markets)){
   const mid=m.market_id??m.id,mname=marketName(m);
   if(!eligible({name:mname}))continue;
   const period=String(m.period_name||m.period||'').trim();
   const displayMarket=period&&!norm(mname).includes(norm(period))?mname+' · '+period:mname;
   const groups=new Map();
   for(const p of arr(m.participants)){
    const outcome=p.name||p.participant_name||p.type||p.designation||'Selecție';
    const lines=arr(p.lines).length?arr(p.lines):[p];
    for(const ln of lines){
     const line=ln.value??ln.line??p.line??p.value??m.line??'';
     if(!isAllowedGoalInterval(outcome,line,mname))continue;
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
      out.push({eventId:ev.event_id??ev.id,match:home+' – '+away,selection:row.outcome+(row.line!==''?' '+row.line:''),odd:row.odd,prob,probMethod:canNormalize?'fără marja casei':'implicită din cotă',when:eventTime(ev),marketId:mid,market:displayMarket,period,book:row.book});
     }
    }
   }
  }
 }
 return out;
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
 const targets=[50,50,40,40],logMax=Math.log(100000),beamWidth=5000,bucketWidth=0.035;
 for(let ticketNo=1;ticketNo<=4;ticketNo++){
  const logTarget=Math.log(targets[ticketNo-1]||TARGET);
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
  const ticketMax=ticketNo===2?Math.log(100):logMax;
   const solutions=beam.filter(s=>s.legs.length>0&&s.legs.length<=MAX_LEGS&&s.lo>=logTarget&&s.lo<=ticketMax);
  solutions.sort((a,b)=>b.lp-a.lp);
  let chosen=null;
  for(const s of solutions){
   const signature=s.legs.map(p=>String(p.eventId)+'|'+p.marketId+'|'+p.selection+'|'+p.book).sort().join('||');
   if(!signatures.has(signature)){chosen={...s,signature};break;}
  }
  if(!chosen)break;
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
  const tabHistory=useRef([]),previousTab=useRef('hub'),chatHydrated=useRef(false);
  const goBack=()=>{if(selectedEventId){setSelectedEventId(null);return;}const previous=tabHistory.current.pop();if(previous){previousTab.current=previous;setTab(previous);}else if(tab!=='hub'){previousTab.current='hub';setTab('hub');}};
  useEffect(()=>{if(previousTab.current!==tab){tabHistory.current.push(previousTab.current);previousTab.current=tab;}},[tab]);
  useEffect(()=>{const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(tab!=='hub'||selectedEventId){goBack();return true;}return false;});return()=>subscription.remove();},[tab,selectedEventId]);
 const [key,setKey]=useState(''),[saved,setSaved]=useState(false),[groqKey,setGroqKey]=useState(''),[groqSaved,setGroqSaved]=useState(false),[chatInput,setChatInput]=useState(''),[chatMessages,setChatMessages]=useState([]),[chatBusy,setChatBusy]=useState(false),[sportmonksKey,setSportmonksKey]=useState(''),[sportmonksSaved,setSportmonksSaved]=useState(false),[sportmonksStatus,setSportmonksStatus]=useState('Tokenul Sportmonks nu este configurat.'),[matchAnalysis,setMatchAnalysis]=useState(null),[statModel,setStatModel]=useState(null),[footballKey,setFootballKey]=useState(''),[footballSaved,setFootballSaved]=useState(false),[footballStatus,setFootballStatus]=useState('Cheia API-Football nu este configurată.'),[busy,setBusy]=useState(false),[status,setStatus]=useState('Introdu cheia TheRundown API v2 pentru a începe.'),[sports,setSports]=useState([]),[markets,setMarkets]=useState([]),[events,setEvents]=useState([]),[tickets,setTickets]=useState([]),[history,setHistory]=useState([]),[tab,setTab]=useState('hub'),[catalogCount,setCatalogCount]=useState(0),[eligibleCount,setEligibleCount]=useState(0),[lastUpdate,setLastUpdate]=useState(''),[progress,setProgress]=useState(''),[savedTickets,setSavedTickets]=useState([]),[savedMatches,setSavedMatches]=useState([]),[selectedEventId,setSelectedEventId]=useState(null),[manualTickets,setManualTickets]=useState([[],[]]),[manualMatchQuery,setManualMatchQuery]=useState(''),[manualMatchDate,setManualMatchDate]=useState(localDayKey()),[manualCalcMatches,setManualCalcMatches]=useState([]),[manualCalcSelectedId,setManualCalcSelectedId]=useState(null),[manualCalcStatus,setManualCalcStatus]=useState('Introdu echipele și data, apoi apasă CAUTĂ MECIUL ONLINE.'),[popularEvents,setPopularEvents]=useState([]),[popularLoading,setPopularLoading]=useState(false),[popularStatus,setPopularStatus]=useState('Datele Action Network nu au fost încă încărcate.'),[popularUpdated,setPopularUpdated]=useState(''),[monthlyBudget,setMonthlyBudget]=useState(''),[budgetDraft,setBudgetDraft]=useState(''),[matchFilter,setMatchFilter]=useState('all');
 useEffect(()=>{let mounted=true;(async()=>{try{const k=await AsyncStorage.getItem('api_key'),fk=await AsyncStorage.getItem('api_football_key'),gk=await SecureStore.getItemAsync('groq_api_key').catch(()=>null),sk=await SecureStore.getItemAsync('sportmonks_token').catch(()=>null)||await AsyncStorage.getItem('sportmonks_token'),h=await AsyncStorage.getItem('history'),st=parseSavedArray(await AsyncStorage.getItem(STORE_TICKETS)),smPrimary=parseSavedArray(await AsyncStorage.getItem(STORE_MATCHES)),smBackup=parseSavedArray(await AsyncStorage.getItem(STORE_MATCHES_BACKUP)),sm=mergeSavedMatchLists(smPrimary,smBackup),mt=JSON.parse(await AsyncStorage.getItem(STORE_MANUAL_TICKETS)||'[[],[]]'),kept=cleanExpiredTickets(st),keptMatches=pruneMatches(sm,kept);if(!mounted)return;const savedChat=parseSavedArray(await AsyncStorage.getItem('personal_assistant_history_v1'));setChatMessages(savedChat.slice(-80));chatHydrated.current=true;const budget=await AsyncStorage.getItem('football_hub_monthly_budget_v1');if(budget){setMonthlyBudget(budget);setBudgetDraft(budget);}if(k){setKey(k);setSaved(true);}if(gk){setGroqKey(gk);setGroqSaved(true);}if(fk){setFootballKey(fk);setFootballSaved(true);setFootballStatus('Cheia API-Football este salvată pe acest telefon.');}if(sk){setSportmonksKey(sk);setSportmonksSaved(true);setSportmonksStatus('Tokenul Sportmonks este salvat securizat pe acest telefon.');}if(h)setHistory(JSON.parse(h));setSavedTickets(kept);setSavedMatches(keptMatches);const validManual=cleanExpiredManualTickets(Array.isArray(mt)?[0,1].map(i=>arr(mt[i])):[[],[]]);setManualTickets(validManual);if(JSON.stringify(validManual)!==JSON.stringify(Array.isArray(mt)?[0,1].map(i=>arr(mt[i])):[[],[],[]]))await AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(validManual));if(kept.length!==st.length)await AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(kept));if(keptMatches.length!==smPrimary.length||keptMatches.length!==smBackup.length)await persistSavedMatches(keptMatches);}catch(e){if(mounted)setStatus('Eroare la datele salvate: '+e.message);}})();const timer=setInterval(()=>{setSavedTickets(prev=>{const next=cleanExpiredTickets(prev);if(next.length!==prev.length){AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(next));setSavedMatches(old=>{const keep=pruneMatches(old,next);persistSavedMatches(keep).catch(()=>{});return keep;});}return next;});setManualTickets(prev=>{const next=cleanExpiredManualTickets(prev);if(JSON.stringify(next)!==JSON.stringify(prev))AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));return next;});},60000);return()=>{mounted=false;clearInterval(timer);};},[]);
 useEffect(()=>{(async()=>{try{
  const day=localDayKey();
  const catalog=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_CATALOG)||'null');
  if(catalog?.day===day){setSports(arr(catalog.sports));setMarkets(arr(catalog.markets));setCatalogCount(arr(catalog.markets).length);setEligibleCount(arr(catalog.markets).filter(eligible).length);}
  const cache=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_SCAN)||'null');
  if(cache?.day===day&&Array.isArray(cache.events)){   setSports(arr(cache.sports));setMarkets(arr(cache.markets));setEvents(cache.events.filter(e=>eventMarketRows(e).length>0));   setCatalogCount(arr(cache.markets).length);setEligibleCount(arr(cache.markets).filter(eligible).length);
   setLastUpdate(new Date(cache.scannedAt||Date.now()).toLocaleString());
   setStatus('Scanarea zilnică este disponibilă local: '+cache.events.length+' meciuri salvate. Cererile noi vor folosi aceste date fără apel API.');
  }
 }catch(e){setStatus('Nu am putut încărca memoria scanării zilnice: '+e.message);}})();},[]);
 const clearObsoleteApiCache=async()=>{
  try{
   const keys=await AsyncStorage.getAllKeys();
   const obsolete=keys.filter(k=>k.startsWith('rundown_response_v2_')&&!['rundown_response_v2_/sports','rundown_response_v2_/markets'].includes(k));
   for(let i=0;i<obsolete.length;i+=100)await AsyncStorage.multiRemove(obsolete.slice(i,i+100));
   return obsolete.length;
  }catch(_){return 0;}
 };
 const request=async(path)=>{
  const cacheKey='rundown_response_v2_'+path;
  const lower=String(path).toLowerCase();
  // Persistăm numai cataloagele globale. Răspunsurile cu evenimente și cote
  // pot avea sute de KB și umpleau AsyncStorage (SQLITE_FULL).
  const cacheable=lower==='/sports'||lower==='/markets';
  if(cacheable){
   try{const cached=JSON.parse(await AsyncStorage.getItem(cacheKey)||'null');if(cached?.savedAt&&Date.now()-cached.savedAt<24*60*60*1000&&cached.data)return cached.data;}catch(_){}
  }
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
  let parsed;
  try{parsed=JSON.parse(body);}catch(_){throw new Error('Răspuns API invalid.');}
  if(cacheable){
   try{await AsyncStorage.setItem(cacheKey,JSON.stringify({savedAt:Date.now(),data:parsed}));}
   catch(storageError){await clearObsoleteApiCache();try{await AsyncStorage.setItem(cacheKey,JSON.stringify({savedAt:Date.now(),data:parsed}));}catch(_){/* Datele API rămân utilizabile în memorie chiar dacă telefonul nu permite cache. */}}
  }
  return parsed;
 };
const searchManualMatch=async()=>{
  const q=manualMatchQuery.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  const date=String(manualMatchDate||'').trim();
  if(!q){Alert.alert('Introdu meciul','Scrie numele echipelor, de exemplu Arsenal Chelsea.');return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){Alert.alert('Data invalidă','Introdu data în format AAAA-LL-ZZ.');return;}
  const tokens=q.split(' ').filter(x=>x.length>1&&!['vs','v','the','fc','cf','ac','sc'].includes(x));
  if(!tokens.length){Alert.alert('Căutare prea scurtă','Introdu numele ambelor echipe.');return;}
  setBusy(true);setManualCalcMatches([]);setManualCalcSelectedId(null);setManualCalcStatus('Conectare la TheRundown…');
  setProgress('Verific mai întâi meciurile deja salvate pe telefon…');
  // Prioritate memorie locală: meciurile cu cote salvate nu consumă credite TheRundown.
  const localPool=mergeSavedMatchLists(savedMatches,events,manualCalcMatches.map(x=>x?.event).filter(Boolean));
  const localMatch=localPool.find(ev=>{
   const when=eventTime(ev);
   if(!when||String(when).slice(0,10)!==date)return false;
   const teams=eventTeams(ev);
   const hay=(teams.home+' '+teams.away).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ');
   return tokens.every(token=>hay.includes(token));
  });
  if(localMatch){
   const rows=eventMarketRows(localMatch,{includeAll:true,allowAnyOdds:true});
   const item={event:localMatch,score:tokens.length,teams:eventTeams(localMatch),rowsCount:rows.length};
   setManualCalcMatches([item]);
   setManualCalcSelectedId(String(localMatch.event_id??localMatch.id));
   setEvents(prev=>mergeSavedMatchLists(prev,[localMatch]));
   setManualCalcStatus(rows.length
    ?'Meci găsit în memoria locală: '+item.teams.home+' – '+item.teams.away+'. Am folosit cotele deja salvate; 0 solicitări TheRundown.'
    :'Meciul există deja în memoria locală, dar nu are cote salvate. Nu am consumat credite API.');
   setStatus(rows.length
    ?'Căutare individuală din memoria locală: '+item.teams.home+' – '+item.teams.away+'. Nu s-a apelat TheRundown.'
    :'Meci găsit în lista salvată, fără cote memorate. Nu s-a apelat TheRundown.');
   setProgress('');
   setBusy(false);
   return;
  }
  if(!key.trim()){const msg='Meciul nu este salvat local. Pentru a-i căuta online cotele, salvează cheia TheRundown în CONFIGURARE.';setManualCalcStatus(msg);setStatus(msg);setProgress('');setBusy(false);return;}
  setProgress('Meciul nu există în lista salvată. Caut online numai meciul introdus…');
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
   const searchMarketIds=[...new Set(marketCatalog.filter(m=>/(moneyline|winner|1x2|match result|total|goals|over.?under)/i.test(marketName(m))).map(m=>String(m.market_id??m.id??'')).filter(x=>/^\d+$/.test(x)))].slice(0,12);
   const marketQuery=searchMarketIds.length?searchMarketIds.join(','):'1,2,3,41,42,43';
   const found=new Map();
   for(let i=0;i<soccerSports.length;i++){
    const sp=soccerSports[i],sid=sp.sport_id??sp.id;
    if(!sid)continue;
    const progressText='Caut '+tokens.join(' + ')+' · '+date+' · '+sportLabel(sp)+' ('+(i+1)+'/'+soccerSports.length+')';setProgress(progressText);setManualCalcStatus(progressText);
    const path='/sports/'+encodeURIComponent(String(sid))+'/events/'+date+'?market_ids='+encodeURIComponent(marketQuery)+'&affiliate_ids='+encodeURIComponent(BOOKS)+'&main_line=false&hide_closed=true';
    const data=await request(path);
    for(const ev of extractEvents(data)){
     const teams=eventTeams(ev);
     const hay=(teams.home+' '+teams.away).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ');
     const score=tokens.reduce((n,w)=>n+(hay.includes(w)?1:0),0);
     if(score===tokens.length){
      const id=String(ev.event_id??ev.id??'');
      if(id)found.set(id,{...ev,_manualSport:sportLabel(sp),_manualSportId:String(sid)});
     }
    }
    if(found.size)break;
   }
   if(!found.size){
    const msg='Nu am găsit meciul în competițiile europene pentru '+date+'. Verifică data și numele echipelor. Au fost verificate '+soccerSports.length+' competiții. Dacă meciul este în altă ligă sau API-ul nu îl acoperă, nu există cote de afișat.';
    setManualCalcMatches([]);setManualCalcStatus(msg);setStatus(msg);
    return;
   }
   const detailed=[];
   for(const [id,baseEvent] of found){
    setProgress('Am găsit '+eventTeams(baseEvent).home+' – '+eventTeams(baseEvent).away+'. Încarc toate piețele și cotele disponibile…');
    let fullEvent=baseEvent;
    try{
     const detail=await request('/events/'+encodeURIComponent(id)+'/markets?affiliate_ids='+encodeURIComponent(BOOKS)+'&main_line=false&hide_closed=true');
     const detailEvent=extractEvents(detail).find(x=>String(x.event_id??x.id??'')===id)||arr(detail?.events||detail?.data?.events)[0]||detail?.event||detail?.data;
     if(detailEvent&&typeof detailEvent==='object'){
      const merged={...baseEvent,...detailEvent};
      if(!arr(merged.markets).length&&arr(detailEvent.markets).length)merged.markets=detailEvent.markets;
      fullEvent=merged;
     }
    }catch(detailError){
     setStatus('Meci găsit. Nu am putut încărca toate piețele; afișez cotele returnate la căutarea meciului. '+detailError.message);
    }
    const rows=eventMarketRows(fullEvent,{includeAll:true,allowAnyOdds:true});
    detailed.push({event:fullEvent,score:tokens.length,teams:eventTeams(fullEvent),rowsCount:rows.length});
   }
   setManualCalcMatches(detailed);
   const successMessage='Meci găsit: '+detailed.length+'. Încarc selecțiile și cotele…';setManualCalcStatus(successMessage);
   setManualCalcSelectedId(String(detailed[0].event.event_id??detailed[0].event.id));
   setEvents(prev=>[...new Map([...arr(prev),...detailed.map(x=>x.event)].map(e=>[String(e.event_id??e.id),e])).values()]);
   await persistSavedMatches([...arr(savedMatches),...detailed.map(x=>x.event)]);
   setSavedMatches(prev=>[...new Map([...arr(prev),...detailed.map(x=>x.event)].map(e=>[String(e.event_id??e.id),e])).values()]);
   const finalMessage='Căutare online reușită: '+detailed.length+' meci găsit pentru '+date+'. Datele și piețele au fost cerute direct de la TheRundown, fără filtrele robotului.';setManualCalcStatus(finalMessage);setStatus(finalMessage);
  }catch(e){const msg='Eroare la căutarea online: '+e.message;setManualCalcStatus(msg);setStatus(msg);}
  finally{setProgress('');setBusy(false);}
 };
 const addCalculatorSelection=(ticketIndex,event,row)=>{
  const t=eventTeams(event);
  const p={eventId:event.event_id??event.id,match:t.home+' – '+t.away,selection:row.selection+(row.line!==''?' '+row.line:''),odd:row.odd,prob:Number.isFinite(row.prob)?row.prob:1/row.odd,probMethod:Number.isFinite(row.prob)?'fără marja casei':'implicită din cotă',when:eventTime(event),marketId:row.marketId,market:row.market,book:row.book,state:'pending'};
  addManualPick(ticketIndex,p);
 };
 const addManualPick=(ticketIndex,pick)=>{if(!Number.isFinite(Number(pick.odd))||Number(pick.odd)<=1){Alert.alert('Cotă invalidă','Selecția nu are o cotă zecimală validă mai mare decât 1,00.');return;}setManualTickets(prev=>{const next=[0,1].map(i=>arr(prev[i]));const list=next[ticketIndex];const duplicate=list.some(x=>String(x.eventId)===String(pick.eventId)&&String(x.market)===String(pick.market)&&String(x.selection)===String(pick.selection)&&String(x.book)===String(pick.book));if(duplicate){Alert.alert('Selecție existentă','Acest pariu este deja pe biletul ales.');return prev;}list.push(pick);AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));Alert.alert('Adăugat','Selecția a fost adăugată pe biletul '+(ticketIndex+1)+'.');return next;});};
 const removeManualPick=(ticketIndex,pickIndex)=>{setManualTickets(prev=>{const next=[0,1].map(i=>arr(prev[i]));next[ticketIndex]=next[ticketIndex].filter((_,i)=>i!==pickIndex);AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));return next;});};
 const clearManualTicket=ticketIndex=>{Alert.alert('Golești biletul '+(ticketIndex+1)+'?','Toate selecțiile manuale de pe acest bilet vor fi șterse.',[{text:'Renunță',style:'cancel'},{text:'Golește',style:'destructive',onPress:()=>setManualTickets(prev=>{const next=[0,1,2].map(i=>arr(prev[i]));next[ticketIndex]=[];AsyncStorage.setItem(STORE_MANUAL_TICKETS,JSON.stringify(next));return next;})}]);};

 const saveMonthlyBudget=async()=>{const value=Number(String(budgetDraft).replace(',','.'));if(!Number.isFinite(value)||value<0){Alert.alert('Buget invalid','Introdu o sumă validă, zero sau mai mare.');return;}const normalized=value.toFixed(2);await AsyncStorage.setItem('football_hub_monthly_budget_v1',normalized);setMonthlyBudget(normalized);Alert.alert('Buget salvat','Bugetul lunar a fost salvat local pe telefon.');};
 const saveKey=async()=>{if(!key.trim()){Alert.alert('Cheie lipsă','Introdu cheia TheRundown API.');return;}await AsyncStorage.setItem('api_key',key.trim());setSaved(true);setStatus('Cheia TheRundown a fost salvată local pe telefon.');};
 const saveFootballKey=async()=>{if(!footballKey.trim()){Alert.alert('Cheie lipsă','Introdu cheia API-Football.');return;}await AsyncStorage.setItem('api_football_key',footballKey.trim());setFootballSaved(true);setFootballStatus('Cheia API-Football a fost salvată local. Apasă VERIFICĂ pentru testarea conexiunii.');};
  const saveSportmonksKey=async()=>{if(!sportmonksKey.trim())return Alert.alert('Token lipsă','Introdu tokenul Sportmonks.');await SecureStore.setItemAsync('sportmonks_token',sportmonksKey.trim());await AsyncStorage.removeItem('sportmonks_token');setSportmonksSaved(true);setSportmonksStatus('Tokenul Sportmonks a fost salvat securizat pe telefon.');};
  const testSportmonks=async()=>{if(!sportmonksKey.trim())return Alert.alert('Token lipsă','Introdu și salvează tokenul Sportmonks.');setBusy(true);setSportmonksStatus('Verific accesul Sportmonks…');try{const message=await testSportmonksToken(sportmonksKey.trim());await SecureStore.setItemAsync('sportmonks_token',sportmonksKey.trim());await AsyncStorage.removeItem('sportmonks_token');setSportmonksSaved(true);setSportmonksStatus(message);}catch(e){setSportmonksStatus('Test Sportmonks nereușit: '+e.message);}finally{setBusy(false);}};
  const runMatchAnalysis=async(event)=>{if(busy||!event)return;const teams=eventTeams(event),eventId=String(event.event_id??event.id??'');if(!eventId)return Alert.alert('Meci invalid','Meciul selectat nu are un ID valid.');if(!teams.home||!teams.away||teams.home==='Gazde'||teams.away==='Oaspeți')return Alert.alert('Echipe incomplete','Nu pot porni analiza fără numele ambelor echipe.');if(!footballKey.trim()&&!sportmonksKey.trim())return Alert.alert('Motoare neconfigurate','Adaugă cheia API-Football și/sau tokenul Sportmonks în CONFIGURARE.');setBusy(true);setProgress('Protejez meciul salvat și pornesc cele trei motoare…');try{const preserved=mergeSavedMatchLists(savedMatches,[event]);setSavedMatches(preserved);try{await persistSavedMatches(preserved);}catch(saveError){setStatus('Atenție: analiza continuă, dar copia de siguranță a meciului nu a putut fi actualizată: '+saveError.message);}setProgress('Analizez API-Football, Sportmonks și modelul statistic Poisson…');const result=await analyzeFootballMatch({home:teams.home,away:teams.away,date:eventTime(event),apiFootballKey:footballKey.trim(),sportmonksToken:sportmonksKey.trim()});let model={available:false,reason:'Modelul statistic nu a putut procesa datele returnate.',firstHalfAvailable:false};try{model=buildStatisticalModel(result?.apiFootball||null);}catch(modelError){model={available:false,reason:'Eroare în motorul statistic: '+(modelError?.message||'date invalide'),firstHalfAvailable:false};}setStatModel(model);setMatchAnalysis({eventId,...result});setProgress('');}catch(e){setMatchAnalysis({eventId,error:e?.message||'Eroare necunoscută la analiză.'});setStatus('Analiza meciului a întâmpinat o eroare. Meciurile salvate au fost păstrate. '+(e?.message||''));}finally{setProgress('');setBusy(false);}};
 useEffect(()=>{if(chatHydrated.current)AsyncStorage.setItem('personal_assistant_history_v1',JSON.stringify(chatMessages.slice(-80))).catch(()=>{});},[chatMessages]);
 const saveGroqKey=async()=>{if(!groqKey.trim())return Alert.alert('Cheie lipsă','Introdu cheia Groq API.');try{await SecureStore.setItemAsync('groq_api_key',groqKey.trim());setGroqSaved(true);Alert.alert('Salvat','Asistentul personal este configurat. Cheia este păstrată securizat pe telefon.');}catch(e){Alert.alert('Eroare','Nu am putut salva cheia: '+e.message);}};
 const askFootballChat=async()=>{const question=chatInput.trim();if(!question||chatBusy)return;if(!groqKey.trim())return Alert.alert('Asistent neconfigurat','Adaugă cheia Groq API în CONFIGURARE.');const chosen=[...events,...savedMatches].find(e=>String(e.event_id??e.id)===String(selectedEventId));const teams=chosen?eventTeams(chosen):null;const rows=chosen?eventMarketRows(chosen,{includeAll:true,allowAnyOdds:true}).slice(0,35).map(x=>({market:x.market,selection:x.selection,line:x.line,odds:x.odd,bookmaker:bookmakerName(x.book)})):[];const model=statModel&&matchAnalysis?.eventId===String(selectedEventId)?statModel:null;const context={match:teams?teams.home+' – '+teams.away:'Niciun meci selectat',kickoff:chosen?eventTime(chosen):null,realOddsMarkets:rows,statisticalModel:model?{expectedGoals:[model.expectedHome,model.expectedAway],confidenceIndex:model.confidenceIndex,oneXTwo:{home:model.homeWin,draw:model.draw,away:model.awayWin},over25:model.over25,btts:model.btts,doubleChance:model.doubleChance,goalRanges:model.ranges}:null,analysisSources:matchAnalysis?.eventId===String(selectedEventId)?{apiFootball:!!matchAnalysis.apiFootball?.available,sportmonks:!!matchAnalysis.sportmonks?.available}:null,bestValueMarkets:model?rows.map(r=>({market:r.market,selection:r.selection,odds:r.odd,...evaluateMarketValue(model,r,teams.home,teams.away)})).filter(x=>Number.isFinite(x.edge)&&x.edge>=0.02).sort((x,y)=>y.expectedReturn-x.expectedReturn).slice(0,8):[]};const next=[...chatMessages,{role:'user',content:question}];setChatMessages(next);setChatInput('');setChatBusy(true);try{const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{'Authorization':'Bearer '+groqKey.trim(),'Content-Type':'application/json'},body:JSON.stringify({model:'openai/gpt-oss-120b',temperature:0.25,max_tokens:1100,messages:[{role:'system',content:'Ești ATENA, asistentul personal permanent din aplicația ROBOT FOTBAL EUROPA. Ești un asistent general, nu doar un analist de fotbal: poți conversa natural în română despre viața de zi cu zi, tehnologie, explicații, planificare, învățare, călătorii și alte subiecte. Răspunde clar, direct și prietenos. Nu pretinde că ai acces la internet în timp real, la locație, la telefon sau la aplicații dacă aceste date nu ți-au fost furnizate. Dacă întrebarea cere informații actuale pe care nu le poți verifica, spune că trebuie verificată sursa. Când utilizatorul întreabă despre fotbal, folosește contextul ROBOT FOTBAL EUROPA: separă cotele reale de probabilitățile statistice, nu inventa accidentări, formații, cote, statistici sau procente și spune explicit când lipsesc datele. Nu modifica și nu genera bilete și nu salva meciuri decât dacă utilizatorul cere explicit. Nu garanta câștiguri și nu încuraja mize mari. Răspunde exclusiv în limba română.'},{role:'system',content:'CONTEXT LIVE DIN ROBOT FOTBAL EUROPA (JSON): '+JSON.stringify(context)},...next.slice(-12).map(m=>({role:m.role,content:m.content}))]})});const body=await response.json();if(!response.ok)throw new Error(body?.error?.message||('HTTP '+response.status));const answer=body?.choices?.[0]?.message?.content;if(!answer)throw new Error('Răspuns gol de la chatbot.');setChatMessages(prev=>[...prev,{role:'assistant',content:answer}]);}catch(e){setChatMessages(prev=>[...prev,{role:'assistant',content:'Nu am putut obține analiza: '+e.message+'. Verifică cheia Groq și conexiunea la internet.'}]);}finally{setChatBusy(false);}};
 const testFootballKey=async()=>{if(!footballKey.trim())return Alert.alert('Cheie lipsă','Introdu și salvează cheia API-Football.');setBusy(true);setFootballStatus('Verific cheia API-Football…');try{const response=await fetch('https://v3.football.api-sports.io/status',{method:'GET',headers:{'x-apisports-key':footballKey.trim()}});const body=await response.json();if(!response.ok)throw new Error('HTTP '+response.status+' · '+JSON.stringify(body).slice(0,240));const account=body.response||{};setFootballStatus('Conexiune API-Football reușită. Cereri rămase astăzi: '+(account.requests?.current??'necunoscut')+' / '+(account.requests?.limit??'necunoscut')+'.');}catch(e){setFootballStatus('Verificare eșuată: '+e.message);}finally{setBusy(false);}};
 const loadCatalog=async()=>{
  if(!key.trim())return Alert.alert('Cheie lipsă','Introdu cheia TheRundown.');
  setBusy(true);
  await clearObsoleteApiCache();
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
   const ss=arr(s.sports||s.data||s),mm=arr(m.markets||m.data||m);
   try{await AsyncStorage.setItem(STORE_DAILY_CATALOG,JSON.stringify({day,sports:ss,markets:mm,savedAt:new Date().toISOString()}));}
   catch(storageError){throw new Error('Catalogul a fost primit de la API, dar telefonul nu are spațiu pentru salvarea lui. Datele vechi de cache au fost curățate; eliberează spațiu în memoria telefonului și reîncearcă. Detalii: '+storageError.message);}
   setSports(ss);setMarkets(mm);const elig=mm.filter(eligible);setCatalogCount(mm.length);setEligibleCount(elig.length);
   setStatus('Catalog zilnic salvat: '+ss.length+' competiții, '+mm.length+' piețe totale. Nu va fi cerut din nou API-ului astăzi.');
  }catch(e){setStatus(e.message);}finally{setBusy(false);}
 };
 const analyze=async()=>{
   if(!key.trim())return Alert.alert('Cheie lipsă','Introdu cheia API.');
   const day=localDayKey();
   const dailyCache=JSON.parse(await AsyncStorage.getItem(STORE_DAILY_SCAN)||'null');
   if(dailyCache?.day===day&&dailyCache.complete===true&&Array.isArray(dailyCache.events)){
    setBusy(true);setProgress('Folosesc scanarea zilnică salvată. Nu apelez TheRundown…');
    try{
     const cachedEvents=dailyCache.events;
     setSports(dailyCache.sports||[]);setMarkets(dailyCache.markets||[]);
     setCatalogCount(arr(dailyCache.markets).length);setEligibleCount(arr(dailyCache.markets).filter(eligible).length);
     const visible=cachedEvents.filter(e=>eventMarketRows(e).length>0);
     setEvents(visible);
     setLastUpdate(new Date(dailyCache.scannedAt||Date.now()).toLocaleString());
     setStatus('Scanarea zilnică este completă: '+cachedEvents.length+' meciuri disponibile. Datele și piețele sunt citite din telefon; 0 credite API consumate astăzi pentru această scanare. Niciun meci și niciun bilet nu au fost salvate automat. Folosește SALVEAZĂ MEciul sau generatorul manual numai când dorești.');
    }catch(e){setStatus('Eroare la folosirea scanării salvate: '+e.message);}
    finally{setProgress('');setBusy(false);}
    return;
   }
   if(!markets.length)return Alert.alert('Catalog necesar','Apasă mai întâi „Încarcă catalogul”.');
   setBusy(true);setEvents([]);setTickets([]);setProgress('Pregătesc piețele eligibile din catalog…');
   try{
    const eligibleMarkets=markets.filter(eligible);
    const eligibleIds=[...new Set(eligibleMarkets.map(m=>Number(m.market_id??m.id)).filter(n=>Number.isInteger(n)&&n>0))];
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
    const datesResponse=dailyCache?.day===day&&dailyCache.datesResponse
     ?dailyCache.datesResponse
     :await request('/sports/dates?format=epoch&exclude_canceled=true&sport_ids='+ids.join(','));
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
     setProgress('Calendarul nu conține date utilizabile. Verific direct următoarele 7 zile pentru fiecare competiție europeană…');
     for(const sp of soccer){
      for(let offset=0;offset<=7;offset++){
       const d=new Date(today);d.setUTCDate(d.getUTCDate()+offset);
       tasks.push({sp,date:d.toISOString().slice(0,10)});
      }
     }
    }
    if(!(dailyCache?.day===day&&dailyCache.datesResponse)){
     await AsyncStorage.setItem(STORE_DAILY_SCAN,JSON.stringify({day,scannedAt:new Date().toISOString(),sports,markets,datesResponse,events:arr(dailyCache?.events),completedBatches:arr(dailyCache?.completedBatches),complete:false,stats:{calendarDownloaded:true}}));
    }
    const allEvents=new Map(arr(dailyCache?.events).map(event=>[String(event.event_id??event.id),event]));
    const completedBatches=new Set(arr(dailyCache?.completedBatches));
    let calls=0,marketCatalogCalls=0,marketsRequested=0,skippedBatches=0;
    for(let ti=0;ti<tasks.length;ti++){
     const task=tasks[ti],sid=task.sp.sport_id??task.sp.id;
     setProgress('Catalogul piețelor: '+sportLabel(task.sp)+' · '+task.date+' · '+(ti+1)+'/'+tasks.length);
     // Evităm un apel suplimentar de catalog pentru fiecare competiție și zi.
     // Catalogul global /markets este deja memorat; cerem doar piețele eligibile.
     let availableIds=eligibleIds.map(String);
     const batches=[];
     for(let i=0;i<availableIds.length;i+=12)batches.push(availableIds.slice(i,i+12));
     for(let bi=0;bi<batches.length;bi++){
      const batch=batches[bi];
      const batchKey=sid+'|'+task.date+'|'+batch.join(',');
      if(completedBatches.has(batchKey)){skippedBatches++;continue;}
      setProgress('Descarc '+sportLabel(task.sp)+' · '+task.date+' · grup de piețe '+(bi+1)+'/'+batches.length+' · '+(calls+1)+' cereri noi');
      const path='/sports/'+sid+'/events/'+task.date+'?market_ids='+batch.join(',')+'&affiliate_ids='+BOOKS+'&main_line=false&hide_closed=true';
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
      completedBatches.add(batchKey);
      const checkpoint={day,scannedAt:new Date().toISOString(),sports,markets,datesResponse,events:[...allEvents.values()],completedBatches:[...completedBatches],complete:false,stats:{competitions:soccer.length,calendarTasks:tasks.length,calls,marketsRequested,matches:allEvents.size}};
      await AsyncStorage.setItem(STORE_DAILY_SCAN,JSON.stringify(checkpoint));
     }
     const current=[...allEvents.values()].filter(e=>eventMarketRows(e).length>0);
     setEvents(current);
    }
    const ev=[...allEvents.values()];
    const totalBatches=tasks.reduce((n,task)=>n+Math.ceil(eligibleIds.length/12),0);
    const complete=completedBatches.size>=totalBatches;
    const dailySnapshot={day:localDayKey(),scannedAt:new Date().toISOString(),sports,markets,datesResponse,events:ev,completedBatches:[...completedBatches],complete,stats:{competitions:soccer.length,calendarTasks:tasks.length,totalBatches,completedBatches:completedBatches.size,marketCatalogCalls,calls,marketsRequested,matches:ev.length}};
    await AsyncStorage.setItem(STORE_DAILY_SCAN,JSON.stringify(dailySnapshot));
    const picks=collectPicks(ev);
    const withOdds=ev.filter(e=>eventMarketRows(e).length>0);
    setLastUpdate(new Date().toLocaleString());setProgress('');
    setEvents(withOdds);
    const message='Descărcare zilnică '+(complete?'completă':'parțială')+': '+soccer.length+' competiții europene · '+tasks.length+' zile/competiție · '+calls+' solicitări API noi · '+skippedBatches+' loturi reutilizate din cache · '+completedBatches.size+'/'+totalBatches+' loturi descărcate · '+withOdds.length+' meciuri cu piețe/cote · '+picks.length+' selecții eligibile. Datele fiecărui lot sunt salvate imediat; dacă scanarea se întrerupe, la reluare se descarcă numai loturile lipsă. După finalizare, restul zilei se folosesc datele locale, fără alte credite API. Meciurile și biletele nu se salvează automat.';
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
     const detail=await request('/events/'+encodeURIComponent(id)+'/markets?affiliate_ids='+encodeURIComponent(BOOKS)+'&main_line=false&hide_closed=true');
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
   await persistSavedMatches(next);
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
const openPopularMatches=()=>{setTab('populare');if(!popularEvents.length)loadActionNetworkPopular();};
 const loadActionNetworkPopular=async()=>{  if(popularLoading)return;
  setPopularLoading(true);setPopularStatus('Conectare directă la statisticile publice Action Network…');
  try{
   const d=new Date(),date=String(d.getFullYear())+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0');
   const url='https://api.actionnetwork.com/web/v2/scoreboard/publicbetting/soccer?bookIds=15&periods=event&date='+date;
   const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'}});
   const body=await response.text();
   if(!response.ok)throw new Error('Action Network a răspuns HTTP '+response.status+'. '+body.slice(0,160));
   let json;try{json=JSON.parse(body);}catch(e){throw new Error('Sursa nu a returnat date JSON valide.');}
   const list=actionNetworkGames(json);
   if(!list.length)throw new Error('Feed-ul Action Network nu a returnat procente publice pentru meciurile de fotbal disponibile acum.');
   setPopularEvents(list);setPopularUpdated(new Date().toLocaleString());
   setPopularStatus('Au fost încărcate '+list.length+' evenimente cu procente publice. Ordonarea folosește numărul de tichete când sursa îl furnizează; lipsa numărului este marcată, nu estimată.');
   await AsyncStorage.setItem('action_network_soccer_cache_v1',JSON.stringify({savedAt:new Date().toISOString(),events:list}));
  }catch(e){
   setPopularStatus('Nu am putut încărca statisticile live: '+e.message);
   try{const cache=JSON.parse(await AsyncStorage.getItem('action_network_soccer_cache_v1')||'null');if(cache?.events?.length){setPopularEvents(cache.events);setPopularUpdated('Date păstrate pe telefon · '+new Date(cache.savedAt).toLocaleString());}}catch(_){}
  }finally{setPopularLoading(false);}
 };
  const generateManual=async()=>{if(busy)return;const source=[...new Map(savedMatches.filter(e=>e&&e.event_id!==undefined).map(e=>[String(e.event_id),e])).values()];if(!source.length){Alert.alert('Nu există meciuri','Scanează mai întâi meciurile și încarcă datele cu cote.');return;}setBusy(true);setProgress('Construiesc biletele din meciurile deja salvate. Nu se apelează API-ul…');try{const picks=collectPicks(source),built=buildTickets(picks);if(!built.length){setTickets([]);setStatus('Nu se poate construi niciun bilet care să respecte simultan cota totală minimă 40, cotele individuale între 1.10 și 1.50 și maximum 30 selecții. Nu au fost inventate selecții.');return;}const added=built.map(t=>({...t,createdAt:new Date().toISOString(),legs:t.legs.map(p=>({...p,state:'pending'}))}));await archiveGeneratedTickets(added);const stored=mergeTicketsUnique([...added,...savedTickets]);setSavedTickets(stored);await AsyncStorage.setItem(STORE_TICKETS,JSON.stringify(stored));setTickets(built);setStatus('Generare terminată: '+built.length+' bilete create din '+source.length+' meciuri salvate și '+picks.length+' selecții eligibile.');setTab('bilete_robot');}catch(e){setStatus('Eroare la generarea manuală: '+e.message);}finally{setProgress('');setBusy(false);}};
 const deleteAllTickets=()=>{Alert.alert('Ștergi toate biletele?','Vor fi șterse biletele generate și ambele bilete manuale salvate pe acest telefon. Istoricul arhivat nu va fi modificat.',[{text:'ANULEAZĂ',style:'cancel'},{text:'ȘTERGE TOATE',style:'destructive',onPress:async()=>{try{setTickets([]);setSavedTickets([]);setSavedMatches([]);setManualTickets([[],[]]);await AsyncStorage.multiRemove([STORE_TICKETS,STORE_MATCHES,STORE_MATCHES_BACKUP,STORE_MANUAL_TICKETS]);setStatus('Toate biletele active și selecțiile personale au fost șterse. Istoricul arhivat a fost păstrat.');}catch(e){setStatus('Eroare la ștergerea biletelor: '+e.message);}}}]);};
 const verifySaved=async(ticketToVerify=null)=>{
  const manualLegs=manualTickets.flatMap((legs,ticketIndex)=>arr(legs).map((p,pickIndex)=>({...p,_manualTicket:ticketIndex,_manualPick:pickIndex})));
  const archivedTickets=arr(history).flatMap(batch=>arr(batch.tickets));
  if(!savedTickets.length&&!manualLegs.length&&!archivedTickets.length)return Alert.alert('Nu există bilete','Nu ai bilete salvate sau manuale de verificat.');
  setBusy(true);setProgress(ticketToVerify?'Verific biletul robotului '+(ticketToVerify.id??ticketToVerify.ticketId??'selectat')+'…':'Verific online rezultatele tuturor biletelor…');  let checked=0,updatedCount=0,failed=0;
  try{
   const map=new Map(arr(savedMatches).map(e=>[String(e.event_id??e.id),e]));
   const selectedLegs=ticketToVerify?arr(ticketToVerify.legs):[...savedTickets.flatMap(t=>arr(t.legs)),...manualLegs,...archivedTickets.flatMap(t=>arr(t.legs))];
   const legEventId=p=>p?.eventId??p?.event_id??p?.fixtureId??p?.fixture_id??p?.matchId??p?.match_id??p?.gameId??p?.game_id??p?.event?.event_id??p?.event?.id??p?.fixture?.id??p?.fixture?.fixture_id??p?.id;
   const resolveLegEventId=p=>{const direct=legEventId(p);if(direct!==undefined&&direct!==null&&String(direct)!=='')return String(direct);const label=norm(p?.match||p?.matchName||p?.event_name||'');if(!label)return '';const labelText=String(p?.match||p?.matchName||p?.event_name||'');const parts=labelText.includes(' – ')?labelText.split(' – '):labelText.includes(' — ')?labelText.split(' — '):labelText.split(' - ');if(parts.length<2)return '';const h=norm(parts[0]),a=norm(parts.slice(1).join(' - '));const found=arr(savedMatches).find(e=>{const t=eventTeams(e);return norm(t.home)===h&&norm(t.away)===a;});return found?String(found.event_id??found.id??''):'';};
   const ids=[...new Set(selectedLegs.map(resolveLegEventId).filter(x=>x&&x!=='undefined'&&x!=='null'))];
   for(let i=0;i<ids.length;i++){
    const id=ids[i];
    setProgress('Verific meciul '+(i+1)+'/'+ids.length+' · '+id);
    try{
     const detail=await request('/events/'+encodeURIComponent(id)+'?affiliate_ids=0');
     const found=extractEvents(detail).find(e=>String(e.event_id??e.id)===id)||detail?.event||detail?.data?.event||detail?.data;
     if(found&&typeof found==='object'){
      const old=map.get(id)||{};
      const merged={...old,...found,event_id:found.event_id??found.id??old.event_id??id};
      if(!arr(merged.markets).length)merged.markets=arr(old.markets);
      if(found.score||found.scores||found.result||found.event_status||found.status||found.status_name||found.time_status||found.score_home!==undefined||found.score_away!==undefined||found.home_score!==undefined||found.away_score!==undefined){map.set(id,merged);checked++;}else{map.set(id,merged);failed++;}
     }else failed++;
    }catch(e){failed++;if(/429/.test(String(e.message)))throw e;}
   }
   const allMatches=[...map.values()];
   const next=savedTickets.map(t=>{const selected=!ticketToVerify||t===ticketToVerify||(ticketToVerify.id!==undefined&&ticketToVerify.id!==null&&String(t.id)===String(ticketToVerify.id)&&String(t.createdAt||'')===String(ticketToVerify.createdAt||''));return selected?({...t,legs:arr(t.legs).map(p=>{const e=map.get(resolveLegEventId(p));return e?{...p,state:settlePick(p,e)}:p;})}):t;});
   const nextManual=[0,1].map(i=>arr(manualTickets[i]).map(p=>{const e=map.get(resolveLegEventId(p));return e?{...p,state:settlePick(p,e)}:{...p,state:p.state||'pending'};}));
   const kept=cleanExpiredTickets(next),matches=pruneMatches(allMatches,[...kept,{legs:nextManual.flat()}]);
   const archived=JSON.parse(await AsyncStorage.getItem('history')||'[]');
   const refreshedArchive=archived.map(batch=>({...batch,tickets:arr(batch.tickets).map(t=>({...t,legs:arr(t.legs).map(p=>{const e=map.get(String(legEventId(p)));return e?{...p,state:settlePick(p,e)}:p;})}))}));
   await AsyncStorage.multiSet([[STORE_TICKETS,JSON.stringify(kept)],[STORE_MATCHES,JSON.stringify(matches)],[STORE_MATCHES_BACKUP,JSON.stringify(matches)],[STORE_MANUAL_TICKETS,JSON.stringify(nextManual)],['history',JSON.stringify(refreshedArchive)]]);
   setSavedTickets(kept);setSavedMatches(matches);setManualTickets(nextManual);setHistory(refreshedArchive);
   const won=next.filter(t=>ticketState(t)==='won').length+nextManual.filter(x=>x.length&&ticketState({legs:x})==='won').length;
   const lost=next.filter(t=>ticketState(t)==='lost').length+nextManual.filter(x=>x.length&&ticketState({legs:x})==='lost').length;
   const pending=next.filter(t=>ticketState(t)==='pending').length+nextManual.filter(x=>x.length&&ticketState({legs:x})==='pending').length;
   setProgress('');
   const allTickets=[...kept,...nextManual.filter(x=>x.length).map((legs,i)=>({id:'M'+(i+1),legs}))];const wonCount=allTickets.filter(t=>ticketState(t)==='won').length;const lostCount=allTickets.filter(t=>ticketState(t)==='lost').length;const pendingCount=allTickets.filter(t=>ticketState(t)==='pending').length;setStatus((ticketToVerify?'Biletul robotului '+(ticketToVerify.id??ticketToVerify.ticketId??'selectat')+' verificat. ':'Verificare terminată. ')+ids.length+' meciuri verificate · '+checked+' cu scor/status disponibil · '+failed+' fără rezultat disponibil. Bilete: '+wonCount+' câștigate, '+lostCount+' pierdute, '+pendingCount+' în așteptare. '+(failed?'Rezultatele lipsă rămân în așteptare și pot fi reverificate.':'Statuturile au fost salvate.'));
  }catch(e){setProgress('');setStatus('Verificare întreruptă: '+e.message+'. Rezultatele deja primite au fost păstrate la următoarea verificare.');}
  finally{setBusy(false);}
 };
 // Sincronizare zilnică la deschiderea aplicației și la revenirea în prim-plan.
 // Android poate suspenda aplicația în fundal; sincronizarea se reia la următoarea activare.
 useEffect(()=>{
  let running=false;
  const syncIfDue=async()=>{
   if(running||!key.trim())return;
   try{
    const last=Number(await AsyncStorage.getItem('football_hub_last_auto_sync_v1')||0);
    if(Date.now()-last<24*60*60*1000)return;
    running=true;
    await AsyncStorage.setItem('football_hub_last_auto_sync_v1',String(Date.now()));
    await loadActionNetworkPopular();
   }catch(e){
    await AsyncStorage.removeItem('football_hub_last_auto_sync_v1').catch(()=>{});
    setStatus('Actualizarea automată zilnică nu a putut fi finalizată: '+(e.message||'eroare necunoscută')+'. Reîncearcă manual.');
   }finally{running=false;}
  };
  const sub=AppState.addEventListener('change',state=>{if(state==='active')syncIfDue();});
  syncIfDue();
  return()=>sub.remove();
 },[key,events,savedMatches,savedTickets,manualTickets]);
 const dotColor=s=>s==='won'?'#35d17b':s==='lost'?'#ff5252':s==='void'?'#aab4c0':'#ffd34e';
 const dotLabel=s=>s==='won'?'CÂȘTIGAT':s==='lost'?'PIERDUT':s==='void'?'ANULAT':'ÎN AȘTEPTARE';
 const archiveGeneratedTickets=async(added)=>{if(!arr(added).length)return;const old=JSON.parse(await AsyncStorage.getItem('history')||'[]');const known=new Set(old.flatMap(b=>arr(b.tickets).map(ticketSignature)));const fresh=added.filter(t=>!known.has(ticketSignature(t)));if(!fresh.length)return;const next=[{savedAt:new Date().toISOString(),tickets:fresh},...old].slice(0,2000);await AsyncStorage.setItem('history',JSON.stringify(next));setHistory(next);};
 const totalEvents=events.length;
 return <SafeAreaView style={styles.safe}><View style={styles.header}><Text style={styles.brand}>ROBOT FOTBAL EUROPA</Text><Text style={styles.sub}>MATCH CENTER  ·  STATISTICĂ  ·  DATE REALE</Text></View>
  {tab!=='hub'&&<View style={styles.pageNav}><Pressable onPress={goBack} style={styles.homeButton}><Text style={styles.homeButtonText}>‹ ÎNAPOI</Text></Pressable><Text style={styles.pageName}>{({analiza:'ANALIZĂ STATISTICĂ',populare:'MECIURI POPULARE',meciuri:'MECIURI ȘI PIEȚE',bilete:'BILETELE MELE',bilete_robot:'BILETE ROBOT',istoric:'ISTORIC BILETE',setari:'CONFIGURARE'})[tab]||'ROBOT FOTBAL EUROPA'}</Text></View>}
  <ScrollView contentContainerStyle={styles.content}>
  {tab==='hub'&&<>
  <View style={styles.homeTop}>
   <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
    <View><Text style={styles.homeEyebrow}>CENTRU DE ANALIZĂ FOTBALISTICĂ</Text><Text style={styles.homeTitle}>ROBOT FOTBAL</Text><Text style={styles.homeSubtitle}>EUROPA · DATE REALE · PROBABILITĂȚI</Text></View>
    <View style={{backgroundColor:'#153d2b',borderColor:'#2b8b59',borderWidth:1,borderRadius:18,paddingHorizontal:12,paddingVertical:9,alignItems:'center'}}><View style={{width:8,height:8,borderRadius:5,backgroundColor:'#48e28c',marginBottom:5}}/><Text style={{color:'#a9f5c5',fontSize:9,fontWeight:'900'}}>SISTEM</Text><Text style={{color:'#eaffef',fontSize:10,fontWeight:'900'}}>{saved?'CONECTAT':'NECONFIGURAT'}</Text></View>
   </View>
   <View style={{flexDirection:'row',justifyContent:'space-between',marginTop:18}}>
    <Text style={{color:'#a9c8b7',fontSize:10}}>ACTUALIZARE: {lastUpdate||'ÎNCĂ NEACTUALIZAT'}</Text>
    <Text style={{color:'#7ce8a2',fontSize:10,fontWeight:'900'}}>DATE VERIFICATE</Text>
   </View>
  </View>
  <View style={styles.homeStats}>
   <View style={styles.homeStat}><Text style={styles.homeStatValue}>{events.length}</Text><Text style={styles.homeStatLabel}>MECIURI</Text></View>
   <View style={styles.homeStat}><Text style={styles.homeStatValue}>{events.reduce((n,e)=>n+eventMarketRows(e).length,0)}</Text><Text style={styles.homeStatLabel}>COTE REALE</Text></View>
   <View style={styles.homeStat}><Text style={styles.homeStatValue}>{savedTickets.length}</Text><Text style={styles.homeStatLabel}>BILETE ROBOT</Text></View>
  </View>
  <Text style={styles.homeSection}>SCANNERE MECIURI</Text>
  <View style={{flexDirection:'row',gap:9,marginBottom:17}}>
   <Pressable style={[styles.homeAction,{flex:1,minHeight:86,marginBottom:0}]} onPress={()=>{setMatchFilter('next7');setTab('meciuri');}}>
    <View style={[styles.homeActionIcon,{backgroundColor:'#173f2b'}]}><Text style={styles.homeActionGlyph}>◷</Text></View><View style={styles.homeActionCopy}><Text style={styles.homeActionTitle}>PRE-MATCH</Text><Text style={styles.homeActionDesc}>Meciurile următoare și piețele disponibile</Text></View>
   </Pressable>
   <Pressable style={[styles.homeAction,{flex:1,minHeight:86,marginBottom:0}]} onPress={()=>{setMatchFilter('live');setTab('meciuri');}}>
    <View style={[styles.homeActionIcon,{backgroundColor:'#48252c'}]}><Text style={[styles.homeActionGlyph,{color:'#ff8d9b'}]}>●</Text></View><View style={styles.homeActionCopy}><Text style={styles.homeActionTitle}>LIVE SCANNER</Text><Text style={styles.homeActionDesc}>Evenimente în desfășurare, dacă feed-ul le oferă</Text></View>
   </Pressable>
  </View>
  <Text style={styles.homeSection}>ANALIZĂ ȘI PIEȚE</Text>
  <View style={styles.hubGrid}>
   <Pressable style={[styles.hubTile,styles.tileMint]} onPress={()=>setTab('analiza')}><Text style={styles.tileIcon}>▥</Text><Text style={styles.tileTitle}>ANALIZĂ STATISTICĂ</Text><Text style={styles.tileDesc}>Model Poisson, probabilități, xG și comparație cu piețele.</Text></Pressable>
   <Pressable style={[styles.hubTile,styles.tileGold]} onPress={()=>setTab('meciuri')}><Text style={[styles.tileIcon,{color:'#ffc27b'}]}>⚽</Text><Text style={styles.tileTitle}>MECIURI ȘI COTE</Text><Text style={styles.tileDesc}>Deschide fiecare meci și consultă piețele reale disponibile.</Text></Pressable>
   <Pressable style={[styles.hubTile,styles.tileBlue]} onPress={()=>setTab('populare')}><Text style={[styles.tileIcon,{color:'#8ebaff'}]}>▤</Text><Text style={styles.tileTitle}>POPULARITATE</Text><Text style={styles.tileDesc}>Procente publice bilete și bani, numai când sursa le publică.</Text></Pressable>
   <Pressable style={[styles.hubTile,styles.tilePurple]} onPress={()=>setTab('bilete_robot')}><Text style={[styles.tileIcon,{color:'#c2a2ff'}]}>▣</Text><Text style={styles.tileTitle}>BILETE ROBOT</Text><Text style={styles.tileDesc}>{savedTickets.length} bilete salvate · verificare și istoric rezultate.</Text></Pressable>
  </View>
  <Text style={styles.homeSection}>MECIURI DISPONIBILE</Text>
  {(()=>{const list=[...new Map([...events,...savedMatches].filter(e=>e&&(e.event_id??e.id)!==undefined).map(e=>[String(e.event_id??e.id),e])).values()].sort((a,b)=>new Date(eventTime(a)||0).getTime()-new Date(eventTime(b)||0).getTime()).slice(0,4);return list.length?list.map((e,i)=>{const teams=eventTeams(e),rows=eventMarketRows(e,{allowAnyOdds:true});return <Pressable key={'home-fixture-'+String(e.event_id??e.id)} style={styles.analysisMatchCard} onPress={()=>{setSelectedEventId(String(e.event_id??e.id));setTab('meciuri');}}><View style={styles.analysisMatchTop}><Text style={styles.analysisLeague}>{roFootballText(e?.league?.name||e?.sport?.name||e?.competition_name||'COMPETIȚIE')}</Text><Text style={styles.analysisDate}>{eventTime(e)?new Date(eventTime(e)).toLocaleString('ro-RO',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'DATĂ INDISPONIBILĂ'}</Text></View><View style={styles.analysisTeams}><View style={styles.analysisTeamSide}><Text style={styles.analysisTeam}>{teams.home}</Text><Text style={styles.analysisTeamSub}>GAZDE</Text></View><Text style={styles.analysisVs}>VS</Text><View style={[styles.analysisTeamSide,{alignItems:'flex-end'}]}><Text style={[styles.analysisTeam,{textAlign:'right'}]}>{teams.away}</Text><Text style={styles.analysisTeamSub}>OASPEȚI</Text></View></View><View style={{flexDirection:'row',justifyContent:'space-between',marginTop:10}}><Text style={styles.analysisTeamSub}>{rows.length} COTE DISPONIBILE</Text><Text style={{color:'#7ce8a2',fontSize:10,fontWeight:'900'}}>ANALIZEAZĂ ›</Text></View></Pressable>; }):<View style={styles.ticket}><Text style={styles.ticketTitle}>NU SUNT MECIURI ÎNCĂRCATE</Text><Text style={styles.note}>Încarcă întâi catalogul și actualizează meciurile. Nu afișăm partide sau cote inventate.</Text></View>;})()}
  <Text style={styles.homeSection}>ACTUALIZARE DATE</Text>
  <Pressable style={styles.homeAction} onPress={loadCatalog} disabled={busy}><View style={styles.homeActionIcon}><Text style={styles.homeActionGlyph}>⇩</Text></View><View style={styles.homeActionCopy}><Text style={styles.homeActionTitle}>Încarcă catalogul piețelor</Text><Text style={styles.homeActionDesc}>Catalog zilnic, reutilizat din cache pentru a economisi credite API.</Text></View><Text style={styles.homeActionArrow}>›</Text></Pressable>
  <Pressable style={styles.homeAction} onPress={analyze} disabled={busy}><View style={styles.homeActionIcon}><Text style={styles.homeActionGlyph}>↻</Text></View><View style={styles.homeActionCopy}><Text style={styles.homeActionTitle}>Actualizează meciurile</Text><Text style={styles.homeActionDesc}>Preia evenimentele reale și păstrează catalogul local.</Text></View><Text style={styles.homeActionArrow}>›</Text></Pressable>
  <Pressable style={styles.homeAction} onPress={refreshOdds} disabled={busy}><View style={styles.homeActionIcon}><Text style={styles.homeActionGlyph}>⌁</Text></View><View style={styles.homeActionCopy}><Text style={styles.homeActionTitle}>Actualizează cote și rezultate</Text><Text style={styles.homeActionDesc}>Solicită datele necesare pentru analiză și verificarea biletelor.</Text></View><Text style={styles.homeActionArrow}>›</Text></Pressable>
  <View style={{flexDirection:'row',gap:9,marginTop:4}}>
   <Pressable style={[styles.secondary,{flex:1}]} onPress={()=>setTab('istoric')}><Text style={styles.secondaryText}>ISTORIC</Text></Pressable>
   <Pressable style={[styles.secondary,{flex:1}]} onPress={()=>setTab('setari')}><Text style={styles.secondaryText}>CONFIGURARE API</Text></Pressable>
  </View>
  {busy?<View style={styles.dashProgress}><ActivityIndicator color="#55ddc5"/><Text style={styles.dashProgressText}>{progress||'Se actualizează…'}</Text></View>:null}
  <Text style={styles.dashStatus}>{status}</Text>
  <Text style={styles.homeFootnote}>Cotele și rezultatele sunt afișate numai când sunt primite de la sursele conectate. Probabilitățile sunt estimări statistice, nu garanții.</Text>
 </>}{tab==='analiza'&&<><View style={styles.ticket}><Text style={styles.ticketTitle}>CONECTARE THE RUNDOWN API v2</Text><Text style={styles.note}>Introdu cheia API aici, direct pe această pagină. Cheia se salvează numai pe telefonul tău.</Text><TextInput value={key} onChangeText={setKey} placeholder="Lipește cheia TheRundown API v2" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input}/><Pressable style={styles.primary} onPress={saveKey}><Text style={styles.primaryText}>{saved?'ACTUALIZEAZĂ CHEIA API':'SALVEAZĂ CHEIA API'}</Text></Pressable><Text style={styles.pickProb}>{saved?'Cheia este salvată pe acest telefon.':'Cheia nu este salvată. Fără ea, aplicația nu poate descărca meciuri.'}</Text></View><View style={styles.hero}><Text style={styles.heroTitle}>Selecții cu cote mici și probabilitate ridicată</Text><Text style={styles.heroText}>Meciuri și piețe reale, actualizate zilnic și păstrate local pentru a evita solicitările API repetate. Biletele se alcătuiesc numai manual.</Text></View>
 <View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNum}>{catalogCount}</Text><Text style={styles.metricLabel}>PIEȚE API</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{eligibleCount}</Text><Text style={styles.metricLabel}>ELIGIBILE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{totalEvents}</Text><Text style={styles.metricLabel}>MECIURI</Text></View></View>
 <View style={styles.analysisBoard}>
  <View style={styles.analysisBoardHead}><View><Text style={styles.analysisEyebrow}>CENTRU DE ANALIZĂ</Text><Text style={styles.analysisBoardTitle}>Meciuri și probabilități</Text></View><Text style={styles.analysisCount}>{events.length} meciuri</Text></View>
  <Text style={styles.analysisHint}>Cote reale și probabilități normalizate numai când piața are toate rezultatele disponibile. Selectează un meci pentru analiza detaliată.</Text>
  {(()=>{const now=Date.now();const list=[...new Map([...events,...savedMatches].filter(e=>e&&(e.event_id??e.id)!==undefined).map(e=>[String(e.event_id??e.id),e])).values()].sort((a,b)=>{const x=new Date(eventTime(a)||0).getTime(),y=new Date(eventTime(b)||0).getTime();const ax=Number.isFinite(x)?x:Infinity,by=Number.isFinite(y)?y:Infinity;return ax-by;}).slice(0,12);return list.length?list.map((e,i)=>{const teams=eventTeams(e),rows=eventMarketRows(e,{allowAnyOdds:true});const groups=[{title:'REZULTAT 1X2',test:r=>/moneyline|match result|full time result|3 way|1x2|match winner/i.test(r.baseMarket)},{title:'TOTAL GOLURI',test:r=>/total goals|game total|over.?under/i.test(r.baseMarket)},{title:'AMBELE MARCHEAZĂ',test:r=>/both teams to score|both teams score/i.test(r.baseMarket)}];const chosen=groups.map(g=>({title:g.title,rows:rows.filter(g.test)})).filter(g=>g.rows.length).slice(0,3);return <Pressable key={'analysis-match-'+String(e.event_id??e.id)} style={styles.analysisMatchCard} onPress={()=>{setSelectedEventId(String(e.event_id??e.id));setTab('meciuri');}}><View style={styles.analysisMatchTop}><Text style={styles.analysisLeague}>{roFootballText(e?.league?.name||e?.sport?.name||e?.competition_name||'COMPETIȚIE EUROPEANĂ')}</Text><Text style={styles.analysisDate}>{eventTime(e)?new Date(eventTime(e)).toLocaleString('ro-RO',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Oră indisponibilă'}</Text></View><View style={styles.analysisTeams}><View style={styles.analysisTeamSide}><Text style={styles.analysisTeam}>{teams.home}</Text><Text style={styles.analysisTeamSub}>GAZDE</Text></View><Text style={styles.analysisVs}>VS</Text><View style={[styles.analysisTeamSide,{alignItems:'flex-end'}]}><Text style={[styles.analysisTeam,{textAlign:'right'}]}>{teams.away}</Text><Text style={styles.analysisTeamSub}>OASPEȚI</Text></View></View>{chosen.length?chosen.map((g,j)=><View key={'ag-'+j} style={styles.analysisMarket}><Text style={styles.analysisMarketTitle}>{roFootballText(g.title)}</Text><View style={styles.analysisOddsRow}>{g.rows.slice(0,g.title==='REZULTAT 1X2'?3:2).map((r,k)=><View key={'ar-'+j+'-'+k} style={styles.analysisOddCell}><Text style={styles.analysisOddLabel} numberOfLines={1}>{roFootballText(r.selection)}</Text><Text style={styles.analysisOddValue}>{Number(r.odd).toFixed(2)}</Text>{Number.isFinite(r.prob)?<Text style={styles.analysisOddProb}>{pct(r.prob,0)}</Text>:<Text style={styles.analysisOddProb}>cotă reală</Text>}</View>)}</View></View>):<Text style={styles.analysisNoOdds}>Cotele eligibile nu sunt încă disponibile pentru acest meci.</Text>}<View style={styles.analysisOpen}><Text style={styles.analysisOpenText}>DESCHIDE ANALIZA COMPLETĂ</Text><Text style={styles.analysisOpenArrow}>›</Text></View></Pressable>}):<View style={styles.analysisEmpty}><Text style={styles.analysisEmptyTitle}>Nu există meciuri încărcate</Text><Text style={styles.analysisHint}>Încarcă catalogul piețelor, apoi scanează meciurile pentru a vedea analiza aici.</Text></View>})() }
 </View>
 <Text style={styles.status}>{status}</Text>{busy?<><ActivityIndicator size="large" color="#46d18a" style={{margin:20}}/><Text style={styles.status}>{progress||"Se caută…"}</Text></>:<><Pressable style={styles.primary} onPress={loadCatalog}><Text style={styles.primaryText}>{catalogCount>0?'1. CATALOGUL PIEȚELOR ESTE ÎNCĂRCAT · REÎNCARCĂ':'1. ÎNCARCĂ CATALOGUL PIEȚELOR'}</Text></Pressable><Pressable style={styles.secondary} onPress={analyze}><Text style={styles.secondaryText}>2. SCANEAZĂ MECIURILE ȘI COTELE</Text></Pressable><Pressable style={styles.secondary} onPress={refreshOdds} disabled={busy}><Text style={styles.secondaryText}>4. ACTUALIZEAZĂ COTELE ȘI REZULTATELE ONLINE</Text></Pressable><Pressable style={styles.secondary} onPress={openPopularMatches}><Text style={styles.secondaryText}>5. CELE MAI PARIATE EVENIMENTE</Text></Pressable></>}
 <Text style={styles.note}>Aplicația filtrează exclusiv competiții europene de fotbal. Catalogul de piețe al API este comun; se folosesc numai piețele eligibile pentru evenimentele europene returnate de API. Ținta este minimum 40 de piețe reale, dacă planul și competiția le oferă. Nu se generează bilete automat și nu se salvează meciuri fără acțiunea ta explicită. Sunt luate în calcul toate piețele eligibile returnate de API, inclusiv șanse duble și intervale de goluri permise; pentru acestea probabilitatea este implicită din cotă, nu normalizată artificial. Biletele manuale păstrează exact două liste separate; utilizatorul alege meciul, piața și selecția. Nu sunt fabricate cote sau probabilități.</Text>
 {lastUpdate?<Text style={styles.muted}>Ultima analiză: {lastUpdate}</Text>:null}</>}
 {tab==='chat'&&<><Text style={styles.section}>ATENA · ASISTENTUL TĂU PERSONAL</Text><View style={styles.hero}><Text style={styles.heroTitle}>Sunt aici să te ajut, nu doar cu fotbalul.</Text><Text style={styles.heroText}>Poți discuta despre orice subiect. Când ai un meci deschis, primesc și cotele reale și analiza statistică din ROBOT FOTBAL EUROPA. Conversația se păstrează pe telefon și continuă după redeschiderea aplicației.</Text></View><View style={styles.ticket}><Text style={styles.ticketTitle}>MECI ANALIZAT</Text><Text style={styles.pickChoice}>{(()=>{const e=[...events,...savedMatches].find(x=>String(x.event_id??x.id)===String(selectedEventId));if(!e)return 'Niciun meci selectat. Deschide un meci din fila MECIURI pentru a-i transmite cotele și statisticile asistentului.';const t=eventTeams(e);return t.home+' – '+t.away;})()}</Text><Text style={styles.pickProb}>{matchAnalysis?.eventId===String(selectedEventId)&&statModel?.available?'Motor statistic calculat și atașat contextului.':'Pentru analiză completă, deschide meciul și apasă ANALIZEAZĂ CU CELE 3 MOTOARE.'}</Text><Pressable style={styles.secondary} onPress={()=>setTab('meciuri')}><Text style={styles.secondaryText}>ALEGE / DESCHIDE UN MECI</Text></Pressable></View>{chatMessages.map((m,i)=><View key={'chat-'+i} style={[styles.ticket,m.role==='user'?styles.chatUser:styles.chatAssistant]}><Text style={styles.ticketTitle}>{m.role==='user'?'TU':'ATENA · ASISTENT PERSONAL'}</Text><Text style={styles.chatText}>{m.content}</Text></View>)}{chatBusy&&<View style={styles.ticket}><ActivityIndicator color="#70ef96"/><Text style={styles.pickProb}>Analizez datele și pregătesc răspunsul…</Text></View>}<TextInput value={chatInput} onChangeText={setChatInput} placeholder="Ex.: Analizează riscurile și cea mai bună piață…" placeholderTextColor="#8491a4" multiline style={[styles.input,styles.chatInput]}/><Pressable style={styles.primary} onPress={askFootballChat} disabled={chatBusy||!chatInput.trim()}><Text style={styles.primaryText}>{chatBusy?'ANALIZEZ…':'TRIMITE ÎNTREBAREA'}</Text></Pressable><Pressable style={styles.secondary} onPress={()=>Alert.alert('Ștergere conversație','Ștergi istoricul conversației salvat pe acest telefon?', [{text:'ANULEAZĂ',style:'cancel'},{text:'ȘTERGE',style:'destructive',onPress:()=>{setChatMessages([]);AsyncStorage.removeItem('personal_assistant_history_v1').catch(()=>{});}}])}><Text style={styles.secondaryText}>ȘTERGE ISTORICUL CONVERSAȚIEI</Text></Pressable><Text style={styles.note}>Asistentul răspunde când îi trimiți un mesaj; nu ascultă permanent în fundal și nu pornește singur. Necesită o cheie Groq API și conexiune la internet. Cheia și istoricul rămân pe telefon.</Text></>}{tab==='populare'&&<><Text style={styles.section}>CELE MAI PARIATE EVENIMENTE · ACTION NETWORK</Text><Text style={styles.note}>Date publice reale: procentul tichetelor și procentul banilor pe fiecare selecție. Numărul de tichete este afișat numai dacă sursa îl transmite. Nu confundăm numărul de piețe cu popularitatea pariurilor.</Text><Pressable style={styles.primary} onPress={loadActionNetworkPopular} disabled={popularLoading}><Text style={styles.primaryText}>{popularLoading?'SE ÎNCARCĂ DATELE…':'ACTUALIZEAZĂ STATISTICILE LIVE'}</Text></Pressable>{popularLoading&&<ActivityIndicator size="large" color="#46d18a" style={{margin:16}}/>}<Text style={styles.status}>{popularStatus}</Text>{popularUpdated?<Text style={styles.muted}>Ultima actualizare: {popularUpdated}</Text>:null}{popularEvents.length?popularEvents.map((g,i)=><View key={'action-popular-'+g.id} style={styles.matchCard}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>{i+1}. {g.home} – {g.away}</Text><Text style={styles.total}>{g.betCount!==null?g.betCount.toLocaleString()+' tichete':'Tichete n/d'}</Text></View><Text style={styles.pickProb}>{g.league} · {g.start?new Date(g.start).toLocaleString():'Ora indisponibilă'}</Text>{g.markets.map((m,j)=><View key={g.id+'-'+j} style={styles.pick}><Text style={styles.pickChoice}>{m.name}</Text>{m.selections.map((x,k)=><Text key={g.id+'-'+j+'-'+k} style={styles.pickProb}>{x.label}{x.odds!==null?' · cotă '+x.odds:''} · Pariuri {actionPercent(x.tickets)} · Bani {actionPercent(x.money)}</Text>)}</View>)}</View>):<Text style={styles.note}>Apasă „Actualizează statisticile live” pentru a încărca evenimentele. Dacă Action Network nu publică procente pentru fotbal în acel moment, aplicația va afișa motivul și nu va inventa valori.</Text>}<Pressable style={styles.secondary} onPress={()=>Linking.openURL('https://www.actionnetwork.com/soccer/public-betting').catch(()=>Alert.alert('Sursa nu poate fi deschisă','https://www.actionnetwork.com/soccer/public-betting'))}><Text style={styles.secondaryText}>DESCHIDE PAGINA ACTION NETWORK</Text></Pressable></>} {tab==='meciuri'&&(()=>{const allMatches=[...new Map([...events,...savedMatches].filter(e=>e&&e.event_id!==undefined).map(e=>[String(e.event_id),e])).values()].sort((a,b)=>new Date(eventTime(a)||0)-new Date(eventTime(b)||0));const now=Date.now(),today=localDayKey(),nextWeek=now+7*24*60*60*1000;const list=allMatches.filter(e=>{const time=eventTime(e),stamp=time?new Date(time).getTime():NaN,status=norm(e?.event_status||e?.status||e?.score?.event_status||e?.score?.status||'');if(matchFilter==='live')return /(live|in.?play|in progress|halftime|half.?time|playing)/.test(status);if(matchFilter==='today')return Number.isFinite(stamp)&&new Date(stamp).toLocaleDateString()===new Date().toLocaleDateString();if(matchFilter==='next7')return Number.isFinite(stamp)&&stamp>=now&&stamp<=nextWeek;return true;});const selected=allMatches.find(e=>String(e.event_id)===String(selectedEventId));if(selected){const teams=eventTeams(selected),rows=eventMarketRows(selected);const grouped=[...new Set(rows.map(r=>r.market))],momentum=liveMomentum(selected),modelForEvent=matchAnalysis?.eventId===String(selected.event_id??selected.id)&&statModel?.available?statModel:null,valuePicks=modelForEvent?rows.map(r=>({...r,value:evaluateMarketValue(modelForEvent,r,teams.home,teams.away)})).filter(r=>r.value&&r.value.edge>=0.02&&r.odd>=MIN_ODD&&r.odd<=MAX_ODD).sort((a,b)=>b.value.expectedReturn-a.value.expectedReturn):[];return <><Pressable style={styles.backButton} onPress={()=>setSelectedEventId(null)}><Text style={styles.secondaryText}>← ÎNAPOI LA LISTA MECIURILOR</Text></Pressable><Text style={styles.section}>{teams.home} – {teams.away}</Text><Text style={styles.note}>{eventTime(selected)?new Date(eventTime(selected)).toLocaleString():'Data indisponibilă'} · {grouped.length} piețe · {rows.length} cote disponibile</Text><Pressable style={styles.secondary} onPress={async()=>{const next=mergeSavedMatchLists(savedMatches,[{...selected,event_date:eventTime(selected)}]);setSavedMatches(next);await persistSavedMatches(next);setStatus('Meci salvat manual: '+teams.home+' – '+teams.away+'.');}}><Text style={styles.secondaryText}>{savedMatches.some(e=>String(e.event_id??e.id)===String(selected.event_id??selected.id))?'ACTUALIZEAZĂ MECIUL SALVAT':'SALVEAZĂ MECIUL SELECTAT'}</Text></Pressable><View style={styles.ticket}><Text style={styles.ticketTitle}>PRESIUNEA MECIULUI · DATE ÎN TIMP REAL</Text>{momentum?<><Text style={styles.pickChoice}>Gazde {momentum.home}%  ·  Oaspeți {momentum.away}%</Text><Text style={styles.pickProb}>Gazde: șuturi {momentum.homeStats.shots}, pe poartă {momentum.homeStats.onTarget}, cornere {momentum.homeStats.corners}</Text><Text style={styles.pickProb}>Oaspeți: șuturi {momentum.awayStats.shots}, pe poartă {momentum.awayStats.onTarget}, cornere {momentum.awayStats.corners}</Text></>:<Text style={styles.pickProb}>Statistici live indisponibile în feed-ul acestui meci. Nu afișăm momentum estimat fără șuturi și cornere reale.</Text>}</View><Pressable style={styles.primary} onPress={()=>runMatchAnalysis(selected)} disabled={busy}><Text style={styles.primaryText}>ANALIZEAZĂ CU CELE 3 MOTOARE</Text></Pressable>{matchAnalysis&&matchAnalysis.eventId===String(selected.event_id??selected.id)&&<View style={styles.ticket}><Text style={styles.ticketTitle}>MOTOR STATISTIC PROPRIU · MODELUL POISSON</Text>{statModel?.available?<><Text style={styles.pickChoice}>INDICE DE ÎNCREDERE · {statModel.confidenceIndex}/100</Text><Text style={styles.pickProb}>Indicele măsoară acoperirea și calitatea eșantionului disponibil, nu probabilitatea de câștig.</Text><Text style={styles.pickChoice}>GOLURI AȘTEPTATE (xG)</Text><Text style={styles.pickProb}>Goluri estimate: {statModel.expectedHome.toFixed(2)} – {statModel.expectedAway.toFixed(2)} · Eșantion: {statModel.sampleSize} meciuri · acasă {statModel.homeSample} / deplasare {statModel.awaySample}</Text><Text style={styles.pickProb}>1: {pct(statModel.homeWin,1)} · X: {pct(statModel.draw,1)} · 2: {pct(statModel.awayWin,1)}</Text><Text style={styles.pickProb}>Peste 2,5: {pct(statModel.over25,1)} · Ambele marchează: {pct(statModel.btts,1)}</Text>
<Text style={styles.pickProb}>PRIMA REPRIZĂ · PESTE 0,5: {statModel.firstHalfAvailable?pct(statModel.firstHalfOver05,1):'indisponibilă'} · PESTE 1,5: {statModel.firstHalfAvailable?pct(statModel.firstHalfOver15,1):'indisponibilă'} · SUB 1,5: {statModel.firstHalfAvailable?pct(statModel.firstHalfUnder15,1):'indisponibilă'} · eșantion {statModel.firstHalfAvailable?statModel.firstHalfSampleSize:'insuficient'}</Text><Text style={styles.pickProb}>TOTAL GOLURI · Peste 0,5: {pct(statModel.totals.over0_5,1)} · Peste 1,5: {pct(statModel.totals.over1_5,1)} · Peste 3,5: {pct(statModel.totals.over3_5,1)} · Peste 4,5: {pct(statModel.totals.over4_5,1)}</Text><Text style={styles.pickProb}>ȘANSE DUBLE · 1X: {pct(statModel.doubleChance['1X'],1)} · X2: {pct(statModel.doubleChance['X2'],1)} · 12: {pct(statModel.doubleChance['12'],1)}</Text><Text style={styles.pickProb}>GOLURI GAZDE · 1+: {pct(statModel.teamGoals.homeOver05,1)} · 2+: {pct(statModel.teamGoals.homeOver15,1)} · 3+: {pct(statModel.teamGoals.homeOver25,1)}</Text><Text style={styles.pickProb}>GOLURI OASPEȚI · 1+: {pct(statModel.teamGoals.awayOver05,1)} · 2+: {pct(statModel.teamGoals.awayOver15,1)} · 3+: {pct(statModel.teamGoals.awayOver25,1)}</Text><Text style={styles.pickProb}>SCORURI EXACTE CELE MAI PROBABILE: {statModel.exactScores.map(x=>x.score+' ('+pct(x.probability,1)+')').join(' · ')}</Text><Text style={styles.pickProb}>Calitatea eșantionului: {statModel.confidenceLabel} · {Math.round(statModel.confidence*100)}% · {statModel.venueFallback?'date combinate acasă/deplasare':'separare acasă/deplasare'}</Text><Text style={styles.pickProb}>Intervale: 1–3 {pct(statModel.ranges['1-3'],1)} · 1–4 {pct(statModel.ranges['1-4'],1)} · 1–5 {pct(statModel.ranges['1-5'],1)} · 2–4 {pct(statModel.ranges['2-4'],1)} · 2–6 {pct(statModel.ranges['2-6'],1)} · 3–5 {pct(statModel.ranges['3-5'],1)} · 3–6 {pct(statModel.ranges['3-6'],1)}</Text><Text style={styles.note}>Estimare matematică orientativă, nu predicție garantată. Necesită minimum 3 rezultate jucate pentru fiecare echipă.</Text></>:<Text style={styles.pickProb}>Modelul propriu nu are suficiente rezultate verificate. {roFootballText(statModel?.reason||'Configurează API-Football.')}</Text>}<View style={styles.dividerLine}/><Text style={styles.ticketTitle}>ANALIZA ZILEI · TREI SCENARII STATISTICE</Text><Text style={styles.note}>Scenariile folosesc aceleași probabilități calculate din rezultate verificate. Pragurile diferă; nu sunt trei predicții independente și nu modifică datele sursă.</Text>{[{name:'PRUDENT',min:0.70,desc:'Piețe cu probabilitate statistică de minimum 70%.'},{name:'ECHILIBRAT',min:0.55,desc:'Piețe cu probabilitate statistică de minimum 55%.'},{name:'ÎNDRĂZNEȚ',min:0.45,desc:'Piețe cu probabilitate statistică de minimum 45%.'}].map((v,i)=>{const options=[{name:'1X',p:statModel.doubleChance['1X']},{name:'X2',p:statModel.doubleChance['X2']},{name:'12',p:statModel.doubleChance['12']},{name:'Peste 0,5 goluri',p:statModel.totals.over0_5},{name:'Peste 1,5 goluri',p:statModel.totals.over1_5},{name:'Peste 2,5 goluri',p:statModel.over25},{name:'Ambele marchează',p:statModel.btts},{name:'Sub 2,5 goluri',p:statModel.totals.under2_5}].filter(x=>Number.isFinite(x.p)&&x.p>=v.min).sort((a,b)=>b.p-a.p);return <View key={'scenario-'+i} style={styles.ticket}><Text style={styles.ticketTitle}>{v.name}</Text><Text style={styles.pickProb}>{v.desc}</Text>{options.length?options.map((x,j)=><Text key={'scenario-pick-'+i+'-'+j} style={styles.pickChoice}>{roFootballText(x.name)} · {pct(x.p,1)}</Text>):<Text style={styles.pickProb}>Nicio piață nu trece pragul pe baza eșantionului actual.</Text>}</View>;})}<View style={styles.dividerLine}/><Text style={styles.ticketTitle}>COMPARAȚIA SURSELOR DE DATE</Text>{matchAnalysis.apiFootball?.available?<><Text style={styles.pickChoice}>API-FOOTBALL · REZULTATE RECENTE</Text><Text style={styles.pickProb}>{teams.home}: {matchAnalysis.apiFootball.home.played} meciuri · V {matchAnalysis.apiFootball.home.won} / E {matchAnalysis.apiFootball.home.drawn} / Î {matchAnalysis.apiFootball.home.lost} · goluri {matchAnalysis.apiFootball.home.goalsFor}-{matchAnalysis.apiFootball.home.goalsAgainst} · medie marcate {matchAnalysis.apiFootball.home.avgFor??'—'}</Text><Text style={styles.pickProb}>{teams.away}: {matchAnalysis.apiFootball.away.played} meciuri · V {matchAnalysis.apiFootball.away.won} / E {matchAnalysis.apiFootball.away.drawn} / Î {matchAnalysis.apiFootball.away.lost} · goluri {matchAnalysis.apiFootball.away.goalsFor}-{matchAnalysis.apiFootball.away.goalsAgainst} · medie marcate {matchAnalysis.apiFootball.away.avgFor??'—'}</Text><Text style={styles.pickChoice}>FORMA ULTIMELOR 5 MECIURI</Text><Text style={styles.pickProb}>{teams.home}: {matchAnalysis.apiFootball.home.form||'date indisponibile'} · {teams.away}: {matchAnalysis.apiFootball.away.form||'date indisponibile'}</Text><Text style={styles.pickChoice}>FORMĂ PE TEREN PROPRIU / DEPLASARE</Text><Text style={styles.pickProb}>Gazde acasă: {matchAnalysis.apiFootball.home.homeVenue.played} meciuri · V {matchAnalysis.apiFootball.home.homeVenue.won} / E {matchAnalysis.apiFootball.home.homeVenue.drawn} / Î {matchAnalysis.apiFootball.home.homeVenue.lost} · goluri {matchAnalysis.apiFootball.home.homeVenue.goalsFor}-{matchAnalysis.apiFootball.home.homeVenue.goalsAgainst}</Text><Text style={styles.pickProb}>Oaspeți în deplasare: {matchAnalysis.apiFootball.away.awayVenue.played} meciuri · V {matchAnalysis.apiFootball.away.awayVenue.won} / E {matchAnalysis.apiFootball.away.awayVenue.drawn} / Î {matchAnalysis.apiFootball.away.awayVenue.lost} · goluri {matchAnalysis.apiFootball.away.awayVenue.goalsFor}-{matchAnalysis.apiFootball.away.awayVenue.goalsAgainst}</Text><Text style={styles.pickProb}>H2H ultimele {matchAnalysis.apiFootball.h2h.length}: {matchAnalysis.apiFootball.h2h.map(x=>x.home+' '+x.homeGoals+'-'+x.awayGoals+' '+x.away).join(' | ')||'date indisponibile'}</Text><View style={styles.dividerLine}/><Text style={styles.ticketTitle}>ACCIDENTĂRI ȘI SUSPENDĂRI</Text>{matchAnalysis.apiFootball.injuries?.available?<>{matchAnalysis.apiFootball.injuries.items.length?matchAnalysis.apiFootball.injuries.items.map((p,i)=><Text key={'inj-'+i} style={styles.pickProb}>{p.team}: {p.player} · {p.type} · {p.reason}</Text>):<Text style={styles.pickProb}>Furnizorul nu raportează absențe pentru {matchAnalysis.apiFootball.injuries.scope}.</Text>}</>:<Text style={styles.pickProb}>Indisponibilități neverificate: {matchAnalysis.apiFootball.injuries?.reason||'date indisponibile'}</Text>}<View style={styles.dividerLine}/><Text style={styles.ticketTitle}>PRIMUL 11 / FORMAȚII</Text>{matchAnalysis.apiFootball.lineups?.available?matchAnalysis.apiFootball.lineups.items.map((l,i)=><Text key={'lineup-'+i} style={styles.pickProb}>{l.team} · {l.formation||'sistem nepublicat'} · {l.coach||'antrenor indisponibil'} · XI: {l.startXI.map(p=>p.name).filter(Boolean).join(', ')}</Text>):<Text style={styles.pickProb}>{matchAnalysis.apiFootball.lineups?.reason||'Formațiile nu sunt disponibile.'}</Text>}{matchAnalysis.apiFootball.prediction&&<Text style={styles.pickProb}>Predicție API-Football: {JSON.stringify(matchAnalysis.apiFootball.prediction.predictions||matchAnalysis.apiFootball.prediction).slice(0,700)}</Text>}</>:<Text style={styles.pickProb}>API-Football: {roFootballText(matchAnalysis.apiFootball?.reason||'date indisponibile')}</Text>}{matchAnalysis.sportmonks?.available?<><Text style={styles.pickChoice}>SPORTMONKS · PREDICȚII AUTOMATE</Text><Text style={styles.pickProb}>Meci {matchAnalysis.sportmonks.fixtureName||matchAnalysis.sportmonks.fixtureId} · predictabil: {String(matchAnalysis.sportmonks.predictable??'necunoscut')}</Text>{matchAnalysis.sportmonks.predictions.map((p,i)=><Text key={'sm-'+i} style={styles.pickProb}>{roFootballText(p.type?.name||('Tip '+p.type_id))}: {JSON.stringify(p.predictions)}</Text>)}</>:<Text style={styles.pickProb}>Sportmonks: {roFootballText(matchAnalysis.sportmonks?.reason||'date indisponibile')}</Text>}<Text style={styles.note}>Motoarele sunt afișate separat. Nu se face media unor probabilități incompatibile și nu se inventează date lipsă.</Text></View>}{valuePicks.length>0&&<View style={styles.ticket}><Text style={styles.ticketTitle}>CELE MAI BUNE SELECȚII · AVANTAJ STATISTIC FAȚĂ DE COTE</Text><Text style={styles.note}>Clasament calculat numai când există simultan probabilitate statistică proprie și cotă reală. Randamentul estimat nu este garanție și poate varia odată cu cota.</Text>{valuePicks.slice(0,8).map((r,i)=><View key={'value-'+i} style={styles.pick}><Text style={styles.pickMatch}>{i+1}. {roFootballText(r.selection)}{r.line!==''?' · '+r.line:''} · {roFootballText(r.market)}</Text><Text style={styles.pickChoice}>Cotă {r.odd.toFixed(2)} · Model {pct(r.value.probability,1)} · Piață {pct(r.value.marketProbability,1)}</Text><Text style={styles.pickProb}>Avantaj {pct(r.value.edge,1)} · Randament teoretic {pct(r.value.expectedReturn,1)} · Cotă echitabilă {r.value.fairOdds.toFixed(2)}</Text><View style={styles.manualAddRow}><Pressable style={styles.manualAddButton} onPress={()=>addManualPick(0,{eventId:selected.event_id,match:teams.home+' – '+teams.away,selection:r.selection+(r.line!==''?' '+r.line:''),odd:r.odd,prob:r.value.probability,probMethod:'statistical-poisson-value',when:eventTime(selected),market:r.market,book:r.book,state:'pending'})}><Text style={styles.manualAddText}>＋ BILET 1</Text></Pressable><Pressable style={styles.manualAddButton} onPress={()=>addManualPick(1,{eventId:selected.event_id,match:teams.home+' – '+teams.away,selection:r.selection+(r.line!==''?' '+r.line:''),odd:r.odd,prob:r.value.probability,probMethod:'statistical-poisson-value',when:eventTime(selected),market:r.market,book:r.book,state:'pending'})}><Text style={styles.manualAddText}>＋ BILET 2</Text></Pressable></View></View>)}</View>}{grouped.length?grouped.map((name,i)=><View key={name+'-'+i} style={styles.ticket}><Text style={styles.ticketTitle}>{marketCategory(name)} · {roFootballText(name)}</Text>{rows.filter(r=>r.market===name).map((r,j)=><View key={j} style={styles.pick}><Text style={styles.pickMatch}>{roFootballText(r.selection)}{r.line!==''?' · '+r.line:''}</Text><Text style={styles.pickChoice}>Cotă reală: {r.odd.toFixed(2)} · {r.prob===null?'Probabilitate bookmaker indisponibilă':('Probabilitate fără marjă: '+pct(r.prob,2))}</Text>{(()=>{const v=evaluateMarketValue(modelForEvent,r,teams.home,teams.away);return v?<Text style={styles.pickProb}>MODELUL POISSON: {pct(v.probability,1)} · AVANTAJ FAȚĂ DE PIAȚĂ: {pct(v.edge,1)} · RANDAMENT ESTIMAT: {pct(v.expectedReturn,1)}</Text>:null;})()}{statModel?.firstHalfAvailable&&/(first.?half|1st.?half|first.?period|prima repriza|totals_first_half)/i.test(String(r.market+' '+r.baseMarket))&&/(over\s*0[.,]5|peste\s*0[.,]5)/i.test(String(r.selection))?<Text style={styles.pickProb}>PROBABILITATE STATISTICĂ PROPRIE · POISSON: {pct(statModel.firstHalfOver05,2)} · {statModel.firstHalfSampleSize} reprize verificate · independentă de cotele bookmakerului</Text>:null}<Text style={styles.pickProb}>Sursă cote: {bookmakerName(r.book)}</Text><View style={styles.manualAddRow}><Pressable style={styles.manualAddButton} onPress={()=>addManualPick(0,{eventId:selected.event_id,match:teams.home+' – '+teams.away,selection:r.selection+(r.line!==''?' '+r.line:''),odd:r.odd,prob:(statModel?.firstHalfAvailable&&/(first.?half|1st.?half|first.?period|prima repriza|totals_first_half)/i.test(String(r.market+' '+r.baseMarket))&&/(over\s*0[.,]5|peste\s*0[.,]5)/i.test(String(r.selection))?statModel.firstHalfOver05:r.prob),probMethod:(statModel?.firstHalfAvailable&&/(first.?half|1st.?half|first.?period|prima repriza|totals_first_half)/i.test(String(r.market+' '+r.baseMarket))&&/(over\s*0[.,]5|peste\s*0[.,]5)/i.test(String(r.selection))?'statistical-poisson':'fără marja casei'),when:eventTime(selected),market:r.market,book:r.book,state:'pending'})}><Text style={styles.manualAddText}>＋ BILET 1</Text></Pressable><Pressable style={styles.manualAddButton} onPress={()=>addManualPick(1,{eventId:selected.event_id,match:teams.home+' – '+teams.away,selection:r.selection+(r.line!==''?' '+r.line:''),odd:r.odd,prob:(statModel?.firstHalfAvailable&&/(first.?half|1st.?half|first.?period|prima repriza|totals_first_half)/i.test(String(r.market+' '+r.baseMarket))&&/(over\s*0[.,]5|peste\s*0[.,]5)/i.test(String(r.selection))?statModel.firstHalfOver05:r.prob),probMethod:(statModel?.firstHalfAvailable&&/(first.?half|1st.?half|first.?period|prima repriza|totals_first_half)/i.test(String(r.market+' '+r.baseMarket))&&/(over\s*0[.,]5|peste\s*0[.,]5)/i.test(String(r.selection))?'statistical-poisson':'fără marja casei'),when:eventTime(selected),market:r.market,book:r.book,state:'pending'})}><Text style={styles.manualAddText}>＋ BILET 2</Text></Pressable></View></View>)}</View>):<Text style={styles.status}>API-ul nu a returnat cote pentru acest meci.</Text>}</>;}return <><Text style={styles.section}>CENTRUL MECIURILOR</Text><Text style={styles.note}>Filtrează rapid meciurile LIVE, de astăzi sau din următoarele 7 zile. Deschide un meci pentru cote, piețe, formă, comparație echipe și analiză statistică.</Text><View style={styles.filterRow}>{[{id:'all',label:'TOATE'},{id:'live',label:'LIVE'},{id:'today',label:'AZI'},{id:'next7',label:'URMĂTOARELE 7 ZILE'}].map(x=><Pressable key={x.id} onPress={()=>setMatchFilter(x.id)} style={[styles.filterChip,matchFilter===x.id&&styles.filterChipActive]}><Text style={[styles.filterText,matchFilter===x.id&&styles.filterTextActive]}>{x.label}</Text></Pressable>)}</View><View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNum}>{allMatches.length}</Text><Text style={styles.metricLabel}>TOTAL</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{allMatches.filter(e=>/(live|in.?play|in progress|halftime|half.?time|playing)/.test(norm(e?.event_status||e?.status||e?.score?.event_status||e?.score?.status||''))).length}</Text><Text style={styles.metricLabel}>LIVE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{allMatches.filter(e=>{const t=eventTime(e);return t&&new Date(t).toLocaleDateString()===new Date().toLocaleDateString();}).length}</Text><Text style={styles.metricLabel}>ASTĂZI</Text></View></View>{list.length?list.map(e=>{const teams=eventTeams(e),count=eventMarketRows(e).length;return <Pressable key={String(e.event_id)} style={styles.matchCard} onPress={()=>setSelectedEventId(String(e.event_id))}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>{teams.home} – {teams.away}</Text><Text style={styles.matchArrow}>›</Text></View><Text style={styles.pickProb}>{eventTime(e)?new Date(eventTime(e)).toLocaleString():'Data indisponibilă'} · {arr(e.markets).length} piețe · {count} cote</Text></Pressable>; }):<Text style={styles.status}>Nu există meciuri salvate. Intră în ANALIZĂ, scanează meciurile și salvează manual doar meciurile dorite.</Text>}</>})()} {tab==='bilete'&&<><Text style={styles.section}>BILETE SALVATE · VERIFICARE</Text><View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.length}</Text><Text style={styles.metricLabel}>BILETE SALVATE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.filter(t=>ticketState(t)==='pending').length}</Text><Text style={styles.metricLabel}>ÎN AȘTEPTARE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{history.reduce((n,b)=>n+arr(b.tickets).length,0)}</Text><Text style={styles.metricLabel}>ÎN ISTORIC</Text></View></View><Pressable style={styles.primary} onPress={verifySaved} disabled={busy}><Text style={styles.primaryText}>{busy?'SE VERIFICĂ…':'VERIFICĂ TOATE BILETELE SALVATE'}</Text></Pressable><Text style={styles.note}>Verificarea pornește numai când apeși butonul. Nu consumă solicitări API în fundal.</Text><Text style={styles.section}>BILETELE MELE · 2 BILETE MANUALE</Text><Pressable style={styles.removeManualButton} onPress={deleteAllTickets}><Text style={styles.removeManualText}>ȘTERGE TOATE BILETELE</Text></Pressable><Text style={styles.note}>Calculator independent: caută meciul direct online în competițiile europene, indiferent dacă meciul a fost selectat anterior sau nu. Introdu echipele și data exactă; se cer apoi piețele și cotele disponibile de la TheRundown.</Text>
 <View style={styles.ticket}>
  <Text style={styles.ticketTitle}>CALCULATOR DE MECIURI · COTE ȘI PROBABILITĂȚI</Text>
  <TextInput value={manualMatchQuery} onChangeText={setManualMatchQuery} placeholder="Ex.: Arsenal Chelsea" placeholderTextColor="#8491a4" autoCapitalize="words" style={styles.input}/>
  <TextInput value={manualMatchDate} onChangeText={setManualMatchDate} placeholder="Data meciului: AAAA-LL-ZZ" placeholderTextColor="#8491a4" autoCapitalize="none" style={styles.input}/>
  <Pressable style={styles.primary} onPress={searchManualMatch} disabled={busy}><Text style={styles.primaryText}>CAUTĂ MECIUL ONLINE</Text></Pressable>
  <Text style={styles.status}>{busy?(progress||manualCalcStatus):manualCalcStatus}</Text>
  {manualCalcMatches.length>0&&<><Text style={styles.note}>Alege meciul corect:</Text>{manualCalcMatches.map(x=>{const id=String(x.event.event_id??x.event.id);return <Pressable key={'calc-'+id} style={[styles.matchCard,manualCalcSelectedId===id&&{borderColor:'#ffe27a',borderWidth:2}]} onPress={()=>setManualCalcSelectedId(id)}><Text style={styles.ticketTitle}>{x.teams.home} – {x.teams.away}</Text><Text style={styles.pickProb}>{eventTime(x.event)?new Date(eventTime(x.event)).toLocaleString():'Dată indisponibilă'} · {eventMarketRows(x.event).length} cote disponibile</Text></Pressable>;})}</>}
  {manualCalcSelectedId&&(()=>{const chosen=manualCalcMatches.find(x=>String(x.event.event_id??x.event.id)===manualCalcSelectedId)?.event;if(!chosen)return null;const rows=eventMarketRows(chosen,{includeAll:true,allowAnyOdds:true});const grouped=[...new Set(rows.map(r=>r.market))];return <><Text style={styles.section}>PIEȚE ȘI PARIURI DISPONIBILE</Text><Text style={styles.note}>Probabilitatea fără marjă este afișată când toate rezultatele acelei piețe sunt disponibile pentru același bookmaker și aceeași linie. În rest este afișată probabilitatea implicită 1/cotă.</Text>{grouped.map((marketName,i)=><View key={'calc-market-'+i} style={styles.ticket}><Text style={styles.ticketTitle}>{roFootballText(marketName)}</Text>{rows.filter(r=>r.market===marketName).map((r,j)=><View key={'calc-row-'+i+'-'+j} style={styles.pick}><Text style={styles.pickMatch}>{roFootballText(r.selection)}{r.line!==''?' · '+r.line:''}</Text><Text style={styles.pickChoice}>Cotă: {r.odd.toFixed(2)} · Șansă {Number.isFinite(r.prob)?'fără marjă':'implicită'}: {pct(Number.isFinite(r.prob)?r.prob:1/r.odd,2)}</Text><Text style={styles.pickProb}>Sursă: {bookmakerName(r.book)}</Text><View style={styles.manualAddRow}><Pressable style={styles.manualAddButton} onPress={()=>addCalculatorSelection(0,chosen,r)}><Text style={styles.manualAddText}>＋ BILET MANUAL 1</Text></Pressable><Pressable style={styles.manualAddButton} onPress={()=>addCalculatorSelection(1,chosen,r)}><Text style={styles.manualAddText}>＋ BILET MANUAL 2</Text></Pressable></View></View>)}</View>)}</>;})()}
 </View>{manualTickets.map((legs,i)=>{const total=legs.reduce((v,p)=>v*(Number(p.odd)||1),1);return <View key={'manual-'+i} style={styles.ticket}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>{i===2?'BILET MANUAL':'BILET MANUAL '+(i+1)} · {legs.length} selecții</Text><Text style={styles.total}>COTĂ {total.toFixed(2)}</Text></View>{legs.length?legs.map((p,j)=><View key={j} style={styles.pick}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={[styles.dot,{backgroundColor:dotColor(p.state||'pending')}]}/><Text style={styles.pickMatch}>{p.match}</Text></View><Text style={styles.pickProb}>{dotLabel(p.state||'pending')}</Text><Text style={styles.pickChoice}>{roFootballText(p.market||'Piață')}: {roFootballText(p.selection)} · cotă {Number(p.odd).toFixed(2)}</Text><Text style={styles.pickProb}>Probabilitate: {p.prob!==null&&p.prob!==undefined&&Number.isFinite(Number(p.prob))?pct(Number(p.prob),2):pct(1/Number(p.odd),2)} · {p.probMethod==='fără marja casei'?'calculată fără marja casei de pariuri':'estimată din cotă'}</Text><Text style={styles.pickProb}>{p.when?new Date(p.when).toLocaleString():'dată indisponibilă'} · {bookmakerName(p.book)}</Text><Pressable style={styles.removeManualButton} onPress={()=>removeManualPick(i,j)}><Text style={styles.removeManualText}>ȘTERGE SELECȚIA</Text></Pressable></View>):<Text style={styles.pickProb}>Bilet gol. Mergi la MECIURI și adaugă pariurile dorite.</Text>}<Pressable style={styles.clearManualButton} onPress={()=>clearManualTicket(i)}><Text style={styles.removeManualText}>GOLEȘTE BILETUL</Text></Pressable></View>})}<View style={styles.dividerLine}/><Text style={styles.section}>BILETELE MELE</Text><Text style={styles.note}>Ai două bilete manuale. Nu se generează și nu se salvează bilete automat. Doar selecțiile adăugate de tine rămân aici.</Text></>}
 {tab==='bilete_robot'&&<><Text style={styles.section}>BILETE CREATE DE PROGRAM</Text><Text style={styles.note}>Această pagină conține numai biletele generate de robot. Biletele adăugate manual rămân separat la BILETELE MELE.</Text><View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.length}</Text><Text style={styles.metricLabel}>BILETE ROBOT</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.filter(t=>ticketState(t)==='pending').length}</Text><Text style={styles.metricLabel}>ÎN AȘTEPTARE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.filter(t=>ticketState(t)==='won').length}</Text><Text style={styles.metricLabel}>CÂȘTIGATE</Text></View></View><Pressable style={styles.primary} onPress={verifySaved} disabled={busy}><Text style={styles.primaryText}>{busy?'SE VERIFICĂ…':'VERIFICĂ BILETELE ROBOTULUI'}</Text></Pressable><Text style={styles.note}>Aici apar separat biletele construite automat din meciurile și cotele reale deja salvate. Fiecare bilet are propriul buton de verificare; biletele manuale rămân în secțiunea de mai sus.</Text><Pressable style={styles.primary} onPress={()=>verifySaved()} disabled={busy}><Text style={styles.primaryText}>VERIFICĂ TOATE BILETELE ROBOTULUI</Text></Pressable>{savedTickets.length?savedTickets.map((t,i)=>{const st=ticketState(t);return <View key={String(t.id)+'-'+(t.createdAt||i)} style={styles.ticket}><View style={styles.ticketHead}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={[styles.dot,{backgroundColor:dotColor(st)}]}/><Text style={styles.ticketTitle}>BILET {t.id} · {dotLabel(st)}</Text></View><Text style={styles.total}>COTĂ {Number(t.total).toFixed(2)}</Text></View>{t.legs.map((p,j)=><View key={j} style={styles.pick}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={[styles.dot,{backgroundColor:dotColor(p.state||'pending')}]}/><Text style={styles.pickMatch}>{p.match}</Text></View><Text style={styles.pickChoice}>{roFootballText(p.market||'Selecție')} · {roFootballText(p.selection)} · cotă {p.odd.toFixed(2)}</Text><Text style={styles.pickProb}>{pct(p.prob,2)} · {p.when?new Date(p.when).toLocaleString():'dată indisponibilă'} · {bookmakerName(p.book)}</Text></View>)}<Pressable style={styles.primary} onPress={()=>verifySaved(t)} disabled={busy}><Text style={styles.primaryText}>{busy?'SE VERIFICĂ…':'VERIFICĂ ACEST BILET'}</Text></Pressable></View>;}):<Text style={styles.status}>Robotul nu a generat încă bilete. Folosește generarea din analiza statistică; biletele vor apărea aici.</Text>} </>}
 {tab==='istoric'&&<><Text style={styles.section}>PERFORMANȚĂ ȘI JURNAL</Text><View style={styles.ticket}><Text style={styles.ticketTitle}>BUGET LUNAR</Text><Text style={styles.note}>Setează bugetul pe care dorești să îl urmărești. Valoarea este salvată numai pe acest telefon; aplicația nu efectuează depuneri sau pariuri.</Text><TextInput value={budgetDraft} onChangeText={setBudgetDraft} keyboardType="decimal-pad" placeholder="Buget lunar (ex. 500)" placeholderTextColor="#8491a4" style={styles.input}/><Pressable style={styles.primary} onPress={saveMonthlyBudget}><Text style={styles.primaryText}>SALVEAZĂ BUGETUL LUNAR</Text></Pressable><Text style={styles.pickChoice}>Buget configurat: {monthlyBudget?monthlyBudget+' lei':'neconfigurat'}</Text></View><View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.filter(t=>ticketState(t)==='won').length+manualTickets.filter(x=>x.length&&ticketState({legs:x})==='won').length}</Text><Text style={styles.metricLabel}>BILETE CÂȘTIGATE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.filter(t=>ticketState(t)==='lost').length+manualTickets.filter(x=>x.length&&ticketState({legs:x})==='lost').length}</Text><Text style={styles.metricLabel}>BILETE PIERDUTE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{savedTickets.filter(t=>ticketState(t)==='pending').length+manualTickets.filter(x=>x.length&&ticketState({legs:x})==='pending').length}</Text><Text style={styles.metricLabel}>ÎN AȘTEPTARE</Text></View></View><View style={styles.ticket}><Text style={styles.ticketTitle}>RATA REALĂ DE REUȘITĂ · BILETE FINALIZATE</Text><Text style={styles.pickChoice}>{(()=>{const won=savedTickets.filter(t=>ticketState(t)==='won').length+manualTickets.filter(x=>x.length&&ticketState({legs:x})==='won').length;const lost=savedTickets.filter(t=>ticketState(t)==='lost').length+manualTickets.filter(x=>x.length&&ticketState({legs:x})==='lost').length;const total=won+lost;return total?((won/total)*100).toFixed(1)+'% ('+won+' din '+total+')':'Nu există încă suficiente bilete închise pentru calcul.';})()}</Text><Text style={styles.pickProb}>Calculul include toate biletele câștigate și pierdute; biletele în așteptare și cele anulate sunt excluse.</Text></View><Pressable style={styles.secondary} onPress={verifySaved}><Text style={styles.secondaryText}>VERIFICĂ BILETELE SALVATE</Text></Pressable>{history.length?history.map((h,i)=><View key={i} style={styles.ticket}><Text style={styles.ticketTitle}>{new Date(h.savedAt).toLocaleString()} · {arr(h.tickets).length} bilete</Text>{arr(h.tickets).map((t,j)=><View key={'archived-'+i+'-'+j} style={styles.pick}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>BILET {t.id??(j+1)} · {dotLabel(ticketState(t))}</Text><Text style={styles.total}>COTĂ {Number(t.total||t.legs?.reduce((v,p)=>v*(Number(p.odd)||1),1)||1).toFixed(2)}</Text></View>{arr(t.legs).map((p,k)=><View key={k}><Text style={styles.pickMatch}>{p.match||'Meci'}</Text><Text style={styles.pickChoice}>{roFootballText(p.market||'')} {roFootballText(p.selection||'')} · cotă {Number(p.odd||0).toFixed(2)}</Text><Text style={styles.pickProb}>{dotLabel(p.state||'pending')} · {p.when?new Date(p.when).toLocaleString():'dată indisponibilă'}</Text></View>)}</View>)}</View>):<Text style={styles.status}>Nu există bilete în istoric. Biletele salvate vor apărea aici cu toate selecțiile și rezultatele, nu doar ca număr.</Text>}</>}
 {tab==='setari'&&<><Text style={styles.section}>ATENA · ASISTENT PERSONAL</Text><Text style={styles.note}>Cheia Groq API permite conversații generale și răspunsuri în chat. Creează cheia în contul Groq și introdu-o aici. Este salvată securizat pe telefon, nu în GitHub.</Text><TextInput value={groqKey} onChangeText={setGroqKey} placeholder="Cheie Groq API" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input}/><Pressable style={styles.primary} onPress={saveGroqKey}><Text style={styles.primaryText}>{groqSaved?'SALVEAZĂ / ACTUALIZEAZĂ CHEIA ATENEI':'ACTIVEAZĂ ASISTENTUL ATENA'}</Text></Pressable><Text style={styles.status}>{groqSaved?'Asistent configurat pe acest telefon.':'Asistentul nu este încă configurat.'}</Text><View style={styles.dividerLine}/><Text style={styles.section}>API-FOOTBALL · ANALIZA ECHIPELOR ȘI JUCĂTORILOR</Text><Text style={styles.note}>Introdu aici cheia API-Football (API-Sports). Este separată de cheia TheRundown și se salvează local pe telefon, fără să fie publicată în GitHub.</Text><TextInput value={footballKey} onChangeText={setFootballKey} placeholder="Introdu cheia API-Football" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input}/><Pressable style={styles.primary} onPress={saveFootballKey}><Text style={styles.primaryText}>{footballSaved?'SALVEAZĂ / ACTUALIZEAZĂ API-FOOTBALL':'SALVEAZĂ CHEIA API-FOOTBALL'}</Text></Pressable><Pressable style={styles.secondary} onPress={testFootballKey} disabled={busy}><Text style={styles.secondaryText}>VERIFICĂ LEGĂTURA API-FOOTBALL</Text></Pressable><Text style={styles.status}>{footballStatus}</Text><View style={styles.dividerLine}/><Text style={styles.section}>SPORTMONKS · MOTOR STATISTIC</Text><Text style={styles.note}>Token Sportmonks pentru predicții ML și piețe multiple. Necesită abonament care include Predictions. Tokenul se păstrează securizat pe telefon.</Text><TextInput value={sportmonksKey} onChangeText={setSportmonksKey} placeholder="Token Sportmonks" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input}/><Pressable style={styles.primary} onPress={saveSportmonksKey}><Text style={styles.primaryText}>{sportmonksSaved?'ACTUALIZEAZĂ TOKENUL SPORTMONKS':'SALVEAZĂ TOKENUL SPORTMONKS'}</Text></Pressable><Pressable style={styles.secondary} onPress={testSportmonks} disabled={busy}><Text style={styles.secondaryText}>TESTEAZĂ SPORTMONKS</Text></Pressable><Text style={styles.status}>{sportmonksStatus}</Text><View style={styles.dividerLine}/><Text style={styles.section}>CHEIE API THERUNDOWN</Text><Text style={styles.note}>Cheia este păstrată numai în memoria locală a aplicației. Nu o publica în repository sau în mesaje.</Text><TextInput value={key} onChangeText={setKey} placeholder="Introdu cheia API" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" style={styles.input}/><Pressable style={styles.primary} onPress={saveKey}><Text style={styles.primaryText}>SALVEAZĂ CHEIA</Text></Pressable><Text style={styles.status}>{saved?'Cheie salvată local.':'Cheia nu este încă salvată.'}</Text><Text style={styles.note}>Sursă cote: TheRundown API v2. Sursa de date pentru echipe/jucători: API-Football v3. Cererile de evenimente sunt limitate la 12 ID-uri de piață per solicitare și sunt separate de minimum 1,1 secunde. La HTTP 429 aplicația se oprește și nu reîncearcă automat.</Text></>}
 <Text style={styles.disclaimer}>Probabilitatea este estimată din cota reală: piețele complete cu rezultate exclusive sunt normalizate fără marjă; pentru piețe suprapuse sau incomplete se folosește probabilitatea implicită 1/cotă, care include marja bookmakerului. Șansa biletului este produsul probabilităților și presupune independența selecțiilor; corelațiile dintre meciuri o pot modifica. Nu reprezintă o garanție și aplicația nu plasează pariuri.</Text>
 </ScrollView>{tab!=='hub'&&<View style={styles.bottomBackBar}><Pressable onPress={goBack} style={styles.bottomBackButton}><Text style={styles.bottomBackText}>‹ ÎNAPOI</Text></Pressable><Text style={styles.bottomBackHint}>PAGINA ANTERIOARĂ</Text></View>}<View style={styles.bottomNav}>{[{id:'hub',icon:'⌂',label:'ACASĂ'},{id:'meciuri',icon:'⚽',label:'MECIURI'},{id:'live',icon:'●',label:'LIVE'},{id:'analiza',icon:'▥',label:'ANALIZĂ'},{id:'bilete_robot',icon:'▣',label:'BILETE'}].map(item=><Pressable key={item.id} style={styles.bottomNavItem} onPress={()=>{if(item.id==='live'){setMatchFilter('live');setTab('meciuri');}else setTab(item.id);}}><Text style={[styles.bottomNavIcon,tab===item.id||(item.id==='live'&&tab==='meciuri'&&matchFilter==='live')?styles.bottomNavActive:null]}>{item.icon}</Text><Text style={[styles.bottomNavLabel,tab===item.id||(item.id==='live'&&tab==='meciuri'&&matchFilter==='live')?styles.bottomNavActive:null]}>{item.label}</Text></Pressable>)}</View></SafeAreaView>;
}
const styles=StyleSheet.create({
 dashHeader:{backgroundColor:'#14243d',borderRadius:18,padding:17,marginBottom:15,borderWidth:1,borderColor:'#294664'},
 dashBrand:{color:'#f4f8ff',fontSize:24,fontWeight:'900',letterSpacing:1},
 dashSub:{color:'#71dfcf',fontSize:9,fontWeight:'900',letterSpacing:1,marginTop:5},
 dashUpdated:{color:'#9bacc4',fontSize:10,fontWeight:'700',marginTop:11},
 dashSection:{color:'#8ce8d9',fontSize:12,fontWeight:'900',letterSpacing:1,marginTop:5,marginBottom:9},
 dashMetrics:{flexDirection:'row',flexWrap:'wrap',gap:8,marginBottom:17},
 dashMetric:{width:'31%',minHeight:76,flexGrow:1,backgroundColor:'#17263f',borderRadius:14,borderWidth:1,borderColor:'#2b405e',alignItems:'center',justifyContent:'center',paddingVertical:10},
 dashNumber:{color:'#7ce8d5',fontSize:23,fontWeight:'900'},
 dashLabel:{color:'#c0cce0',fontSize:9,fontWeight:'900',marginTop:4,textAlign:'center'},
 dashPrimary:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:'#1b5b61',borderRadius:13,paddingHorizontal:15,minHeight:50,marginBottom:8},
 dashPrimaryText:{color:'#f4fffd',fontSize:12,fontWeight:'900'},
 dashAction:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:'#17243b',borderWidth:1,borderColor:'#30435e',borderRadius:13,paddingHorizontal:15,minHeight:49,marginBottom:8},
 dashActionText:{color:'#e6edf9',fontSize:11,fontWeight:'800',flex:1},
 dashChevron:{color:'#76e6d4',fontSize:23,fontWeight:'500',marginLeft:8},
 dashProgress:{flexDirection:'row',alignItems:'center',gap:10,padding:12,backgroundColor:'#1b3148',borderRadius:12,marginTop:5},
 dashProgressText:{color:'#d6e4f5',fontSize:11,flex:1},
 dashStatus:{color:'#a9bbd5',fontSize:10,lineHeight:15,marginTop:8},
 dashFoot:{color:'#8498b5',fontSize:9,lineHeight:14,textAlign:'center',marginTop:13,marginBottom:8},

 homeTop:{backgroundColor:'#172541',borderRadius:22,padding:21,marginBottom:15,borderWidth:1,borderColor:'#344d78'},
 homeEyebrow:{color:'#78e8d4',fontSize:10,fontWeight:'900',letterSpacing:1.6},
 homeTitle:{color:'#f5f7ff',fontSize:29,fontWeight:'900',letterSpacing:1,marginTop:5},
 homeSubtitle:{color:'#c1cde4',fontSize:13,lineHeight:19,marginTop:6},
 homeStats:{flexDirection:'row',gap:9,marginBottom:22},
 homeStat:{flex:1,backgroundColor:'#182742',borderRadius:17,paddingVertical:13,alignItems:'center',borderWidth:1,borderColor:'#354d73'},
 homeStatValue:{color:'#75ead5',fontSize:23,fontWeight:'900'},
 homeStatLabel:{color:'#b3c2de',fontSize:9,fontWeight:'900',marginTop:4},
 homeSection:{color:'#8debd9',fontSize:12,fontWeight:'900',letterSpacing:1,marginBottom:9},
 homeAction:{flexDirection:'row',alignItems:'center',backgroundColor:'#17243d',borderWidth:1,borderColor:'#344966',borderRadius:17,padding:12,marginBottom:9,minHeight:72},
 homeActionIcon:{width:43,height:43,borderRadius:14,backgroundColor:'#244b59',alignItems:'center',justifyContent:'center',marginRight:12},
 homeActionGlyph:{fontSize:20,color:'#8df0dc',fontWeight:'900'},
 homeActionCopy:{flex:1},
 homeActionTitle:{color:'#f4f7ff',fontSize:14,fontWeight:'900'},
 homeActionDesc:{color:'#aebfdb',fontSize:10,lineHeight:15,marginTop:4},
 homeActionArrow:{color:'#7cebd7',fontSize:27,fontWeight:'500',paddingHorizontal:6},
 homeSettings:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:15,paddingVertical:13,marginTop:3,marginBottom:8},
 homeSettingsText:{color:'#b8c8e8',fontSize:12,fontWeight:'800'},
 homeFootnote:{color:'#91a2c2',fontSize:10,lineHeight:16,textAlign:'center',marginTop:8,marginBottom:10},

 safe:{flex:1,backgroundColor:'#0b1020'},
 pageNav:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:16,paddingVertical:13,backgroundColor:'#121a30',borderBottomWidth:1,borderBottomColor:'#263452'},
 homeButton:{backgroundColor:'#5de4c7',paddingVertical:15,paddingHorizontal:20,borderRadius:18,borderWidth:2,borderColor:'#9af6e7',minHeight:54,minWidth:150,justifyContent:'center',alignItems:'center',elevation:8},
 homeButtonText:{color:'#09201f',fontSize:14,fontWeight:'900',letterSpacing:0.6},
 pageName:{color:'#e4f7e9',fontSize:12,fontWeight:'900',letterSpacing:0.4},
 chatUser:{backgroundColor:'#102a39',borderColor:'#28617a'},chatAssistant:{backgroundColor:'#0d2b1c',borderColor:'#4a6590'},chatText:{color:'#e3f5e8',fontSize:13,lineHeight:20,marginTop:8},chatInput:{minHeight:100,textAlignVertical:'top'},
 hubIntro:{width:'100%',backgroundColor:'#172541',borderRadius:26,padding:20,marginBottom:18,borderWidth:1,borderColor:'#344d78',elevation:3},
 hubIntroTitle:{color:'#edfffc',fontSize:21,fontWeight:'900',letterSpacing:0.3},
 hubIntroText:{color:'#b8c8e8',fontSize:13,lineHeight:20,marginTop:8},
 hubGrid:{width:'100%',alignSelf:'stretch',flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'stretch'},
 hubTile:{width:'48%',minHeight:145,borderRadius:23,padding:15,borderWidth:1,justifyContent:'center',marginBottom:13,elevation:4,shadowColor:'#000000',shadowOpacity:0.25,shadowRadius:5,shadowOffset:{width:0,height:3}},
 tileMint:{backgroundColor:'#123b3d',borderColor:'#2b8f91'},
 tileGold:{backgroundColor:'#3b2d26',borderColor:'#b77a4a'},
 tileBlue:{backgroundColor:'#1a3157',borderColor:'#4b78bd'},
 tilePurple:{backgroundColor:'#30264f',borderColor:'#8065bb'},
 tileIcon:{fontSize:29,color:'#6af092',fontWeight:'900',marginBottom:9},
 tileTitle:{color:'#f5f7ff',fontSize:14,fontWeight:'900',letterSpacing:0.2},
 tileDesc:{color:'#c1cde4',fontSize:11,lineHeight:16,marginTop:6},
 hubFooter:{width:'100%',marginTop:5,marginBottom:12,padding:16,borderRadius:21,backgroundColor:'#0c2116',borderWidth:1,borderColor:'#205436'},
 hubFooterTitle:{color:'#7cf49f',fontSize:11,fontWeight:'900',letterSpacing:0.5},
 hubFooterText:{color:'#a7c6b0',fontSize:11,lineHeight:17,marginTop:7},
 header:{paddingTop:10,paddingBottom:10,paddingHorizontal:16,alignItems:'flex-start',backgroundColor:'#0c1714',borderBottomWidth:1,borderBottomColor:'#244b37'},
 brand:{color:'#f2fff5',fontSize:19,fontWeight:'900',letterSpacing:1.1},
 sub:{color:'#75e9a6',fontSize:9,letterSpacing:1.1,marginTop:4,fontWeight:'900'},
 tabs:{flexDirection:'row',backgroundColor:'#121a30',borderBottomWidth:1,borderBottomColor:'#263452'},
 tab:{flex:1,paddingVertical:15,alignItems:'center',borderBottomWidth:3,borderBottomColor:'transparent',minHeight:54,justifyContent:'center'},
 activeTab:{borderBottomColor:'#50e77e',backgroundColor:'#10291b'},
 tabText:{fontSize:10,color:'#a4b4d1',fontWeight:'900'},
 activeTabText:{color:'#8bf5a7'},
 content:{width:'100%',alignSelf:'stretch',paddingHorizontal:16,paddingTop:16,paddingBottom:28},
 hero:{backgroundColor:'#192b4b',borderWidth:1,borderColor:'#3b5f96',borderRadius:26,padding:19,marginBottom:17,elevation:2},
 heroTitle:{color:'#eaffef',fontSize:21,fontWeight:'900'},
 heroText:{color:'#c2d0eb',fontSize:13,lineHeight:20,marginTop:8},
 metrics:{flexDirection:'row',gap:9,marginBottom:16},
 metric:{flex:1,backgroundColor:'#182742',padding:14,borderRadius:21,alignItems:'center',borderWidth:1,borderColor:'#354d73',elevation:2},
 metricNum:{fontSize:25,color:'#74ead5',fontWeight:'900'},
 metricLabel:{fontSize:10,color:'#a8c8b2',fontWeight:'900',marginTop:4,textAlign:'center'},
 status:{color:'#e7edff',backgroundColor:'#1b2944',borderLeftWidth:4,borderLeftColor:'#f2b66d',padding:14,borderRadius:17,fontSize:12,lineHeight:19,marginVertical:11},
 primary:{backgroundColor:'#5de4c7',borderColor:'#9af6e7',borderWidth:1,padding:16,borderRadius:20,alignItems:'center',marginTop:9,minHeight:54,justifyContent:'center',elevation:3},
 primaryText:{color:'#06140b',fontWeight:'900',fontSize:13},
 secondary:{backgroundColor:'#202e4a',borderColor:'#4a6590',borderWidth:1,padding:15,borderRadius:19,alignItems:'center',marginTop:11,minHeight:52,justifyContent:'center'},
 secondaryText:{color:'#a9f3e5',fontWeight:'900',fontSize:12},
 note:{color:'#c1cde4',fontSize:12,lineHeight:19,marginTop:14},
 muted:{color:'#94a5c5',fontSize:11,marginTop:12},
 section:{color:'#8debd9',fontWeight:'900',fontSize:19,marginBottom:13,letterSpacing:0.3},
 input:{backgroundColor:'#141f36',borderWidth:1,borderColor:'#425d86',borderRadius:18,padding:15,color:'#f5f7ff',marginTop:11,minHeight:52},
 dot:{width:11,height:11,borderRadius:6,borderWidth:1,borderColor:'#d9f9e1'},
 ticket:{backgroundColor:'#141f36',borderWidth:1,borderColor:'#354d73',borderRadius:22,padding:15,marginTop:13,elevation:2},
 analysisBoard:{backgroundColor:'#101d32',borderWidth:1,borderColor:'#304967',borderRadius:20,padding:13,marginTop:15,marginBottom:12},
 analysisBoardHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:5},
 analysisEyebrow:{color:'#78e8d4',fontSize:9,fontWeight:'900',letterSpacing:1.4},
 analysisBoardTitle:{color:'#f5f7ff',fontSize:19,fontWeight:'900',marginTop:3},
 analysisCount:{color:'#8ce8d9',fontSize:10,fontWeight:'900',backgroundColor:'#1a3549',paddingHorizontal:9,paddingVertical:6,borderRadius:12},
 analysisHint:{color:'#9eb0ca',fontSize:10,lineHeight:15,marginTop:5,marginBottom:8},
 analysisMatchCard:{backgroundColor:'#192a46',borderWidth:1,borderColor:'#344d70',borderRadius:17,padding:12,marginTop:10},
 analysisMatchTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},
 analysisLeague:{color:'#78e8d4',fontSize:9,fontWeight:'900',flex:1},
 analysisDate:{color:'#a9b9d5',fontSize:9,fontWeight:'700'},
 analysisTeams:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:13,marginBottom:12},
 analysisTeamSide:{flex:1},
 analysisTeam:{color:'#f5f7ff',fontSize:13,fontWeight:'900'},
 analysisTeamSub:{color:'#8297b6',fontSize:8,fontWeight:'900',marginTop:4},
 analysisVs:{color:'#7187a7',fontSize:9,fontWeight:'900',paddingHorizontal:9},
 analysisMarket:{borderTopWidth:1,borderTopColor:'#344966',paddingTop:9,marginTop:5},
 analysisMarketTitle:{color:'#c6d4e9',fontSize:9,fontWeight:'900',letterSpacing:.6,marginBottom:7},
 analysisOddsRow:{flexDirection:'row',gap:7},
 analysisOddCell:{flex:1,minWidth:0,backgroundColor:'#102039',borderWidth:1,borderColor:'#344c6c',borderRadius:10,paddingVertical:8,paddingHorizontal:5,alignItems:'center'},
 analysisOddLabel:{color:'#9eb0ca',fontSize:9,fontWeight:'700',textAlign:'center'},
 analysisOddValue:{color:'#f4f8ff',fontSize:15,fontWeight:'900',marginTop:4},
 analysisOddProb:{color:'#73e5bd',fontSize:9,fontWeight:'800',marginTop:3},
 analysisNoOdds:{color:'#a9b9d5',fontSize:10,paddingVertical:10},
 analysisOpen:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:11,paddingTop:9,borderTopWidth:1,borderTopColor:'#344966'},
 analysisOpenText:{color:'#78e8d4',fontSize:9,fontWeight:'900',letterSpacing:.5},
 analysisOpenArrow:{color:'#78e8d4',fontSize:19,fontWeight:'900'},
 analysisEmpty:{backgroundColor:'#17263f',borderRadius:14,padding:13,marginTop:10},
 analysisEmptyTitle:{color:'#f4f8ff',fontWeight:'900',fontSize:13},
 matchCard:{backgroundColor:'#192a46',borderWidth:1,borderColor:'#3b5d8d',borderRadius:21,padding:15,marginTop:11,elevation:2},
 filterRow:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:10,marginBottom:8},
 filterChip:{backgroundColor:'#182742',borderWidth:1,borderColor:'#3b5d8d',paddingVertical:10,paddingHorizontal:12,borderRadius:24},
 filterChipActive:{backgroundColor:'#315b70',borderColor:'#79e8d4'},
 filterText:{color:'#b3c2de',fontSize:10,fontWeight:'900'},
 filterTextActive:{color:'#edfffc'},
 matchArrow:{color:'#7cebd7',fontSize:25,fontWeight:'900'},
 backButton:{backgroundColor:'#10291b',borderColor:'#4a6590',borderWidth:1,padding:14,borderRadius:18,alignItems:'center',marginBottom:15,minHeight:50,justifyContent:'center'},
 ticketHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:11},
 ticketTitle:{color:'#f5f7ff',fontWeight:'900',fontSize:14},
 total:{color:'#76f09a',fontWeight:'900'},
 ticketChance:{color:'#ffc987',fontWeight:'900',fontSize:13,marginBottom:9},
 pick:{borderTopWidth:1,borderTopColor:'#344966',paddingVertical:11},
 pickMatch:{color:'#e0e9fb',fontWeight:'800',fontSize:13,flexShrink:1},
 pickChoice:{color:'#86eedb',fontWeight:'800',fontSize:13,marginTop:5},
 pickProb:{color:'#a9b9d5',fontSize:11,marginTop:5},
 manualAddRow:{flexDirection:'row',gap:9,marginTop:10},
 manualAddButton:{flex:1,backgroundColor:'#225c61',borderWidth:1,borderColor:'#5de4c7',borderRadius:16,padding:12,alignItems:'center',minHeight:46,justifyContent:'center'},
 manualAddText:{color:'#edfffc',fontWeight:'900',fontSize:11},
 removeManualButton:{alignSelf:'flex-start',backgroundColor:'#482d3b',borderWidth:1,borderColor:'#a65d79',paddingVertical:8,paddingHorizontal:11,borderRadius:14,marginTop:7},
 removeManualText:{color:'#ffb5c9',fontSize:10,fontWeight:'900'},
 clearManualButton:{alignSelf:'flex-end',backgroundColor:'#482d3b',borderWidth:1,borderColor:'#a65d79',paddingVertical:10,paddingHorizontal:14,borderRadius:15,marginTop:11},
 dividerLine:{height:1,backgroundColor:'#344966',marginVertical:21},
 disclaimer:{color:'#94a5c5',fontSize:11,lineHeight:17,marginTop:23,textAlign:'center'},
 bottomBackBar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:16,paddingVertical:12,minHeight:72,backgroundColor:'#14213a',borderTopWidth:2,borderTopColor:'#76ebd5',elevation:12},
 bottomBackButton:{backgroundColor:'#5de4c7',borderWidth:2,borderColor:'#a4f6e8',borderRadius:18,paddingHorizontal:26,paddingVertical:13,minWidth:160,alignItems:'center',justifyContent:'center',minHeight:52,elevation:8},
 bottomBackText:{color:'#09201f',fontSize:15,fontWeight:'900',letterSpacing:0.6},
 bottomBackHint:{color:'#9fb2d3',fontSize:10,fontWeight:'800',letterSpacing:0.5},
 bottomNav:{flexDirection:'row',backgroundColor:'#111a30',borderTopWidth:1,borderTopColor:'#2d4268',paddingTop:9,paddingBottom:8},
 bottomNavItem:{flex:1,alignItems:'center',justifyContent:'center',gap:3,minHeight:48},
 bottomNavIcon:{fontSize:18,color:'#93a5c7'},
 bottomNavLabel:{fontSize:9,color:'#a4b4d1',fontWeight:'800'},
 bottomNavActive:{color:'#76ebd5'}
});;