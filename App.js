import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import {
  ActivityIndicator, Alert, SafeAreaView, ScrollView, StatusBar, StyleSheet,
  Text, TextInput, TouchableOpacity, View, RefreshControl
} from 'react-native';

const FEED_URL = 'https://raw.githubusercontent.com/Eamty67/RobotFotbal/AI-Hub/data/football-data.json';
const KEY_STORE = 'aihub.apifootball.key.v1';
const C = {
  bg:'#07111F', panel:'#101E31', panel2:'#172A43', line:'#29415E',
  text:'#F4F7FC', muted:'#9CB0C9', cyan:'#5AD8E8', blue:'#6BAEFF',
  green:'#45D6A0', yellow:'#FFD078', red:'#FF7888', purple:'#B7A0FF'
};
const TABS = [
  ['home','Prezentare'],['matches','Meciuri'],['analysis','Analiză'],['princess','Prințesa'],['tickets','Bilete'],['history','Istoric'],['settings','Setări']
];
const todayISO = () => {
  const d = new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
};
const dateText = value => {
  if (!value) return 'Dată necunoscută';
  const d = new Date(value+'T12:00:00');
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('ro-RO',{weekday:'short',day:'2-digit',month:'short'});
};
const clean = v => String(v ?? '').trim();
const normTeam = v => String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const splitMatch = item => { const p=String(item.match||'').split(/\s+[–-]\s+/); return {home:item.home||p[0]||'',away:item.away||p[1]||''}; };
const settleScore = (market,selection,hg,ag,home,away) => {
 const m=String(market||'').toLowerCase(),s=String(selection||'').toLowerCase().trim(),total=hg+ag,n=s.match(/\d+(?:[.,]\d+)?/),line=n?Number(n[0].replace(',','.')):null;
 if(/both teams|both teams to score|gg|btts/.test(m)){const yes=hg>0&&ag>0;if(/yes|da/.test(s))return yes;if(/no|nu/.test(s))return !yes;}
 if(/double chance/.test(m)){if(/home.*draw|1x/.test(s))return hg>=ag;if(/draw.*away|x2/.test(s))return ag>=hg;if(/home.*away|12/.test(s))return hg!==ag;}
 if(/total|over.?under|goals/.test(m)&&line!==null){if(total===line)return 'void';if(/over|peste/.test(s))return total>line;if(/under|sub/.test(s))return total<line;}
 if(/moneyline|match winner|1x2|winner/.test(m)){const p=normTeam(selection),h=normTeam(home),a=normTeam(away);if(/draw|egal/.test(s)||s==='x')return hg===ag;if(/home|local|^1$/.test(s)||p===h)return hg>ag;if(/away|oaspeti|^2$/.test(s)||p===a)return ag>hg;}
 return null;
};
const unique = xs => [...new Map(xs.map(x => [String(x.fixtureId || [x.date,x.home,x.away].join('|')),x])).values()];

const GEMINI_MODELS = ['gemini-3.5-flash-lite','gemini-3.1-flash-lite'];
async function requestGemini(apiKey, payload) {
  const failures = [];
  for (const model of GEMINI_MODELS) {
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent', {
        method: 'POST',
        headers: {'Content-Type':'application/json','x-goog-api-key':apiKey},
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) return {data, model};
      const message = data.error?.message || ('HTTP '+response.status);
      failures.push(model+': '+response.status+' '+message);
      if (![404,429,503].includes(response.status)) throw new Error(model+': '+message);
    } catch (error) {
      if (error?.message && !failures.some(x => x.endsWith(error.message))) failures.push(model+': '+error.message);
    }
  }
  throw new Error('Google a refuzat cererea pe ambele modele încercate. '+failures.join(' | '));
}

function Button({title,onPress,kind='primary',small=false,disabled=false}) {
  return <TouchableOpacity disabled={disabled} onPress={onPress} activeOpacity={0.8}
    style={[s.button,kind==='secondary'&&s.buttonSecondary,kind==='ghost'&&s.buttonGhost,small&&s.buttonSmall,disabled&&{opacity:0.45}]}>
    <Text style={[s.buttonText,kind!=='primary'&&{color:C.text},small&&{fontSize:12}]}>{title}</Text>
  </TouchableOpacity>;
}
function Tag({children,color=C.cyan}) {
  return <View style={[s.tag,{borderColor:color+'66',backgroundColor:color+'18'}]}><Text style={{color,fontSize:10,fontWeight:'800'}}>{children}</Text></View>;
}
function Panel({children,style}) { return <View style={[s.panel,style]}>{children}</View>; }
function Heading({children,right}) {
  return <View style={s.heading}><Text style={s.h2}>{children}</Text>{right||null}</View>;
}
function MatchCard({match,onPress,selected}) {
  return <TouchableOpacity onPress={onPress} activeOpacity={0.82} style={[s.matchCard,selected&&{borderColor:C.cyan}]}>
    <View style={s.matchMeta}><Text style={s.muted}>{dateText(match.date)} · {match.time || 'ora TBA'}</Text><Text style={s.comp}>{match.competition || 'Competiție'}</Text></View>
    <Text style={s.team}>{match.home || 'Gazde'}</Text>
    <Text style={s.vs}>VS</Text>
    <Text style={s.team}>{match.away || 'Oaspeți'}</Text>
    <View style={s.matchBottom}><Text style={s.muted}>Sursă: {match.source || 'necunoscută'}</Text><Text style={{color:C.cyan,fontWeight:'800'}}>DETALII ›</Text></View>
  </TouchableOpacity>;
}

