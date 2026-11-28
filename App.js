import React, {useEffect, useMemo, useState} from 'react';
import {SafeAreaView, ScrollView, View, Text, TextInput, Pressable, ActivityIndicator, Alert, StyleSheet} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const BASE='https://therundown.io/api/v2';
const BOOKS='3,19,23';
const TARGET=40;
const MIN_ODD=1.10;
const MAX_LEGS=30;
const EUROPE_WORDS=['england','english','epl','premier league','championship','league one','league two','fa cup','efl cup','spain','spanish','la liga','segunda','copa del rey','germany','german','bundesliga','dfb pokal','italy','italian','serie a','serie b','coppa italia','france','french','ligue 1','ligue 2','coupe de france','netherlands','dutch','eredivisie','eerste divisie','knvb','portugal','primeira liga','liga portugal','taca de portugal','scotland','scottish','premiership','turkey','turkish','super lig','belgium','belgian','jupiler','austria','austrian','switzerland','swiss','greece','greek','croatia','serbia','romania','poland','czech','czechia','slovakia','hungary','denmark','sweden','norway','finland','ireland','ukraine','russia','bulgaria','slovenia','bosnia','montenegro','albania','north macedonia','iceland','wales','northern ireland','cyprus','moldova','georgia','armenia','azerbaijan','uefa','champions league','europa league','conference league','nations league','euro qualification','european championship'];
const NON_EUROPE_WORDS=['mls','major league soccer','liga mx','jpn1','j league','a league','australia','k league','south korea','saudi','brasileirao','brazil','libertadores','sudamericana','concacaf','africa cup','caf','world cup','fifa club world cup'];
function sportLabel(s){return norm(s.sport_name||s.name||s.label||s.description||s.league_name||s.competition_name||s.sport||'');}
function isEuropeFootballSport(s){const n=sportLabel(s);if(!n||NON_EUROPE_WORDS.some(w=>n.includes(w)))return false;return EUROPE_WORDS.some(w=>n.includes(w));}
const BAD=['handicap','spread','asian','correct score','exact score','player prop','goalscorer','shots','assists','corners','cards','booking','futures','outright'];
const GOOD=['moneyline','winner','1x2','double chance','total','goals','both teams','btts','team total','first half','second half','half time','halftime','period'];
const norm=x=>String(x||'').toLowerCase();
const arr=x=>Array.isArray(x)?x:[];
const fmtDate=d=>d.toISOString().slice(0,10);
function marketName(m){return m.name||m.market_name||m.description||m.label||('Market '+(m.market_id??m.id??'?'));}
function eligible(m){const n=norm(marketName(m));return !BAD.some(w=>n.includes(w))&&GOOD.some(w=>n.includes(w));}
function dec(price){if(price===null||price===undefined)return null;const p=Number(price);if(!Number.isFinite(p)||p===0||p===0.0001)return null;if(Math.abs(p)>=100)return p>0?1+p/100:1+100/Math.abs(p);if(p>1)return p;return p>0?1+100/p:null;}
function collectPicks(events){
 const out=[];
 for(const ev of arr(events)){
  const teams=arr(ev.teams);
  const home=teams.find(t=>!t.is_away)?.name||ev.home_team||ev.home||'Gazde';
  const away=teams.find(t=>t.is_away)?.name||ev.away_team||ev.away||'Oaspeți';
  for(const m of arr(ev.markets)){
   const mid=m.market_id??m.id;
   const mname=marketName(m);
   if(!eligible({name:mname}))continue;
   const groups=new Map();
   for(const p of arr(m.participants)){
    const outcome=p.name||p.participant_name||p.type||p.designation||'Selecție';
    const line=p.line??p.value??m.line??'';
    const key=String(line);
    if(!groups.has(key))groups.set(key,[]);
    const priceRows=arr(p.prices).length?arr(p.prices):[p];
    for(const pr of priceRows){
     const odd=dec(pr.price??pr.odds??pr.decimal_odds);
     if(!odd||odd<MIN_ODD)continue;
     groups.get(key).push({outcome,line,odd,book:pr.affiliate_id??pr.affiliate??pr.bookmaker_id,closed:pr.closed_at});
    }
   }
   for(const [,rows] of groups){
    const byBook=new Map();
    for(const row of rows){const k=String(row.book??'unknown');if(!byBook.has(k))byBook.set(k,[]);byBook.get(k).push(row);}
    for(const [,same] of byBook){
     if(same.length<2)continue;
     const inv=same.reduce((s,x)=>s+1/x.odd,0);
     for(const row of same){
      const prob=(1/row.odd)/inv;
      out.push({eventId:ev.event_id,match:home+' – '+away,selection:row.outcome+(row.line!==''?' '+row.line:''),odd:row.odd,prob,when:ev.event_date||ev.start_time||ev.event_start||ev.date||'',marketId:mid,market:mname,book:row.book});
     }
    }
   }
  }
 }
 return out;
}
function buildTickets(picks){
 const ranked=[...picks].filter(p=>p.odd>=MIN_ODD&&p.prob>0&&p.prob<1).sort((a,b)=>b.prob-a.prob);
 const tickets=[];
 for(let t=0;t<6;t++){
  const chosen=[];let total=1;
  for(const p of ranked){
   if(chosen.length>=MAX_LEGS||total>=TARGET)break;
   if(chosen.some(x=>x.eventId===p.eventId))continue;
   chosen.push(p);total*=p.odd;
  }
  if(chosen.length&&total>=TARGET)tickets.push({id:t+1,legs:chosen,total});
 }
 return tickets;
}
export default function App(){
 const [key,setKey]=useState(''),[saved,setSaved]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('Introdu cheia TheRundown API v2 pentru a începe.'),[sports,setSports]=useState([]),[markets,setMarkets]=useState([]),[events,setEvents]=useState([]),[tickets,setTickets]=useState([]),[history,setHistory]=useState([]),[tab,setTab]=useState('analiza'),[catalogCount,setCatalogCount]=useState(0),[eligibleCount,setEligibleCount]=useState(0),[lastUpdate,setLastUpdate]=useState('');
 useEffect(()=>{(async()=>{const k=await AsyncStorage.getItem('api_key');if(k){setKey(k);setSaved(true);}const h=await AsyncStorage.getItem('history');if(h)setHistory(JSON.parse(h));})();},[]);
 const request=async(path)=>{const response=await fetch(BASE+path,{headers:{'X-TheRundown-Key':key.trim(),'Accept':'application/json'}});if(response.status===429)throw new Error('Limită API 429. Aplicația oprește solicitările. Încearcă după expirarea perioadei de limitare.');const body=await response.text();if(!response.ok)throw new Error('HTTP '+response.status+': '+body.slice(0,220));try{return JSON.parse(body);}catch(e){throw new Error('Răspuns API invalid.');}};
 const saveKey=async()=>{if(!key.trim()){Alert.alert('Cheie lipsă','Introdu cheia API.');return;}await AsyncStorage.setItem('api_key',key.trim());setSaved(true);setStatus('Cheia a fost salvată local pe telefon.');};
 const loadCatalog=async()=>{if(!key.trim())return Alert.alert('Cheie lipsă','Introdu cheia TheRundown.');setBusy(true);try{const s=await request('/sports');await new Promise(r=>setTimeout(r,1100));const m=await request('/markets');const ss=arr(s.sports||s.data||s);const mm=arr(m.markets||m.data||m);setSports(ss);setMarkets(mm);const elig=mm.filter(eligible);setCatalogCount(mm.length);setEligibleCount(elig.length);setStatus('Catalog încărcat: '+ss.length+' competiții în catalog, '+mm.length+' piețe totale; se vor folosi numai piețele eligibile la meciuri din Europa.');}catch(e){setStatus(e.message);}finally{setBusy(false);}};
 const analyze=async()=>{if(!key.trim())return Alert.alert('Cheie lipsă','Introdu cheia API.');if(!markets.length)return Alert.alert('Catalog necesar','Apasă mai întâi „Încarcă catalogul”.');setBusy(true);setEvents([]);setTickets([]);try{
  const ms=markets.filter(eligible);setCatalogCount(markets.length);setEligibleCount(ms.length);
  if(ms.length<40){setStatus('API oferă '+ms.length+' piețe eligibile din '+markets.length+'. Nu inventăm piețe pentru a ajunge la 40.');}
  const soccer=sports.filter(isEuropeFootballSport);
  if(!soccer.length)throw new Error('API-ul nu a returnat competiții europene de fotbal în catalog. Nu vor fi analizate alte sporturi sau competiții din afara Europei.');
  const dates=Array.from({length:3},(_,i)=>{const d=new Date();d.setUTCDate(d.getUTCDate()+i);return fmtDate(d);});
  const batches=[];for(let i=0;i<ms.length;i+=12)batches.push(ms.slice(i,i+12).map(m=>m.market_id??m.id).filter(Boolean));
  const all=[];let calls=0;
  for(const date of dates){for(const sp of soccer){for(const ids of batches){if(!ids.length)continue;if(calls)await new Promise(r=>setTimeout(r,1100));const data=await request('/sports/'+(sp.sport_id??sp.id)+'/events/'+date+'?market_ids='+ids.join(',')+'&affiliate_ids='+BOOKS+'&main_line=true&hide_closed=true');all.push(...arr(data.events||data.data));calls++;}}}
  const unique=new Map();for(const e of all)unique.set(e.event_id||JSON.stringify(e),e);const ev=[...unique.values()];setEvents(ev);
  const picks=collectPicks(ev);const built=buildTickets(picks);setTickets(built);setLastUpdate(new Date().toLocaleString());
  const message='Evenimente: '+ev.length+' · Selecții evaluate: '+picks.length+' · Piețe eligibile din catalog: '+ms.length+'. Bilete complete: '+built.length+'.';
  setStatus(message+(built.length?'':' Nu există suficiente cote reale pentru a atinge cota totală 40 în condițiile stabilite.'));
 }catch(e){setStatus(e.message);}finally{setBusy(false);}};
 const saveHistory=async()=>{const entry={savedAt:new Date().toISOString(),tickets};const next=[entry,...history].slice(0,50);setHistory(next);await AsyncStorage.setItem('history',JSON.stringify(next));Alert.alert('Salvat','Biletele au fost salvate pe telefon.');};
 const totalEvents=events.length;
 return <SafeAreaView style={styles.safe}><View style={styles.header}><Text style={styles.brand}>ROBOT FOTBAL</Text><Text style={styles.sub}>ANALIZĂ AUTOMATĂ · THE RUNDOWN V2</Text></View>
 <View style={styles.tabs}>{[['analiza','ANALIZĂ'],['bilete','BILETE'],['istoric','ISTORIC'],['setari','SETĂRI']].map(([id,label])=><Pressable key={id} onPress={()=>setTab(id)} style={[styles.tab,tab===id&&styles.activeTab]}><Text style={[styles.tabText,tab===id&&styles.activeTabText]}>{label}</Text></Pressable>)}</View>
 <ScrollView contentContainerStyle={styles.content}>
 {tab==='analiza'&&<><View style={styles.hero}><Text style={styles.heroTitle}>Selecții după probabilitate</Text><Text style={styles.heroText}>Cota minimă individuală 1,10 · maximum 30 selecții/bilet · țintă cotă totală 40 · 6 bilete.</Text></View>
 <View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNum}>{catalogCount}</Text><Text style={styles.metricLabel}>PIEȚE API</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{eligibleCount}</Text><Text style={styles.metricLabel}>ELIGIBILE</Text></View><View style={styles.metric}><Text style={styles.metricNum}>{totalEvents}</Text><Text style={styles.metricLabel}>MECIURI</Text></View></View>
 <Text style={styles.status}>{status}</Text>{busy?<ActivityIndicator size="large" color="#46d18a" style={{margin:20}}/>:<><Pressable style={styles.primary} onPress={loadCatalog}><Text style={styles.primaryText}>1. ÎNCARCĂ CATALOGUL API</Text></Pressable><Pressable style={styles.secondary} onPress={analyze}><Text style={styles.secondaryText}>2. ANALIZEAZĂ MECIURILE ȘI GENEREAZĂ</Text></Pressable></>}
 <Text style={styles.note}>Aplicația filtrează exclusiv competiții europene de fotbal. Catalogul de piețe al API este comun; se folosesc numai piețele eligibile pentru evenimentele europene returnate de API. Ținta este minimum 40 de piețe reale, dacă planul și competiția le oferă. Nu sunt fabricate cote sau probabilități.</Text>
 {lastUpdate?<Text style={styles.muted}>Ultima analiză: {lastUpdate}</Text>:null}</>}
 {tab==='bilete'&&<><Text style={styles.section}>BILETE GENERATE</Text>{tickets.length>0?<><Pressable style={styles.secondary} onPress={saveHistory}><Text style={styles.secondaryText}>SALVEAZĂ ÎN ISTORIC</Text></Pressable>{tickets.map(t=><View key={t.id} style={styles.ticket}><View style={styles.ticketHead}><Text style={styles.ticketTitle}>BILET {t.id}</Text><Text style={styles.total}>COTĂ {t.total.toFixed(2)}</Text></View>{t.legs.map((p,i)=><View key={i} style={styles.pick}><Text style={styles.pickMatch}>{p.match}</Text><Text style={styles.pickChoice}>{p.selection}  ·  cotă {p.odd.toFixed(2)}</Text><Text style={styles.pickProb}>Probabilitate estimată: {(p.prob*100).toFixed(1)}% · {p.when?new Date(p.when).toLocaleString():'dată indisponibilă'}</Text></View>)}</View>)}</>:<Text style={styles.status}>Nu există bilete complete. Rulează analiza după încărcarea catalogului.</Text>}</>}
 {tab==='istoric'&&<><Text style={styles.section}>ISTORIC LOCAL</Text>{history.length?history.map((h,i)=><View key={i} style={styles.ticket}><Text style={styles.ticketTitle}>{new Date(h.savedAt).toLocaleString()}</Text><Text style={styles.pickChoice}>{h.tickets.length} bilete salvate · verificare manuală</Text></View>):<Text style={styles.status}>Nu ai salvat încă bilete.</Text>}</>}
 {tab==='setari'&&<><Text style={styles.section}>CHEIE API THERUNDOWN</Text><Text style={styles.note}>Cheia este păstrată numai în memoria locală a aplicației. Nu o publica în repository sau în mesaje.</Text><TextInput value={key} onChangeText={setKey} placeholder="Introdu cheia API" placeholderTextColor="#8491a4" secureTextEntry autoCapitalize="none" style={styles.input}/><Pressable style={styles.primary} onPress={saveKey}><Text style={styles.primaryText}>SALVEAZĂ CHEIA</Text></Pressable><Text style={styles.status}>{saved?'Cheie salvată local.':'Cheia nu este încă salvată.'}</Text><Text style={styles.note}>Sursă: TheRundown API v2. Cererile de evenimente sunt limitate la 12 ID-uri de piață per solicitare și sunt separate de minimum 1,1 secunde. La HTTP 429 aplicația se oprește și nu reîncearcă automat.</Text></>}
 <Text style={styles.disclaimer}>Atenție: probabilitățile sunt estimări matematice derivate din cotele disponibile, nu garanții. Aplicația nu plasează pariuri.</Text>
 </ScrollView></SafeAreaView>;
}
const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#08111f'},header:{paddingTop:18,paddingBottom:15,alignItems:'center',backgroundColor:'#101d30'},brand:{color:'#48d995',fontSize:25,fontWeight:'900',letterSpacing:2},sub:{color:'#a9b8cb',fontSize:10,letterSpacing:1.4,marginTop:4},tabs:{flexDirection:'row',backgroundColor:'#122138'},tab:{flex:1,paddingVertical:13,alignItems:'center',borderBottomWidth:2,borderBottomColor:'transparent'},activeTab:{borderBottomColor:'#48d995'},tabText:{fontSize:10,color:'#9cabc0',fontWeight:'800'},activeTabText:{color:'#48d995'},content:{padding:15,paddingBottom:40},hero:{backgroundColor:'#14243a',borderRadius:14,padding:17,marginBottom:14},heroTitle:{color:'#fff',fontSize:20,fontWeight:'800'},heroText:{color:'#bdc9d8',fontSize:12,lineHeight:19,marginTop:7},metrics:{flexDirection:'row',gap:8,marginBottom:14},metric:{flex:1,backgroundColor:'#14243a',padding:13,borderRadius:12,alignItems:'center'},metricNum:{fontSize:24,color:'#48d995',fontWeight:'900'},metricLabel:{fontSize:9,color:'#aebdd0',fontWeight:'800',marginTop:3},status:{color:'#dbe5f1',backgroundColor:'#14243a',padding:13,borderRadius:10,fontSize:12,lineHeight:18,marginVertical:10},primary:{backgroundColor:'#32c982',padding:15,borderRadius:10,alignItems:'center',marginTop:8},primaryText:{color:'#061529',fontWeight:'900',fontSize:12},secondary:{borderColor:'#32c982',borderWidth:1,padding:14,borderRadius:10,alignItems:'center',marginTop:10},secondaryText:{color:'#55dfa0',fontWeight:'900',fontSize:11},note:{color:'#91a2b9',fontSize:11,lineHeight:17,marginTop:14},muted:{color:'#7f91a9',fontSize:10,marginTop:12},section:{color:'#f4f7fb',fontWeight:'900',fontSize:17,marginBottom:12},input:{backgroundColor:'#14243a',borderWidth:1,borderColor:'#31445f',borderRadius:10,padding:14,color:'#fff',marginTop:10},ticket:{backgroundColor:'#14243a',borderRadius:12,padding:13,marginTop:12},ticketHead:{flexDirection:'row',justifyContent:'space-between',marginBottom:10},ticketTitle:{color:'#fff',fontWeight:'900',fontSize:14},total:{color:'#48d995',fontWeight:'900'},pick:{borderTopWidth:1,borderTopColor:'#2b3c53',paddingVertical:9},pickMatch:{color:'#e8eef6',fontWeight:'700',fontSize:12},pickChoice:{color:'#55dfa0',fontWeight:'700',fontSize:12,marginTop:3},pickProb:{color:'#9cabc0',fontSize:10,marginTop:3},disclaimer:{color:'#72849c',fontSize:10,lineHeight:15,marginTop:22,textAlign:'center'}
});