export default function App() {
  const [tab,setTab] = useState('home');
  const [feed,setFeed] = useState(null);
  const [fixtures,setFixtures] = useState([]);
  const [apiKey,setApiKey] = useState('');
  const [keyDraft,setKeyDraft] = useState('');
  const [apiStatus,setApiStatus] = useState('Cheia API nu este configurată');
  const [busy,setBusy] = useState(false);
  const [refreshing,setRefreshing] = useState(false);
  const [selected,setSelected] = useState(null);
  const [odds,setOdds] = useState([]);
  const [oddsStatus,setOddsStatus] = useState('Selectează un meci pentru a verifica piețele disponibile.');
  const [search,setSearch] = useState('');
  const [tickets,setTickets] = useState([]);
  const [history,setHistory] = useState([]);
  const requestId = useRef(0);
  const [geminiKey,setGeminiKey] = useState('');
  const [geminiDraft,setGeminiDraft] = useState('');
  const [geminiTestBusy,setGeminiTestBusy] = useState(false);
  const [geminiTestStatus,setGeminiTestStatus] = useState('Introdu cheia și apasă Testează Gemini.');
  const [princessMessages,setPrințesaMessages] = useState([{role:'model',text:'Salut! Sunt Prințesa. Activează conversația vocală și vorbește cu mine în română.'}]);
  const [princessListening,setPrințesaListening] = useState(false);
  const [princessBusy,setPrințesaBusy] = useState(false);
  const [princessActive,setPrințesaActive] = useState(false);
  const [princessStatus,setPrințesaStatus] = useState('Introdu cheia Gemini în Setări, apoi activează conversația vocală.');
  const princessActiveRef = useRef(false);
  const princessBusyRef = useRef(false);
  const princessRestartRef = useRef(null);
  const princessHistoryRef = useRef([]);

  useSpeechRecognitionEvent('start',()=>{setPrințesaListening(true);setPrințesaStatus('Te ascult…');});
  useSpeechRecognitionEvent('end',()=>{
    setPrințesaListening(false);
    if(princessActiveRef.current && !princessBusyRef.current){
      clearTimeout(princessRestartRef.current);
      princessRestartRef.current=setTimeout(()=>startPrințesaRecognition(),650);
    }
  });
  useSpeechRecognitionEvent('result',event=>{
    const result=event.results?.[0]?.transcript?.trim();
    if(result && event.isFinal && !princessBusyRef.current) askPrințesa(result);
  });
  useSpeechRecognitionEvent('error',event=>{
    setPrințesaListening(false);
    if(event.error==='no-speech' || event.error==='speech-timeout'){
      if(princessActiveRef.current && !princessBusyRef.current){clearTimeout(princessRestartRef.current);princessRestartRef.current=setTimeout(()=>startPrințesaRecognition(),700);}
    } else {
      setPrințesaStatus('Microfon: '+(event.message||event.error||'eroare necunoscută'));
    }
  });

  const loadFeed = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch(FEED_URL+'?v='+Date.now(),{headers:{'Cache-Control':'no-store, no-cache, max-age=0','Pragma':'no-cache'}});
      if (!response.ok) throw new Error('Feed indisponibil ('+response.status+')');
      const data = await response.json();
      const list = Array.isArray(data.fixtures) ? data.fixtures : [];
      setFeed(data);
      setFixtures(unique(list).sort((a,b)=>(a.date||'').localeCompare(b.date||'')||(a.time||'').localeCompare(b.time||'')));
    } catch (e) {
      setApiStatus('Nu s-au putut încărca datele publice: '+e.message);
    } finally { setBusy(false); setRefreshing(false); }
  },[]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [key,savedTickets,savedHistory,savedGeminiKey] = await Promise.all([
          AsyncStorage.getItem(KEY_STORE),AsyncStorage.getItem('aihub.tickets.v1'),AsyncStorage.getItem('aihub.history.v1'),AsyncStorage.getItem('aihub.gemini.key.v1')
        ]);
        if (!alive) return;
        if (key) { setApiKey(key); setKeyDraft(key); setApiStatus('Cheie salvată pe acest telefon'); }
        if (savedTickets) setTickets(JSON.parse(savedTickets));
        if (savedHistory) setHistory(JSON.parse(savedHistory));
        if (savedGeminiKey) {setGeminiKey(savedGeminiKey);setGeminiDraft(savedGeminiKey);setPrințesaStatus('Cheia Gemini este salvată. Activează conversația vocală.');}
      } catch (_) {}
      if (alive) loadFeed();
    })();
    return () => { alive=false; };
  },[loadFeed]);

  const today = todayISO();
  const todays = useMemo(()=>fixtures.filter(x=>x.date===today),[fixtures,today]);
  const nextDays = useMemo(()=>fixtures.filter(x=>x.date>=today),[fixtures,today]);
  const filtered = useMemo(()=>{
    const q=search.toLowerCase();
    return nextDays.filter(x=>!q || [x.home,x.away,x.competition].some(v=>clean(v).toLowerCase().includes(q)));
  },[nextDays,search]);

  const saveKey = async () => {
    const value=keyDraft.trim();
    if (!value) {
      await AsyncStorage.removeItem(KEY_STORE);
      setApiKey(''); setApiStatus('Cheia API a fost ștearsă de pe acest telefon');
      return;
    }
    await AsyncStorage.setItem(KEY_STORE,value);
    setApiKey(value); setApiStatus('Cheie salvată local. Apasă „Testează API”.');
    Alert.alert('Salvat','Cheia este stocată local pe acest telefon și va fi folosită de aplicație.');
  };

  const saveGeminiKey = async () => {
    const value=geminiDraft.trim().replace(/^Bearer\s+/i,'').replace(/^['\"]|['\"]$/g,'').trim();
    if(!value){await AsyncStorage.removeItem('aihub.gemini.key.v1');setGeminiKey('');setPrințesaStatus('Cheia Gemini a fost ștearsă.');return;}
    await AsyncStorage.setItem('aihub.gemini.key.v1',value);setGeminiKey(value);setPrințesaStatus('Cheia Gemini salvată pe telefon. Apasă TESTEAZĂ GEMINI.');
    Alert.alert('Salvat','Cheia Gemini a fost salvată local pe acest telefon.');
  };
  const askPrințesa = async raw => {
    const question=clean(raw);
    if(!question || princessBusyRef.current)return;
    if(!geminiKey){setPrințesaStatus('Lipsește cheia Gemini. Adaug-o în Setări.');return;}
    princessBusyRef.current=true;setPrințesaBusy(true);setPrințesaStatus('Prințesa se gândește…');
    try{ExpoSpeechRecognitionModule.stop();}catch(_){}
    setPrințesaMessages(old=>[...old,{role:'user',text:question}]);
    try{
      const todayFixtures=fixtures.filter(x=>x.date===today).map(x=>({ora:x.time||'TBA',competitie:x.competition||'Nespecificată',gazde:x.home||'',oaspeti:x.away||'',sursa:x.source||'necunoscută'}));
      const appContext='\n\nCONTEXT DIN APLICAȚIA AI HUB: Data locală: '+today+'. Meciuri programate azi în feed-ul aplicației: '+(todayFixtures.length?JSON.stringify(todayFixtures):'Nu există meciuri disponibile în feed pentru această dată.')+'. Feed actualizat: '+(feed?.generatedAt||'dată necunoscută')+'. Pentru întrebări despre meciurile de azi, folosește această listă și nu inventa meciuri sau ore.';
      const history=[...princessHistoryRef.current,{role:'user',parts:[{text:question+appContext}]}].slice(-20);
      const {data}=await requestGemini(geminiKey.trim(),{
        system_instruction:{parts:[{text:'Ești Prințesa, asistenta vocală personală a utilizatorului. Vorbești fluent, natural și exclusiv în limba română, cu o voce feminină. Ești un partener de conversație generală, nu doar un asistent de fotbal. Păstrează contextul discuției și leagă răspunsurile de ce a spus utilizatorul anterior; nu cere repetarea informațiilor deja oferite. Răspunde direct, cald, clar și concis, ca într-o conversație reală, fără formule rigide și fără să repeți inutil întrebarea. Nu pretinde că ai acces la internet sau la informații live dacă acestea nu sunt furnizate în context. Pentru întrebări despre meciurile de azi, folosește lista de meciuri transmisă din feed-ul AI HUB; dacă lista este goală, spune că feed-ul nu conține momentan meciuri pentru azi și nu inventa partide sau ore. Pentru vreme, știri, prețuri și alte informații actuale pe care nu le poți verifica din context, explică pe scurt că nu ai verificare live.'}]}},
        contents:history,
        generationConfig:{temperature:0.65,maxOutputTokens:700}
      });
      const answer=(data.candidates?.[0]?.content?.parts||[]).map(part=>part.text||'').join('').trim();
      if(!answer)throw new Error('Gemini nu a returnat un răspuns text.');
      princessHistoryRef.current=[...history,{role:'model',parts:[{text:answer}]}].slice(-20);
      setPrințesaMessages(old=>[...old,{role:'model',text:answer}]);
      setPrințesaStatus('Prințesa răspunde vocal…');
      Speech.stop();
      let speechFinished=false;
      const finishPrințesaSpeech=()=>{if(speechFinished)return;speechFinished=true;princessBusyRef.current=false;setPrințesaBusy(false);if(princessActiveRef.current)startPrințesaRecognition();else setPrințesaStatus('Răspuns terminat.');};
      const speakFallback=()=>{
        setPrințesaStatus('Vocea română nu este disponibilă pe telefon. Încerc vocea implicită Android…');
        Speech.speak(answer,{rate:0.93,pitch:1.05,onStart:()=>setPrințesaStatus('Prințesa vorbește…'),onDone:finishPrințesaSpeech,onStopped:finishPrințesaSpeech,onError:(err)=>{setPrințesaStatus('Eroare voce Android: '+(err?.message||'motorul vocal nu a pornit'));finishPrințesaSpeech();}});
      };
      try{
        const voices=await Speech.getAvailableVoicesAsync();
        const romanianVoices=(voices||[]).filter(v=>String(v.language||'').toLowerCase().startsWith('ro'));
        const femaleVoice=romanianVoices.find(v=>String(v.gender||'').toLowerCase()==='female')
          ||romanianVoices.find(v=>/female|feminin|femeie|woman/i.test(String(v.name||'')+' '+String(v.identifier||'')));
        if(romanianVoices.length){
          Speech.speak(answer,{language:'ro-RO',...(femaleVoice?.identifier?{voice:femaleVoice.identifier}:{}),rate:0.93,pitch:1.12,onStart:()=>setPrințesaStatus('Prințesa vorbește în română…'),onDone:finishPrințesaSpeech,onStopped:finishPrințesaSpeech,onError:speakFallback});
        }else speakFallback();
      }catch(_){speakFallback();}
    }catch(e){
      const message=String(e.message||e);
      setPrințesaMessages(old=>[...old,{role:'model',text:'Nu am putut contacta Gemini: '+message}]);
      setPrințesaStatus('Eroare Gemini: '+message);
      princessBusyRef.current=false;setPrințesaBusy(false);
      if(princessActiveRef.current)startPrințesaRecognition();
    }
  };
  const startPrințesaRecognition = () => {
    if(!princessActiveRef.current||princessBusyRef.current)return;
    try{ExpoSpeechRecognitionModule.start({lang:'ro-RO',interimResults:true,continuous:true,maxAlternatives:1,addsPunctuation:true});}
    catch(e){setPrințesaStatus('Nu pot porni microfonul: '+e.message);}
  };
  const togglePrințesa = async () => {
    if(princessActiveRef.current){princessActiveRef.current=false;setPrințesaActive(false);clearTimeout(princessRestartRef.current);ExpoSpeechRecognitionModule.stop();Speech.stop();setPrințesaListening(false);setPrințesaStatus('Conversația vocală a fost oprită.');return;}
    if(!geminiKey){setPrințesaStatus('Adaugă mai întâi cheia Gemini în Setări.');setTab('settings');return;}
    try{
      const permission=await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if(!permission.granted){setPrințesaStatus('Permite accesul la microfon și recunoașterea vocală în Android.');return;}
      princessActiveRef.current=true;setPrințesaActive(true);setPrințesaStatus('Prințesa este activă. Vorbește natural.');startPrințesaRecognition();
    }catch(e){princessActiveRef.current=false;setPrințesaActive(false);setPrințesaStatus('Eroare microfon: '+e.message);}
  };
  const testGemini = async () => {
    const key=(geminiDraft||geminiKey).trim().replace(/^Bearer\s+/i,'').replace(/^['\"]|['\"]$/g,'').trim();
    if(!key){setGeminiTestStatus('Introdu cheia Gemini în câmp înainte de test.');Alert.alert('Lipsește cheia','Introdu cheia Gemini, apoi apasă Testează Gemini.');return;}
    setGeminiTestBusy(true);setGeminiTestStatus('Se verifică cheia și conexiunea Gemini…');
    try{
      const {data,model}=await requestGemini(key,{
        contents:[{role:'user',parts:[{text:'Răspunde exact: Conexiunea Gemini funcționează.'}]}],
        generationConfig:{maxOutputTokens:80}
      });
      const answer=(data.candidates?.[0]?.content?.parts||[]).map(part=>part.text||'').join('').trim();
      if(!answer)throw new Error('Google nu a returnat un răspuns text. Răspuns API: '+JSON.stringify(data).slice(0,500));
      await AsyncStorage.setItem('aihub.gemini.key.v1',key);
      setGeminiKey(key);setGeminiDraft(key);
      setGeminiTestStatus('CONEXIUNE REUȘITĂ ('+model+'): '+answer);
      setPrințesaStatus('Cheia Gemini este validă ('+model+'). Poți activa conversația vocală.');
      Alert.alert('Gemini conectat','Cheia este validă. Prințesa poate comunica.');
    }catch(e){
      const message=String(e.message||e);
      setGeminiTestStatus('TEST EȘUAT: '+message);
      Alert.alert('Conexiune Gemini nereușită',message);
    }finally{setGeminiTestBusy(false);}
  };

  const testApi = async () => {
    if (!apiKey) { Alert.alert('Lipsește cheia','Introdu cheia API-Football și apasă Salvează.'); return; }
    setBusy(true); setApiStatus('Se verifică legătura cu API-Football…');
    try {
      const url='https://v3.football.api-sports.io/status';
      const r=await fetch(url,{headers:{'x-apisports-key':apiKey}});
      const j=await r.json();
      if (!r.ok || j.errors && Object.keys(j.errors).length) throw new Error(JSON.stringify(j.errors));
      setApiStatus('API-Football conectat. Cereri rămase: '+(j.response?.requests?.current ?? '?')+' / '+(j.response?.requests?.limit_day ?? '?'));
    } catch(e) { setApiStatus('Test eșuat: '+e.message); }
    finally { setBusy(false); }
  };

  const loadOdds = async match => {
    setSelected(match);setOdds([]);setOddsStatus('Se caută cotele reale disponibile…');setTab('analysis');
    const id=++requestId.current,same=(a,b)=>normTeam(a)===normTeam(b);
    const cached=(Array.isArray(feed?.odds)?feed.odds:[]).filter(o=>(match.eventId&&o.eventId&&String(match.eventId)===String(o.eventId))||(String(o.date||'').slice(0,10)===String(match.date||'').slice(0,10)&&same(o.home,match.home)&&same(o.away,match.away))).map(o=>({book:o.bookmaker||o.source||'TheRundown',market:o.market,selection:o.selection,odd:Number(o.odds),source:o.source||'Feed verificat'})).filter(o=>Number.isFinite(o.odd)&&o.odd>1);
    if(cached.length){setOdds(cached);setOddsStatus('Cote reale găsite în feed: '+cached.length+' variante.');return;}
    if(apiKey&&match.fixtureId){
      try{const r=await fetch('https://v3.football.api-sports.io/odds?fixture='+encodeURIComponent(match.fixtureId),{headers:{'x-apisports-key':apiKey}});const j=await r.json();if(!r.ok||(j.errors&&Object.keys(j.errors).length))throw new Error(JSON.stringify(j.errors));if(id!==requestId.current)return;
        const rows=[];
        (j.response||[]).forEach(item=>{
          (item.bookmakers||[]).forEach(book=>{
            (book.bets||[]).forEach(bet=>{
              (bet.values||[]).forEach(v=>{
                const price=Number(v.odd);
                if(Number.isFinite(price)&&price>1){
                  rows.push({book:book.name,market:bet.name,selection:v.value,odd:price,source:'API-Football'});
                }
              });
            });
          });
        });
        setOdds(rows);setOddsStatus(rows.length?'Cote reale preluate din API-Football.':'API-Football nu a returnat cote pentru acest meci.');
      }catch(e){if(id===requestId.current)setOddsStatus('Nu există cote în feed; API-Football: '+e.message);}
    }else setOddsStatus(apiKey?'Nu există cote în feed și meciul nu are fixture ID API-Football.':'Nu există cote în feed pentru acest meci. Configurează API-Football în Setări pentru o a doua sursă. Nu afișăm cote inventate.');
  };
  const addManualPick = async row => {
    const item={id:String(Date.now()),match:selected.home+' – '+selected.away,home:selected.home,away:selected.away,date:selected.date,fixtureId:selected.fixtureId||null,eventId:selected.eventId||null,competition:selected.competition||'',market:row.market,selection:row.selection,odd:row.odd,source:row.source||row.book||'feed',status:'pending'};
    const updated=[...tickets,item];setTickets(updated);await AsyncStorage.setItem('aihub.tickets.v1',JSON.stringify(updated));
    Alert.alert('Selecție adăugată','Selecția a fost salvată cu datele meciului pentru verificare automată.');
  };
  const verifyTickets = async () => {
    const pending=tickets.filter(x=>x.status==='pending');if(!pending.length){Alert.alert('Verificare bilete','Nu există selecții în așteptare.');return;}
    setBusy(true);let updated=[...tickets],checked=0,settled=0,unresolved=0;
    try{
      const dates=[...new Set(pending.map(x=>x.date).filter(Boolean))],apiMatches={};
      if(apiKey)for(const day of dates){try{const r=await fetch('https://v3.football.api-sports.io/fixtures?'+new URLSearchParams({date:day,timezone:'Europe/Bucharest'}),{headers:{'x-apisports-key':apiKey}});const j=await r.json();if(r.ok&&!j.errors)apiMatches[day]=j.response||[];}catch(_){}}
      for(const ticket of pending){checked++;const teams=splitMatch(ticket),nh=normTeam(teams.home),na=normTeam(teams.away),day=String(ticket.date||'').slice(0,10);
        const result=(feed?.results||[]).find(x=>String(x.date||'').slice(0,10)===day&&normTeam(x.home)===nh&&normTeam(x.away)===na);
        let score=result&&result.homeGoals!==null&&result.homeGoals!==undefined&&result.awayGoals!==null&&result.awayGoals!==undefined?{home:Number(result.homeGoals),away:Number(result.awayGoals)}:null;
        const fx=(apiMatches[day]||[]).find(x=>(ticket.fixtureId&&String(x.fixture?.id)===String(ticket.fixtureId))||(normTeam(x.teams?.home?.name)===nh&&normTeam(x.teams?.away?.name)===na));
        if(fx&&['FT','AET','PEN'].includes(fx.fixture?.status?.short))score={home:Number(fx.goals?.home),away:Number(fx.goals?.away)};
        if(score&&Number.isFinite(score.home)&&Number.isFinite(score.away)){const outcome=settleScore(ticket.market,ticket.selection,score.home,score.away,teams.home,teams.away);
          if(outcome===true||outcome===false||outcome==='void'){const status=outcome==='void'?'void':outcome?'won':'lost';updated=updated.map(x=>x.id===ticket.id?{...x,status,verifiedAt:new Date().toISOString(),verifiedScore:score.home+'-'+score.away}:x);settled++;}else unresolved++;
        }else unresolved++;
      }
      setTickets(updated);await AsyncStorage.setItem('aihub.tickets.v1',JSON.stringify(updated));
      const newHistory=updated.filter(x=>x.verifiedAt&&!history.some(h=>h.id===x.id&&h.verifiedAt===x.verifiedAt));if(newHistory.length){const h=[...newHistory,...history];setHistory(h);await AsyncStorage.setItem('aihub.history.v1',JSON.stringify(h));}
      Alert.alert('Verificare terminată','Verificate: '+checked+'\nActualizate: '+settled+'\nNeconfirmate: '+unresolved+(apiKey?'\nSursă: API-Football + feed':'\nConfigurează API-Football pentru verificări suplimentare. Nu s-au inventat rezultate.'));
    }finally{setBusy(false);}
  };
  const setResult = async (id,status) => {
    const updated=tickets.map(x=>x.id===id?{...x,status}:x);
    setTickets(updated); await AsyncStorage.setItem('aihub.tickets.v1',JSON.stringify(updated));
    const h=[{date:new Date().toISOString(),...updated.find(x=>x.id===id)},...history];
    setHistory(h); await AsyncStorage.setItem('aihub.history.v1',JSON.stringify(h));
  };
  const clearTickets = () => Alert.alert('Șterge biletele?','Acțiunea șterge selecțiile salvate pe telefon.',[
    {text:'Anulează',style:'cancel'},{text:'Șterge',style:'destructive',onPress:async()=>{setTickets([]);await AsyncStorage.removeItem('aihub.tickets.v1');}}
  ]);

  const header = <View style={s.top}>
    <View><Text style={s.brand}>AI HUB <Text style={{color:C.cyan}}>FOTBAL</Text></Text><Text style={s.subbrand}>ANALIZĂ · DATE · PROBABILITĂȚI</Text></View>
    <Tag color={feed?'#45D6A0':C.yellow}>{feed?'DATE ÎNCĂRCATE':'DATE ÎN AȘTEPTARE'}</Tag>
  </View>;

  return <SafeAreaView style={s.safe}>
    <StatusBar barStyle="light-content" backgroundColor={C.bg}/>
    {header}
    <View style={s.tabs}>{TABS.map(([id,label])=><TouchableOpacity key={id} onPress={()=>setTab(id)} style={[s.tab,tab===id&&s.tabActive]}><Text style={[s.tabText,tab===id&&{color:C.cyan}]}>{label}</Text></TouchableOpacity>)}</View>
    <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.cyan} onRefresh={()=>{setRefreshing(true);loadFeed();}}/>}>
      {tab==='home'&&<>
        <Panel style={s.hero}><Tag color={C.green}>CENTRU DE ANALIZĂ</Tag><Text style={s.heroTitle}>Fotbalul, explicat prin date.</Text><Text style={s.muted}>Meciuri reale, cote preluate din surse conectate și informații marcate clar după sursă. Fără cote inventate și fără promisiuni de câștig.</Text></Panel>
        <View style={s.stats}>
          <Panel style={s.stat}><Text style={s.statValue}>{todays.length}</Text><Text style={s.muted}>Meciuri azi</Text></Panel>
          <Panel style={s.stat}><Text style={s.statValue}>{nextDays.length}</Text><Text style={s.muted}>În următoarele 7 zile</Text></Panel>
          <Panel style={s.stat}><Text style={s.statValue}>{Math.max(Array.isArray(feed?.odds)?feed.odds.length:0,Number(feed?.sources?.TheRundown?.odds)||0,odds.length)}</Text><Text style={s.muted}>Cote preluate</Text></Panel>
        </View>
        <Heading right={<Button title="Vezi toate ›" kind="ghost" small onPress={()=>setTab('matches')}/>}>Meciuri de astăzi</Heading>
        {todays.slice(0,6).map((m,i)=><MatchCard key={m.fixtureId||i} match={m} onPress={()=>loadOdds(m)}/>)}
        {!todays.length&&<Panel><Text style={s.muted}>Nu există meciuri pentru astăzi în feed-ul disponibil.</Text></Panel>}
        <Heading>Surse și transparență</Heading>
        <Panel><Text style={s.body}>Feed public: {feed?.sources?.['Open Matchday']?.fixtures ?? 0} meciuri. TheRundown: {feed?.sources?.TheRundown?.enabled?'activat în colector':'neconfigurat în colector'} · {feed?.sources?.TheRundown?.odds ?? 0} cote. API-Football: {feed?.sources?.['API-Football']?.enabled?'activat în colector':'neconfigurat în colector'}.</Text><Text style={s.muted}>Actualizat: {feed?.generatedAt ? new Date(feed.generatedAt).toLocaleString('ro-RO') : '—'}</Text></Panel>
      </>}
      {tab==='matches'&&<>
        <Heading>Meciuri · astăzi + 7 zile</Heading>
        <TextInput value={search} onChangeText={setSearch} placeholder="Caută echipă sau competiție…" placeholderTextColor={C.muted} style={s.input}/>
        <Text style={s.muted}>Atinge un meci pentru analiză și verificarea cotelor disponibile.</Text>
        {filtered.map((m,i)=><MatchCard key={m.fixtureId||i} match={m} onPress={()=>loadOdds(m)} selected={selected===m}/>)}
        {!filtered.length&&<Panel><Text style={s.muted}>Nu există rezultate pentru căutarea introdusă.</Text></Panel>}
      </>}
      {tab==='analysis'&&<>
        <Heading>Analiză meci</Heading>
        {selected?<Panel>
          <Tag color={C.cyan}>{selected.competition||'Competiție'}</Tag>
          <Text style={s.heroTitle}>{selected.home} – {selected.away}</Text>
          <Text style={s.muted}>{dateText(selected.date)} · {selected.time||'ora TBA'}</Text>
          <View style={s.separator}/>
          <Text style={s.sectionLabel}>PIEȚE ȘI COTE REALE</Text>
          <Text style={s.body}>{oddsStatus}</Text>
          {odds.slice(0,100).map((o,i)=><View key={i} style={s.oddRow}>
            <View style={{flex:1}}><Text style={s.body}>{o.market}</Text><Text style={s.muted}>{o.selection} · {o.book}</Text></View>
            <Text style={s.odd}>{o.odd??'—'}</Text>
            {o.odd&&<Button title="+" small kind="secondary" onPress={()=>addManualPick(o)}/>}
          </View>)}
          <Text style={s.muted}>Număr piețe/variante returnate: {odds.length}. Ținta de analiză este minimum 40 de piețe, dar aplicația nu inventează piețe când furnizorul nu le oferă.</Text>
        </Panel>:<Panel><Text style={s.body}>Selectează un meci din fila Meciuri. Aplicația va cere cotele furnizorului conectat, dacă există ID și acoperire.</Text></Panel>}
      </>}
      {tab==='princess'&&<>
        <Panel style={s.hero}><Tag color={princessActive?C.green:C.cyan}>ASISTENT VOCAL GEMINI</Tag><Text style={s.heroTitle}>Vorbește cu Prințesa</Text><Text style={s.muted}>Conversație în română, fără să tastezi fiecare întrebare. Activează microfonul o singură dată; Prințesa ascultă, răspunde cu voce și reia ascultarea.</Text></Panel>
        <Panel>
          <View style={{alignItems:'center',paddingVertical:8}}>
            <View style={[s.princessOrb,{backgroundColor:princessActive?'#125B55':'#17344A',borderColor:princessActive?C.green:C.cyan}]}><Text style={{fontSize:34}}>🎙️</Text></View>
            <Text style={{color:princessActive?C.green:C.muted,fontWeight:'900',marginTop:10}}>{princessActive?(princessListening?'ASCULTĂ':'PRINȚESA ESTE ACTIVĂ'):'PRINȚESA ESTE OPRIT'}</Text>
            <Button title={princessActive?'OPREȘTE PRINȚESA':'ACTIVEAZĂ CONVERSAȚIA VOCALĂ'} onPress={togglePrințesa}/>
            <Text style={[s.muted,{textAlign:'center',marginTop:10}]}>{princessStatus}</Text>
          </View>
        </Panel>
        <Heading>Conversație</Heading>
        {princessMessages.slice(-20).map((m,i)=><Panel key={'princess-'+i} style={{borderColor:m.role==='user'?C.blue:C.line,backgroundColor:m.role==='user'?'#10263D':C.panel}}><Text style={{fontSize:10,fontWeight:'900',color:m.role==='user'?C.blue:C.cyan}}>{m.role==='user'?'TU':'PRINȚESA'}</Text><Text style={s.body}>{m.text}</Text></Panel>)}
        {princessBusy&&<Text style={s.muted}>Prințesa pregătește răspunsul…</Text>}
        <Button title="Oprește vocea Prințesei" kind="secondary" onPress={()=>Speech.stop()}/>
      </>}
      {tab==='tickets'&&<>
        <Heading>Bilet automat · TheRundown</Heading>
        {feed?.ticket?.selections?.length ? <Panel>
          <Tag color={C.green}>BILET GENERAT DIN COTE REALE</Tag>
          <Text style={s.body}>Selecții: {feed.ticket.selections.length} · cotă totală estimată: {feed.ticket.selections.reduce((v,x)=>v*Number(x.odds||1),1).toFixed(2)}</Text>
          <Text style={s.muted}>Probabilitate comună estimată: {feed.ticket.estimatedJointProbability ? (feed.ticket.estimatedJointProbability*100).toFixed(1)+'%' : '—'} · nu reprezintă garanție.</Text>
          {feed.ticket.selections.map((x,i)=><View key={'auto-'+i} style={{paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line}}>
            <Text style={s.body}>{x.home} – {x.away}</Text>
            <Text style={s.muted}>{x.competition||'Fotbal'} · {x.market} · {x.selection} · cotă {Number(x.odds).toFixed(2)}</Text>
            <Text style={s.muted}>{x.bookmaker ? 'Sursă TheRundown · afiliat '+x.bookmaker : 'Sursă verificată'} · probabilitate estimată {((x.estimatedProbability||0)*100).toFixed(1)}%</Text>
          </View>)}
        </Panel> : <Panel><Text style={s.muted}>Robotul nu a găsit încă suficiente selecții verificate în intervalul 1,10–1,50. Nu afișăm cote inventate. {feed?.ticket?.status==='insufficient_verified_selections'?'Mai sunt necesare selecții eligibile.':''}</Text></Panel>}
        <Heading>Bilete manuale <Button title="Șterge" kind="ghost" small onPress={clearTickets}/></Heading>
        <View style={s.row}><Button title={busy?'Se verifică…':'VERIFICĂ BILETELE SALVATE'} onPress={verifyTickets} disabled={busy||!tickets.some(x=>x.status==='pending')}/></View>
        <Panel><Text style={s.body}>Selecțiile adăugate manual din cotele reale rămân separate de biletul automat.</Text><Text style={s.muted}>Selecții manuale salvate: {tickets.length}</Text></Panel>
        {tickets.map((x)=><Panel key={x.id}>
          <Text style={s.body}>{x.match}</Text><Text style={s.muted}>{x.market} · {x.selection} · cotă {x.odd??'—'}</Text>{x.verifiedScore&&<Text style={s.muted}>Scor verificat: {x.verifiedScore}</Text>}
          <View style={s.row}><Tag color={x.status==='won'?C.green:x.status==='lost'?C.red:x.status==='void'?C.muted:C.yellow}>{x.status==='won'?'CÂȘTIGAT':x.status==='lost'?'PIERDUT':x.status==='void'?'ANULAT':'ÎN AȘTEPTARE'}</Tag>
            <Button title="Câștigat" small kind="secondary" onPress={()=>setResult(x.id,'won')}/><Button title="Pierdut" small kind="secondary" onPress={()=>setResult(x.id,'lost')}/><Button title="Void" small kind="ghost" onPress={()=>setResult(x.id,'void')}/></View>
        </Panel>)}
        {!tickets.length&&<Panel><Text style={s.muted}>Nu ai adăugat încă selecții manuale. Deschide un meci și alege o cotă disponibilă.</Text></Panel>}
      </>}
      {tab==='history'&&<>
        <Heading>Istoric și performanță</Heading>
        <Panel><Text style={s.statValue}>{history.length}</Text><Text style={s.muted}>Rezultate înregistrate manual</Text><Text style={s.body}>Istoricul păstrează rezultatele pe care le marchezi. Nu pretinde că AI-ul a învățat sau s-a optimizat automat din date neverificate.</Text></Panel>
        {history.slice(0,50).map((x,i)=><Panel key={i}><Text style={s.body}>{x.match||'Selecție'}</Text><Text style={s.muted}>{x.market} · {x.selection} · {x.status}</Text></Panel>)}
      </>}
      {tab==='settings'&&<>
        <Heading>Conectare furnizori</Heading>
        <Panel>
          <Tag color={apiKey?C.green:C.yellow}>API-FOOTBALL</Tag>
          <Text style={s.body}>Introdu cheia API-Football aici. Aplicația o salvează local pe telefon și o folosește direct pentru testarea conexiunii și solicitarea cotelor. Nu o trimite în conversație.</Text>
          <TextInput value={keyDraft} onChangeText={setKeyDraft} placeholder="API-Football key" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input}/>
          <View style={s.row}><Button title="Salvează cheia" onPress={saveKey}/><Button title="Testează API" kind="secondary" onPress={testApi} disabled={busy}/></View>
          <Text style={s.body}>{apiStatus}</Text>
          <Button title="Șterge cheia de pe telefon" kind="ghost" onPress={()=>{setKeyDraft('');saveKey();}}/>
        </Panel>
        <Panel>
          <Tag color={C.cyan}>PRINȚESA · GOOGLE GEMINI</Tag>
          <Text style={s.body}>Cheia Gemini este separată de API-Football și se păstrează local pe telefon. Nu o publica în GitHub.</Text>
          <TextInput value={geminiDraft} onChangeText={setGeminiDraft} placeholder="Cheie Google Gemini API" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input}/>
          <View style={s.row}><Button title="Salvează cheia Gemini" onPress={saveGeminiKey}/><Button title={geminiTestBusy?"Se testează…":"Testează Gemini"} kind="secondary" onPress={testGemini} disabled={princessBusy||geminiTestBusy}/></View>
          <Text style={s.muted}>{geminiTestStatus}</Text>
          <Text style={s.muted}>{geminiKey?'Cheia Gemini este salvată local.':'Cheia Gemini nu este configurată.'}</Text>
        </Panel>
        <Panel><Tag color={C.purple}>THE RUNDOWN</Tag><Text style={s.body}>Cotele TheRundown colectate sunt citite din feed și asociate meciului prin ID-ul evenimentului sau prin echipe și dată. API-Football este sursa suplimentară dacă introduci cheia personală.</Text></Panel>
        <Panel><Tag color={C.blue}>DATE PUBLICE</Tag><Text style={s.body}>Meciurile din feed-ul public sunt orientative și pot avea întârzieri. Pentru cote live este necesar un furnizor API cu plan și endpoint-uri care permit accesul.</Text><Text style={s.muted}>Stocarea cheii pe dispozitiv este locală; nu este un seif hardware și nu trebuie partajată.</Text></Panel>
      </>}
      <View style={{height:24}}/>
    </ScrollView>
    {busy&&<View style={s.loading}><ActivityIndicator color={C.cyan}/><Text style={s.muted}>Se încarcă…</Text></View>}
    <View style={s.footer}><Text style={s.footerText}>AI HUB FOTBAL · Datele și cotele pot fi incomplete. Pariurile implică risc.</Text></View>
  </SafeAreaView>;
}

const s=StyleSheet.create({
  safe:{flex:1,backgroundColor:C.bg},top:{paddingHorizontal:18,paddingTop:12,paddingBottom:14,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  brand:{fontSize:24,fontWeight:'900',letterSpacing:1,color:C.text},subbrand:{fontSize:9,color:C.muted,letterSpacing:1.6,marginTop:3},
  tabs:{flexDirection:'row',flexWrap:'wrap',paddingHorizontal:10,paddingBottom:8,borderBottomWidth:1,borderColor:C.line},
  tab:{paddingVertical:9,paddingHorizontal:9,marginRight:3,borderRadius:10},tabActive:{backgroundColor:'#123044'},tabText:{fontSize:11,fontWeight:'800',color:C.muted},
  scroll:{flex:1},content:{padding:15,paddingBottom:25},panel:{backgroundColor:C.panel,borderWidth:1,borderColor:C.line,borderRadius:16,padding:15,marginBottom:12},
  hero:{padding:19,backgroundColor:'#10283A'},heroTitle:{fontSize:21,fontWeight:'900',color:C.text,marginTop:9,marginBottom:6},
  muted:{fontSize:12,color:C.muted,lineHeight:18},body:{fontSize:13,color:C.text,lineHeight:20,marginTop:7},h2:{fontSize:17,fontWeight:'900',color:C.text},
  heading:{marginTop:12,marginBottom:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},stats:{flexDirection:'row',gap:8,marginVertical:13},
  stat:{flex:1,padding:12,alignItems:'center'},statValue:{fontSize:24,fontWeight:'900',color:C.cyan},tag:{alignSelf:'flex-start',paddingHorizontal:9,paddingVertical:5,borderRadius:20,borderWidth:1},
  button:{backgroundColor:'#167B83',paddingHorizontal:13,paddingVertical:10,borderRadius:10,alignItems:'center',justifyContent:'center',marginTop:8},
  buttonSecondary:{backgroundColor:C.panel2,borderWidth:1,borderColor:C.line},buttonGhost:{backgroundColor:'transparent',paddingHorizontal:7},
  buttonSmall:{paddingHorizontal:9,paddingVertical:7,marginTop:0},buttonText:{color:'#FFFFFF',fontSize:12,fontWeight:'900'},
  matchCard:{backgroundColor:C.panel,borderWidth:1,borderColor:C.line,borderRadius:15,padding:14,marginBottom:10},
  matchMeta:{flexDirection:'row',justifyContent:'space-between',marginBottom:9},comp:{fontSize:10,color:C.cyan,fontWeight:'800',maxWidth:'55%'},
  team:{fontSize:17,fontWeight:'900',color:C.text},vs:{fontSize:9,color:C.muted,marginVertical:3,fontWeight:'800'},
  matchBottom:{flexDirection:'row',justifyContent:'space-between',marginTop:10,paddingTop:9,borderTopWidth:1,borderColor:C.line},
  princessOrb:{width:94,height:94,borderRadius:47,borderWidth:2,alignItems:'center',justifyContent:'center'},
  input:{backgroundColor:C.panel2,borderWidth:1,borderColor:C.line,borderRadius:11,padding:12,color:C.text,marginVertical:10,fontSize:14},
  separator:{height:1,backgroundColor:C.line,marginVertical:13},sectionLabel:{color:C.cyan,fontSize:10,fontWeight:'900',letterSpacing:1},
  oddRow:{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:10,borderBottomWidth:1,borderColor:C.line},odd:{color:C.green,fontWeight:'900',fontSize:16,minWidth:42,textAlign:'right'},
  row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:7,marginTop:9},loading:{position:'absolute',top:80,right:15,backgroundColor:C.panel,padding:10,borderRadius:10,flexDirection:'row',gap:8,alignItems:'center'},
  footer:{paddingVertical:7,paddingHorizontal:12,borderTopWidth:1,borderColor:C.line},footerText:{fontSize:9,color:C.muted,textAlign:'center'}
});
