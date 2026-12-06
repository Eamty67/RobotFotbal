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
  ['home','Prezentare'],['matches','Meciuri'],['analysis','Analiză'],['matei','Prințesa'],['tickets','Bilete'],['history','Istoric'],['settings','Setări']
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
const unique = xs => [...new Map(xs.map(x => [String(x.fixtureId || [x.date,x.home,x.away].join('|')),x])).values()];
const normalizeTeam = v => clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const evaluateTicketResult = (ticket, fixture) => {
  const status=String(fixture?.fixture?.status?.short||'').toUpperCase();
  if(['CANC','ABD','AWD','WO'].includes(status)) return 'void';
  if(!['FT','AET','PEN'].includes(status)) return 'pending';
  const home=Number(fixture?.goals?.home), away=Number(fixture?.goals?.away);
  if(!Number.isFinite(home)||!Number.isFinite(away)) return 'pending';
  const market=clean(ticket.market).toLowerCase();
  const selection=clean(ticket.selection).toLowerCase();
  const combined=market+' '+selection;
  const yes=['yes','da','true'].includes(selection), no=['no','nu','false'].includes(selection);
  let won=null;
  if(/both teams to score|both teams score|ambele echipe marcheaza|gg|btts/.test(combined)){
    const scored=home>0&&away>0;
    if(yes) won=scored; else if(no) won=!scored;
  } else if(/over|under|total goals|goluri totale|peste|sub/.test(combined)){
    const lineMatch=combined.match(/(?:over|under|peste|sub)\s*([0-9]+(?:[.,][0-9]+)?)/);
    const line=lineMatch?Number(lineMatch[1].replace(',','.')):NaN;
    const over=/over|peste/.test(selection), under=/under|sub/.test(selection);
    if(Number.isFinite(line)&&(over||under)){
      const total=home+away;
      won=over?total>line:total<line;
      if(total===line) return 'void';
    }
  } else if(/double chance|sansa dubla|șansă dublă/.test(market)){
    const draw=home===away, homeWin=home>away, awayWin=away>home;
    if(/1x|home or draw|gazde sau egal/.test(selection)) won=homeWin||draw;
    else if(/x2|away or draw|oaspeti sau egal/.test(selection)) won=awayWin||draw;
    else if(/12|home or away|gazde sau oaspeti/.test(selection)) won=homeWin||awayWin;
  } else if(/match winner|match result|full.?time result|1x2|winner/.test(market)){
    if(/draw|egal/.test(selection)) won=home===away;
    else if(/home|gazde/.test(selection)||normalizeTeam(selection)===normalizeTeam(ticket.home)) won=home>away;
    else if(/away|oaspeti/.test(selection)||normalizeTeam(selection)===normalizeTeam(ticket.away)) won=away>home;
  }
  return won===null?'pending':won?'won':'lost';
};

const enrichOddsProbabilities = rows => {
  const groups = new Map();
  rows.forEach((row,index) => {
    const market = clean(row.market).toLowerCase();
    const selection = clean(row.selection).toLowerCase();
    const line = (market+' '+selection).match(/([0-9]+(?:[.,][0-9]+)?)/)?.[1] || '';
    const key = [row.source||'',row.book||'',market,line].join('|');
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(index);
  });
  const result = rows.map(row => ({...row,marketProbability:null,probabilityBasis:'implied'}));
  groups.forEach(indices => {
    const inverse = indices.map(i => 1/Number(rows[i].odd)).filter(Number.isFinite);
    const total = inverse.reduce((a,b)=>a+b,0);
    indices.forEach((index,j) => {
      const raw = 1/Number(rows[index].odd);
      if(indices.length>=2 && total>0){
        result[index].marketProbability=raw/total;
        result[index].probabilityBasis='no-vig';
      } else {
        result[index].marketProbability=raw;
        result[index].probabilityBasis='with-margin';
      }
    });
  });
  return result;
};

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
  const [rundownKey,setRundownKey] = useState('');
  const [rundownDraft,setRundownDraft] = useState('');
  const [rundownBusy,setRundownBusy] = useState(false);
  const [rundownStatus,setRundownStatus] = useState('Cheia TheRundown nu este configurată.');
  const [busy,setBusy] = useState(false);
  const [refreshing,setRefreshing] = useState(false);
  const [selected,setSelected] = useState(null);
  const [odds,setOdds] = useState([]);
  const [oddsStatus,setOddsStatus] = useState('Selectează un meci pentru a verifica piețele disponibile.');
  const [search,setSearch] = useState('');
  const [manualHome,setManualHome] = useState('');
  const [manualAway,setManualAway] = useState('');
  const [manualDate,setManualDate] = useState(todayISO());
  const [manualLookupBusy,setManualLookupBusy] = useState(false);
  const [manualStatus,setManualStatus] = useState('Introdu echipele și data pentru a căuta meciul și cotele.');
  const [tickets,setTickets] = useState([]);
  const [history,setHistory] = useState([]);
  const [ticketVerifyBusy,setTicketVerifyBusy] = useState(false);
  const [ticketVerifyStatus,setTicketVerifyStatus] = useState('Verificarea automată folosește rezultatele API-Football.');
  const requestId = useRef(0);
  const [geminiKey,setGeminiKey] = useState('');
  const [geminiDraft,setGeminiDraft] = useState('');
  const [geminiTestBusy,setGeminiTestBusy] = useState(false);
  const [geminiTestStatus,setGeminiTestStatus] = useState('Gemini este păstrat ca variantă veche.');
  const [groqKey,setGroqKey] = useState('');
  const [groqDraft,setGroqDraft] = useState('');
  const [groqTestBusy,setGroqTestBusy] = useState(false);
  const [groqTestStatus,setGroqTestStatus] = useState('Adaugă cheia Groq și testează conexiunea.');
  const [mateiMessages,setMateiMessages] = useState([{role:'model',text:'Salut! Sunt Prințesa. Activează conversația vocală și vorbește cu mine în română.'}]);
  const [mateiListening,setMateiListening] = useState(false);
  const [mateiBusy,setMateiBusy] = useState(false);
  const [mateiActive,setMateiActive] = useState(false);
  const [mateiStatus,setMateiStatus] = useState('Introdu cheia Groq în Setări, apoi activează conversația vocală.');
  const mateiActiveRef = useRef(false);
  const mateiBusyRef = useRef(false);
  const mateiRestartRef = useRef(null);
  const mateiHistoryRef = useRef([]);
  const mateiSpeechRunRef = useRef(0);

  useSpeechRecognitionEvent('start',()=>{setMateiListening(true);setMateiStatus('Te ascult…');});
  useSpeechRecognitionEvent('end',()=>{
    setMateiListening(false);
    if(mateiActiveRef.current && !mateiBusyRef.current){
      clearTimeout(mateiRestartRef.current);
      mateiRestartRef.current=setTimeout(()=>startMateiRecognition(),650);
    }
  });
  useSpeechRecognitionEvent('result',event=>{
    const result=event.results?.[0]?.transcript?.trim();
    if(result && event.isFinal && !mateiBusyRef.current) askMatei(result);
  });
  useSpeechRecognitionEvent('error',event=>{
    setMateiListening(false);
    if(event.error==='no-speech' || event.error==='speech-timeout'){
      if(mateiActiveRef.current && !mateiBusyRef.current){clearTimeout(mateiRestartRef.current);mateiRestartRef.current=setTimeout(()=>startMateiRecognition(),700);}
    } else {
      setMateiStatus('Microfon: '+(event.message||event.error||'eroare necunoscută'));
    }
  });

  const loadFeed = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch(FEED_URL,{headers:{'Cache-Control':'no-cache'}});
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
        const [key,savedTickets,savedHistory,savedGeminiKey,savedGroqKey,savedRundownKey] = await Promise.all([
          AsyncStorage.getItem(KEY_STORE),AsyncStorage.getItem('aihub.tickets.v1'),AsyncStorage.getItem('aihub.history.v1'),AsyncStorage.getItem('aihub.gemini.key.v1'),AsyncStorage.getItem('aihub.groq.key.v1'),AsyncStorage.getItem('aihub.therundown.key.v1')
        ]);
        if (!alive) return;
        if (key) { setApiKey(key); setKeyDraft(key); setApiStatus('Cheie salvată pe acest telefon'); }
        if (savedTickets) setTickets(JSON.parse(savedTickets));
        if (savedHistory) setHistory(JSON.parse(savedHistory));
        if (savedGeminiKey) {setGeminiKey(savedGeminiKey);setGeminiDraft(savedGeminiKey);}
        if (savedGroqKey) {setGroqKey(savedGroqKey);setGroqDraft(savedGroqKey);setMateiStatus('Groq este configurat. Activează conversația vocală.');}
        if (savedRundownKey) {setRundownKey(savedRundownKey);setRundownDraft(savedRundownKey);setRundownStatus('Cheia TheRundown este salvată local.');}
      } catch (_) {}
      if (alive) loadFeed();
    })();
    return () => { alive=false; };
  },[loadFeed]);

  const today = todayISO();
  const todays = useMemo(()=>fixtures.filter(x=>x.date===today),[fixtures,today]);
  const nextDays = useMemo(()=>{const end=new Date(today+'T12:00:00');end.setDate(end.getDate()+7);const endISO=end.getFullYear()+'-'+String(end.getMonth()+1).padStart(2,'0')+'-'+String(end.getDate()).padStart(2,'0');return fixtures.filter(x=>x.date>=today&&x.date<=endISO);},[fixtures,today]);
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

  const saveRundownKey = async () => {
    const value=rundownDraft.trim().replace(/^Bearer\s+/i,'').replace(/^['"]|['"]$/g,'').trim();
    if(!value){
      await AsyncStorage.removeItem('aihub.therundown.key.v1');
      setRundownKey('');setRundownStatus('Cheia TheRundown a fost ștearsă de pe acest telefon.');
      return;
    }
    await AsyncStorage.setItem('aihub.therundown.key.v1',value);
    setRundownKey(value);setRundownStatus('Cheia TheRundown este salvată local. Testează conexiunea.');
    Alert.alert('Salvat','Cheia TheRundown este stocată numai pe acest telefon.');
  };
  const testRundown = async () => {
    const key=(rundownDraft||rundownKey).trim();
    if(!key){setRundownStatus('Introdu cheia TheRundown înainte de test.');return;}
    setRundownBusy(true);setRundownStatus('Se verifică autentificarea TheRundown…');
    try{
      const response=await fetch('https://therundown.io/api/v2/sports/dates?'+new URLSearchParams({sport_ids:'11,12,13,14,15,16,33',format:'epoch',exclude_canceled:'true'}),{headers:{'X-TheRundown-Key':key}});
      const data=await response.json();
      if(!response.ok) throw new Error('HTTP '+response.status+' '+JSON.stringify(data).slice(0,250));
      await AsyncStorage.setItem('aihub.therundown.key.v1',key);
      setRundownKey(key);setRundownDraft(key);
      const sports=Object.keys(data||{}).length;
      setRundownStatus('Conectat la TheRundown. Calendar primit pentru '+sports+' competiții. Cotele disponibile depind de plan și de meci.');
    }catch(error){setRundownStatus('Test TheRundown eșuat: '+String(error.message||error));}
    finally{setRundownBusy(false);}
  };

  const saveGeminiKey = async () => {
    const value=geminiDraft.trim().replace(/^Bearer\s+/i,'').replace(/^['\"]|['\"]$/g,'').trim();
    if(!value){await AsyncStorage.removeItem('aihub.gemini.key.v1');setGeminiKey('');setMateiStatus('Cheia Gemini a fost ștearsă.');return;}
    await AsyncStorage.setItem('aihub.gemini.key.v1',value);setGeminiKey(value);setMateiStatus('Cheia Gemini salvată pe telefon. Apasă TESTEAZĂ GEMINI.');
    Alert.alert('Salvat','Cheia Gemini a fost salvată local pe acest telefon.');
  };
  const saveGroqKey = async () => {
    const value=groqDraft.trim().replace(/^Bearer\s+/i,'').replace(/^['"]|['"]$/g,'').trim();
    if(!value){await AsyncStorage.removeItem('aihub.groq.key.v1');setGroqKey('');setMateiStatus('Cheia Groq a fost ștearsă.');return;}
    await AsyncStorage.setItem('aihub.groq.key.v1',value);setGroqKey(value);setMateiStatus('Cheia Groq a fost salvată local. Apasă TESTEAZĂ GROQ.');
    Alert.alert('Salvat','Cheia Groq a fost salvată local pe acest telefon.');
  };
  const askMatei = async raw => {
    const question=clean(raw);
    if(!question || mateiBusyRef.current)return;
    if(!groqKey){setMateiStatus('Lipsește cheia Groq. Adaug-o în Setări.');return;}
    mateiBusyRef.current=true;setMateiBusy(true);setMateiStatus('Prințesa caută și pregătește răspunsul…');
    try{ExpoSpeechRecognitionModule.stop();}catch(_){}
    try{
      const systemMessage={role:'system',content:'Ești Prințesa, asistenta vocală personală a utilizatorului. Vorbești exclusiv în română, natural, direct și relevant pentru întrebarea exactă. Nu schimba subiectul și nu răspunde cu text fără legătură. Pentru analiza unui meci: identifică întâi meciul cerut, verifică online prin browser_search forma recentă, poziția în clasament, ultimele rezultate, absențele disponibile, confruntările directe și cotele reale dacă sunt publicate; apoi oferă o analiză clară, argumentată și o concluzie prudentă. Dacă lipsește numele meciului sau datele nu pot fi verificate, cere o singură clarificare sau spune exact ce nu ai putut verifica; nu inventa. Răspunsurile sunt pentru voce: folosește numai propoziții normale, fără Markdown, fără liste, fără tabele, fără bare verticale, fără cratime decorative, fără marcaje de citare și fără adrese web. Nu rosti simboluri sau formatare. Răspunde întâi la cerere, apoi explică pe scurt.'};
      const recentHistory=mateiHistoryRef.current.slice(-12);
      const messages=[systemMessage,...recentHistory,{role:'user',content:question}];
      const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
        method:'POST',
        headers:{'Content-Type':'application/json','Authorization':'Bearer '+groqKey.trim()},
        body:JSON.stringify({model:'openai/gpt-oss-20b',messages,tools:[{type:'browser_search'}],tool_choice:'auto',temperature:1,max_completion_tokens:1200,reasoning_effort:'low',stream:false})
      });
      const data=await response.json();
      if(!response.ok)throw new Error(data.error?.message||('Eroare Groq HTTP '+response.status));
      const answer=String(data.choices?.[0]?.message?.content||'').trim();
      if(!answer)throw new Error('Groq nu a returnat un răspuns text. Verifică limita API sau modelul disponibil.');
      mateiHistoryRef.current=[...recentHistory,{role:'user',content:question},{role:'assistant',content:answer}].slice(-14);
      setMateiStatus('Răspuns primit de la Groq. Îți răspund vocal…');
      const spokenAnswer=answer.replace(/```[\s\S]*?```/g,' ').replace(/https?:\/\/\S+/g,' ').replace(/\[[0-9]+\]/g,' ').replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/gm,' ').replace(/^\s{0,3}#{1,6}\s*/gm,'').replace(/^\s*[-*+]\s+/gm,'').replace(/^\s*\d+[.)]\s+/gm,'').replace(/\|/g,', ').replace(/[>*_`~]/g,'').replace(/\s*[-–—]{2,}\s*/g,' ').replace(/\s{2,}/g,' ').replace(/\s+([,.;:!?])/g,'$1').trim();
      Speech.stop();
      const speechRun=++mateiSpeechRunRef.current;let speechFinished=false;
      const finishMateiSpeech=()=>{if(speechFinished||speechRun!==mateiSpeechRunRef.current)return;speechFinished=true;mateiBusyRef.current=false;setMateiBusy(false);if(mateiActiveRef.current){clearTimeout(mateiRestartRef.current);mateiRestartRef.current=setTimeout(()=>startMateiRecognition(),350);}else setMateiStatus('Răspuns terminat.');};
      try{
        const voices=await Speech.getAvailableVoicesAsync();
        const romanianVoices=(voices||[]).filter(v=>String(v.language||'').toLowerCase().startsWith('ro'));
        const femaleVoice=romanianVoices.find(v=>String(v.gender||'').toLowerCase()==='female')||romanianVoices.find(v=>/female|feminin|femeie|woman/i.test(String(v.name||'')+' '+String(v.identifier||'')));
        Speech.speak(spokenAnswer,{language:'ro-RO',...(femaleVoice?.identifier?{voice:femaleVoice.identifier}:{}),rate:0.93,pitch:1.12,onDone:finishMateiSpeech,onStopped:finishMateiSpeech,onError:finishMateiSpeech});
      }catch(_){Speech.speak(spokenAnswer,{language:'ro-RO',rate:0.93,pitch:1.12,onDone:finishMateiSpeech,onError:finishMateiSpeech});}
    }catch(e){
      const message=String(e.message||e);setMateiStatus('Eroare Groq: '+message);
      mateiBusyRef.current=false;setMateiBusy(false);if(mateiActiveRef.current)startMateiRecognition();
    }
  };
  const interruptMateiSpeech = () => {
    mateiSpeechRunRef.current++;
    try { Speech.stop(); } catch (_) {}
    mateiBusyRef.current=false;
    setMateiBusy(false);
    if(mateiActiveRef.current){
      setMateiStatus('Te ascult…');
      clearTimeout(mateiRestartRef.current);
      mateiRestartRef.current=setTimeout(()=>startMateiRecognition(),350);
    } else {
      setMateiStatus('Răspunsul vocal a fost oprit.');
    }
  };
  const startMateiRecognition = () => {
    if(!mateiActiveRef.current||mateiBusyRef.current)return;
    try{ExpoSpeechRecognitionModule.start({lang:'ro-RO',interimResults:true,continuous:true,maxAlternatives:1,addsPunctuation:true});}
    catch(e){setMateiStatus('Nu pot porni microfonul: '+e.message);}
  };
  const toggleMatei = async () => {
    if(mateiActiveRef.current){mateiActiveRef.current=false;setMateiActive(false);clearTimeout(mateiRestartRef.current);ExpoSpeechRecognitionModule.stop();Speech.stop();setMateiListening(false);setMateiStatus('Conversația vocală a fost oprită.');return;}
    if(!groqKey){setMateiStatus('Adaugă mai întâi cheia Groq în Setări.');setTab('settings');return;}
    try{
      const permission=await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if(!permission.granted){setMateiStatus('Permite accesul la microfon și recunoașterea vocală în Android.');return;}
      mateiActiveRef.current=true;setMateiActive(true);setMateiStatus('Prințesa este activă. Vorbește natural.');startMateiRecognition();
    }catch(e){mateiActiveRef.current=false;setMateiActive(false);setMateiStatus('Eroare microfon: '+e.message);}
  };
  const testGroq = async () => {
    const key=(groqDraft||groqKey).trim().replace(/^Bearer\s+/i,'').replace(/^['"]|['"]$/g,'').trim();
    if(!key){setGroqTestStatus('Introdu cheia Groq înainte de test.');Alert.alert('Lipsește cheia','Introdu cheia Groq în câmp.');return;}
    setGroqTestBusy(true);setGroqTestStatus('Se verifică cheia Groq și căutarea pe internet…');
    try{
      const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
        method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},
        body:JSON.stringify({model:'openai/gpt-oss-20b',messages:[{role:'system',content:'Răspunde în limba română, foarte scurt. Trebuie să folosești efectiv browser_search și să spui ce ai verificat online.'},{role:'user',content:'Folosește browser_search pentru a verifica data curentă și o informație recentă despre România. Spune pe scurt ce ai găsit.'}],tools:[{type:'browser_search'}],tool_choice:'required',max_completion_tokens:500,reasoning_effort:'low',stream:false})
      });
      const data=await response.json();if(!response.ok)throw new Error(data.error?.message||('Eroare HTTP '+response.status));
      const answer=String(data.choices?.[0]?.message?.content||'').trim();if(!answer)throw new Error('Groq nu a returnat răspunsul după căutarea web.');
      await AsyncStorage.setItem('aihub.groq.key.v1',key);setGroqKey(key);setGroqDraft(key);
      setGroqTestStatus('CONECTATĂ: '+answer);setMateiStatus('Groq este conectat. Activează conversația vocală.');
      Alert.alert('Groq conectat','Cheia este validă, iar testul cu browser_search a returnat un răspuns.');
    }catch(e){const message=String(e.message||e);setGroqTestStatus('TEST EȘUAT: '+message);Alert.alert('Conexiune Groq nereușită',message);}
    finally{setGroqTestBusy(false);}
  };
  const testGemini = async () => {
    const key=(geminiDraft||geminiKey).trim().replace(/^Bearer\s+/i,'').replace(/^['\"]|['\"]$/g,'').trim();
    if(!key){setGeminiTestStatus('Introdu cheia Gemini în câmp înainte de test.');Alert.alert('Lipsește cheia','Introdu cheia Gemini, apoi apasă Testează Gemini.');return;}
    setGeminiTestBusy(true);setGeminiTestStatus('Se verifică cheia și conexiunea Gemini…');
    try{
      const response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{
        method:'POST',
        headers:{'Content-Type':'application/json','x-goog-api-key':key},
        body:JSON.stringify({
          model:'gemini-3.5-flash-lite',
          input:'Folosește Google Search chiar acum pentru a verifica data curentă în România. Spune data găsită și confirmă că ai verificat online.',
          system_instruction:'Răspunde în limba română, foarte scurt. Pentru acest test trebuie să execuți efectiv Google Search, nu răspunde din memorie.',
          tools:[{type:'google_search'}],
          generation_config:{max_output_tokens:100}
        })
      });
      const data=await response.json();
      if(!response.ok)throw new Error(data.error?.message||('Eroare HTTP '+response.status));
      const searchWasUsed=(data.steps||[]).some(step=>step.type==='google_search_call');
      if(!searchWasUsed)throw new Error('Cheia Gemini este validă, dar Google Search nu a fost executat. Verifică accesul la Grounding cu Google Search pentru proiect.');
      const answer=String(data.output_text||(data.steps||[])
        .filter(step=>step.type==='model_output')
        .flatMap(step=>Array.isArray(step.content)?step.content:[])
        .filter(part=>part.type==='text'&&part.text)
        .map(part=>part.text).join('')||'').trim();
      if(!answer)throw new Error('Google Search a fost executat, dar Gemini nu a returnat un răspuns text.');
      await AsyncStorage.setItem('aihub.gemini.key.v1',key);
      setGeminiKey(key);setGeminiDraft(key);
      setGeminiTestStatus('CONEXIUNE REUȘITĂ: '+answer);
      setMateiStatus('Cheia Gemini este validă. Poți activa conversația vocală.');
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

  const fetchRundownOdds = async match => {
    if(!rundownKey) return [];
    const sports=[11,12,13,14,15,16,33];
    const headers={'X-TheRundown-Key':rundownKey};
    const norm=normalizeTeam;
    const all=[];
    const wantedHome=norm(match.home),wantedAway=norm(match.away);
    const league=clean(match.competition).toLowerCase();
    const preferred=league.includes('premier')?[11]:league.includes('ligue 1')?[12]:
      league.includes('bundesliga')?[13]:league.includes('la liga')?[14]:
      league.includes('serie a')?[15]:league.includes('champions')?[16]:
      league.includes('europa')?[33]:sports;
    for(const sportId of preferred){
      let marketIds=[];
      try{
        const catalogResponse=await fetch('https://therundown.io/api/v2/sports/'+sportId+'/markets/'+encodeURIComponent(match.date)+'?include_counts=1',{headers});
        if(!catalogResponse.ok) continue;
        const catalog=await catalogResponse.json();
        const definitions=Array.isArray(catalog)?catalog:(catalog.markets||catalog.response||[]);
        marketIds=definitions.map(item=>String(item.id||item.market_id||'')).filter(Boolean);
      }catch(_){continue;}
      if(!marketIds.length) marketIds=['1','3'];
      const chunks=[];
      for(let i=0;i<marketIds.length;i+=30) chunks.push(marketIds.slice(i,i+30));
      let foundEventId=null;
      for(const chunk of chunks){
        const params=new URLSearchParams({market_ids:chunk.join(','),affiliate_ids:'19,22,23',main_line:'true',hide_closed:'true'});
        const response=await fetch('https://therundown.io/api/v2/sports/'+sportId+'/events/'+encodeURIComponent(match.date)+'?'+params,{headers});
        if(!response.ok) continue;
        const payload=await response.json();
        for(const event of payload.events||[]){
          const teams=event.teams||[];
          let home=teams.find(t=>t.is_away===false),away=teams.find(t=>t.is_away===true);
          if(!home||!away){home=teams[1];away=teams[0];}
          if(!home||!away) continue;
          if(norm(home.name)===wantedHome && norm(away.name)===wantedAway){
            foundEventId=String(event.event_id||'');
            for(const market of event.markets||[]){
              const marketName=market.name||'Piață';
              for(const participant of market.participants||[]){
                const participantName=(participant.name||participant.participant_name||'').trim();
                for(const line of participant.lines||[{}]){
                  for(const [book,priceObj] of Object.entries(line.prices||{})){
                    const american=Number(priceObj?.price);
                    if(!Number.isFinite(american)||american===0) continue;
                    const decimal=american>0?1+american/100:1+100/Math.abs(american);
                    if(decimal<=1||decimal>100) continue;
                    const rawSelection=participantName+(line.value!=null?' '+line.value:'');
                    all.push({book:'TheRundown '+book,market:marketName,selection:rawSelection,odd:Number(decimal.toFixed(3)),source:'TheRundown'});
                  }
                }
              }
            }
          }
        }
      }
      if(foundEventId) break;
    }
    return all;
  };

  const loadOdds = async match => {
    setSelected(match); setOdds([]); setOddsStatus('Se caută cotele reale disponibile în feed…');
    const id=++requestId.current;
    const norm=v=>String(v||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const feedRows=(Array.isArray(feed?.odds)?feed.odds:[]).filter(o=>{
      if(match.eventId && o.eventId) return String(o.eventId)===String(match.eventId);
      return String(o.date||'').slice(0,10)===String(match.date||'').slice(0,10) &&
        norm(o.home)===norm(match.home) && norm(o.away)===norm(match.away);
    }).map(o=>({book:o.bookmaker||o.affiliate||'TheRundown',market:o.market||'Piață',selection:o.selection||'—',
      odd:Number(o.odds),source:o.source||'TheRundown'})).filter(o=>Number.isFinite(o.odd)&&o.odd>1);
    let rows=[...feedRows];
    let apiNote='';
    if(rundownKey){
      try{
        const rundownRows=await fetchRundownOdds(match);
        rows.push(...rundownRows);
        apiNote+=' TheRundown: '+rundownRows.length+' cote/variante preluate.';
      }catch(error){apiNote+=' TheRundown: '+String(error.message||error);}
    } else {
      apiNote+=' TheRundown nu este configurat în Setări.';
    }
    if(apiKey && match.fixtureId){
      try{
        const r=await fetch('https://v3.football.api-sports.io/odds?fixture='+encodeURIComponent(match.fixtureId),{headers:{'x-apisports-key':apiKey}});
        const j=await r.json();
        if(!r.ok || (j.errors && Object.keys(j.errors).length)) throw new Error(JSON.stringify(j.errors));
        (j.response||[]).forEach(item=>(item.bookmakers||[]).forEach(book=>(book.bets||[]).forEach(bet=>(bet.values||[]).forEach(v=>{
          const price=Number(v.odd);
          if(Number.isFinite(price)&&price>1) rows.push({book:book.name,market:bet.name,selection:v.value,odd:price,source:'API-Football'});
        }))));
      }catch(e){apiNote=' API-Football: '+e.message;}
    }
    if(id!==requestId.current) return;
    const uniqueRows=[...new Map(rows.map(o=>[[(o.source||''),(o.book||''),(o.market||''),(o.selection||''),o.odd].join('|'),o])).values()];
    const scoredRows=enrichOddsProbabilities(uniqueRows);
    setOdds(scoredRows);
    if(uniqueRows.length){
      const intervalCount=uniqueRows.filter(o=>/range|interval|goluri între|total goals range/i.test(String(o.market)+' '+String(o.selection))).length;
      setOddsStatus('Cote reale preluate: '+uniqueRows.length+'. Surse: '+[...new Set(uniqueRows.map(o=>o.source))].join(', ')+'.'+(intervalCount?' Intervalele de goluri găsite: '+intervalCount+'.':'')+apiNote);
    }else{
      setOddsStatus('Nu există cote publicate pentru acest meci în feed-ul disponibil.'+(match.eventId?' Evenimentul TheRundown a fost identificat, dar nu are prețuri returnate.':'')+(!apiKey?' Pentru API-Football este necesară cheia proprie, dar feed-ul TheRundown a fost verificat.':'')+apiNote);
    }
    setTab('analysis');
  };

  const lookupManualMatch = async () => {
    const home=clean(manualHome), away=clean(manualAway), date=clean(manualDate);
    if(!home || !away || !/^\d{4}-\d{2}-\d{2}$/.test(date)){
      setManualStatus('Completează echipa gazdă, echipa oaspete și data în format AAAA-LL-ZZ.');
      return;
    }
    setManualLookupBusy(true);
    setManualStatus('Caut meciul în program și verific cotele disponibile…');
    try{
      const nh=normalizeTeam(home), na=normalizeTeam(away);
      let found=fixtures.find(f=>f.date===date &&
        (normalizeTeam(f.home)===nh || normalizeTeam(f.home).includes(nh) || nh.includes(normalizeTeam(f.home))) &&
        (normalizeTeam(f.away)===na || normalizeTeam(f.away).includes(na) || na.includes(normalizeTeam(f.away))));
      if(apiKey){
        try{
          const url='https://v3.football.api-sports.io/fixtures?'+new URLSearchParams({date,timezone:'Europe/Bucharest'});
          const response=await fetch(url,{headers:{'x-apisports-key':apiKey}});
          const data=await response.json();
          if(!response.ok || (data.errors && Object.keys(data.errors).length)) throw new Error(JSON.stringify(data.errors));
          const apiMatch=(data.response||[]).find(item=>{
            const h=normalizeTeam(item.teams?.home?.name), a=normalizeTeam(item.teams?.away?.name);
            return (h===nh || h.includes(nh) || nh.includes(h)) && (a===na || a.includes(na) || na.includes(a));
          });
          if(apiMatch){
            const fx=apiMatch.fixture||{}, league=apiMatch.league||{};
            found={date:date,time:fx.date?fx.date.slice(11,16):'',home:apiMatch.teams?.home?.name||home,
              away:apiMatch.teams?.away?.name||away,competition:league.name||'API-Football',
              fixtureId:fx.id,homeTeamId:apiMatch.teams?.home?.id,awayTeamId:apiMatch.teams?.away?.id,
              leagueId:league.id,season:league.season,source:'API-Football'};
          }
        }catch(apiError){
          setManualStatus('Căutarea API-Football a eșuat; verific feed-ul local. '+apiError.message);
        }
      }
      const match=found||{date,home,away,competition:'Meci introdus manual',source:'Introducere manuală'};
      setManualStatus(found?'Meci identificat. Se descarcă toate cotele returnate de furnizor…':
        'Meciul nu a fost găsit în programul conectat. Verific totuși feed-ul de cote după echipe și dată.');
      await loadOdds(match);
      setManualStatus(found?'Meci identificat. Cotele disponibile au fost actualizate.':
        'Căutare terminată. Dacă nu apar cote, furnizorul nu a publicat acest meci sau nu a putut fi identificat.');
    }catch(error){
      setManualStatus('Nu am putut căuta meciul: '+String(error.message||error));
    }finally{setManualLookupBusy(false);}
  };

  const addManualPick = async row => {
    const item={id:String(Date.now()),match:selected.home+' – '+selected.away,home:selected.home,away:selected.away,date:selected.date,fixtureId:selected.fixtureId||null,competition:selected.competition||'',market:row.market,selection:row.selection,odd:row.odd,source:row.source||'',status:'pending'};
    const updated=[...tickets,item];
    setTickets(updated);
    await AsyncStorage.setItem('aihub.tickets.v1',JSON.stringify(updated));
    Alert.alert('Selecție adăugată','Selecția a fost salvată în lista biletului manual.');
  };
  const setResult = async (id,status) => {
    const updated=tickets.map(x=>x.id===id?{...x,status}:x);
    setTickets(updated); await AsyncStorage.setItem('aihub.tickets.v1',JSON.stringify(updated));
    const h=[{date:new Date().toISOString(),...updated.find(x=>x.id===id)},...history];
    setHistory(h); await AsyncStorage.setItem('aihub.history.v1',JSON.stringify(h));
  };
  const verifyTickets = async () => {
    if(!tickets.length){setTicketVerifyStatus('Nu există bilete sau selecții salvate pentru verificare.');return;}
    if(!apiKey){setTicketVerifyStatus('Adaugă și testează cheia API-Football în Setări pentru verificarea automată a rezultatelor.');return;}
    setTicketVerifyBusy(true);setTicketVerifyStatus('Se verifică rezultatele meciurilor…');
    try{
      const fixtureCache=new Map();
      const dates=[...new Set(tickets.filter(t=>t.status==='pending'&&t.date&&!t.fixtureId).map(t=>t.date))];
      for(const date of dates){
        const response=await fetch('https://v3.football.api-sports.io/fixtures?'+new URLSearchParams({date,timezone:'Europe/Bucharest'}),{headers:{'x-apisports-key':apiKey}});
        const data=await response.json();
        if(!response.ok||(data.errors&&Object.keys(data.errors).length)) throw new Error(JSON.stringify(data.errors||('HTTP '+response.status)));
        fixtureCache.set('date:'+date,data.response||[]);
      }
      const updated=await Promise.all(tickets.map(async ticket=>{
        if(ticket.status!=='pending') return ticket;
        let fixture=null;
        if(ticket.fixtureId){
          const key='id:'+ticket.fixtureId;
          if(!fixtureCache.has(key)){
            const response=await fetch('https://v3.football.api-sports.io/fixtures?id='+encodeURIComponent(ticket.fixtureId),{headers:{'x-apisports-key':apiKey}});
            const data=await response.json();
            if(!response.ok||(data.errors&&Object.keys(data.errors).length)) throw new Error(JSON.stringify(data.errors||('HTTP '+response.status)));
            fixtureCache.set(key,data.response?.[0]||null);
          }
          fixture=fixtureCache.get(key);
        } else if(ticket.date){
          const list=fixtureCache.get('date:'+ticket.date)||[];
          fixture=list.find(item=>normalizeTeam(item.teams?.home?.name)===normalizeTeam(ticket.home)&&normalizeTeam(item.teams?.away?.name)===normalizeTeam(ticket.away))||null;
        }
        if(!fixture) return ticket;
        const nextStatus=evaluateTicketResult(ticket,fixture);
        return nextStatus===ticket.status?ticket:{...ticket,status:nextStatus,verifiedAt:new Date().toISOString(),score:String(fixture.goals?.home??'—')+'-'+String(fixture.goals?.away??'—')};
      }));
      setTickets(updated);await AsyncStorage.setItem('aihub.tickets.v1',JSON.stringify(updated));
      const changed=updated.filter((t,i)=>t.status!==tickets[i]?.status);
      if(changed.length){const newHistory=[...changed.map(t=>({date:new Date().toISOString(),...t})),...history];setHistory(newHistory);await AsyncStorage.setItem('aihub.history.v1',JSON.stringify(newHistory));}
      const counts=updated.reduce((acc,t)=>{acc[t.status||'pending']=(acc[t.status||'pending']||0)+1;return acc;},{});
      setTicketVerifyStatus('Verificare terminată. Verzi: '+(counts.won||0)+' · Roșii: '+(counts.lost||0)+' · În așteptare: '+(counts.pending||0)+' · Void: '+(counts.void||0)+'. Selecțiile fără ID/date sau piețe nesuportate rămân în așteptare.');
    }catch(error){setTicketVerifyStatus('Verificarea a eșuat: '+String(error.message||error));}
    finally{setTicketVerifyBusy(false);}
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
          <Panel style={s.stat}><Text style={s.statValue}>{odds.length}</Text><Text style={s.muted}>Cote preluate</Text></Panel>
        </View>
        <Heading right={<Button title="Vezi toate ›" kind="ghost" small onPress={()=>setTab('matches')}/>}>Meciuri de astăzi</Heading>
        {todays.slice(0,6).map((m,i)=><MatchCard key={m.fixtureId||i} match={m} onPress={()=>loadOdds(m)}/>)}
        {!todays.length&&<Panel><Text style={s.muted}>Nu există meciuri pentru astăzi în feed-ul disponibil.</Text></Panel>}
        <Heading>Surse și transparență</Heading>
        <Panel><Text style={s.body}>Feed public: {feed?.sources?.['Open Matchday']?.fixtures ?? 0} meciuri. API-Football: {feed?.sources?.['API-Football']?.enabled?'activat în colector':'neconfigurat în colector'}. Datele locale nu sunt prezentate ca informații live.</Text><Text style={s.muted}>Actualizat: {feed?.generatedAt ? new Date(feed.generatedAt).toLocaleString('ro-RO') : '—'}</Text></Panel>
      </>}
      {tab==='matches'&&<>
        <Heading>Meciuri · astăzi + 7 zile</Heading>
        <TextInput value={search} onChangeText={setSearch} placeholder="Caută echipă sau competiție…" placeholderTextColor={C.muted} style={s.input}/>
        <Text style={s.muted}>Atinge un meci pentru analiză și verificarea cotelor disponibile.</Text>
        {filtered.map((m,i)=><MatchCard key={m.fixtureId||i} match={m} onPress={()=>loadOdds(m)} selected={selected===m}/>)}
        {!filtered.length&&<Panel><Text style={s.muted}>Nu există rezultate pentru căutarea introdusă.</Text></Panel>}
      </>}
      {tab==='analysis'&&<>
        <Heading>Calculator meci manual</Heading>
        <Panel>
          <Text style={s.body}>Introdu meciul. Matei caută partida în programul furnizorului și descarcă toate piețele și cotele publicate pentru ea.</Text>
          <TextInput value={manualHome} onChangeText={setManualHome} placeholder="Echipa gazdă" placeholderTextColor={C.muted} style={s.input}/>
          <TextInput value={manualAway} onChangeText={setManualAway} placeholder="Echipa oaspete" placeholderTextColor={C.muted} style={s.input}/>
          <Text style={s.muted}>Data meciului · format AAAA-LL-ZZ</Text>
          <TextInput value={manualDate} onChangeText={setManualDate} placeholder="AAAA-LL-ZZ" placeholderTextColor={C.muted} style={s.input}/>
          <Button title={manualLookupBusy?'Se caută meciul și cotele…':'CAUTĂ MECIUL ȘI ACTUALIZEAZĂ COTELE'} onPress={lookupManualMatch} disabled={manualLookupBusy}/>
          <Text style={s.muted}>{manualStatus}</Text>
        </Panel>
        <Heading>Analiză meci {selected?<Button title="Actualizează cote" kind="secondary" small onPress={()=>loadOdds(selected)}/>:null}</Heading>
        {selected?<Panel>
          <Tag color={C.cyan}>{selected.competition||'Competiție'}</Tag>
          <Text style={s.heroTitle}>{selected.home} – {selected.away}</Text>
          <Text style={s.muted}>{dateText(selected.date)} · {selected.time||'ora TBA'}</Text>
          <View style={s.separator}/>
          <Text style={s.sectionLabel}>PIEȚE ȘI COTE REALE</Text>
          <Text style={s.body}>{oddsStatus}</Text>
          {odds.map((o,i)=><View key={i} style={s.oddRow}>
            <View style={{flex:1}}><Text style={s.body}>{o.market}</Text><Text style={s.muted}>{o.selection} · {o.book}</Text>
              <Text style={{color:o.probabilityBasis==='no-vig'?C.green:C.yellow,fontSize:11,fontWeight:'700'}}>
                {o.marketProbability==null?'Șansă indisponibilă':(o.probabilityBasis==='no-vig'?'Șansă estimată fără marja casei: ':'Probabilitate implicită (marja inclusă): ')+(o.marketProbability*100).toFixed(1)+'%'}
              </Text>
            </View>
            <Text style={s.odd}>{o.odd??'—'}</Text>
            {o.odd&&<Button title="+" small kind="secondary" onPress={()=>addManualPick(o)}/>}
          </View>)}
          <View style={s.separator}/>
          <Text style={s.sectionLabel}>INTERVALE DE GOLURI</Text>
          {((feed?.matchIntelligence?.[String(selected.date)+'|'+selected.home+'|'+selected.away]?.markets)||[]).filter(m=>m.code==='GOAL_INTERVAL').map((m,i)=><View key={'gi'+i}>
            <Text style={s.body}>{m.name}: {m.status==='odds_available'?'cote disponibile':'nu există cote publicate pentru acest meci'}</Text>
            {(m.offers||[]).map((offer,k)=><Text key={k} style={s.muted}>{offer.selection} · cotă {offer.odds??'—'} · {offer.bookmaker||offer.source||'sursă'}</Text>)}
          </View>)}
          {!(feed?.matchIntelligence?.[String(selected.date)+'|'+selected.home+'|'+selected.away]?.markets||[]).some(m=>m.code==='GOAL_INTERVAL')&&<Text style={s.muted}>Intervalele de goluri sunt urmărite separat. Vor apărea aici numai dacă furnizorul publică efectiv selecțiile și cotele.</Text>}
          <Text style={s.muted}>Număr piețe/variante returnate: {odds.length}. Când furnizorul returnează toate rezultatele unei piețe pentru aceeași casă, procentul este normalizat fără marja casei. În lipsa rezultatelor complete, vezi doar probabilitatea implicită din cotă, cu marja inclusă. Nicio estimare nu garantează câștigul și nu reprezintă certitudinea rezultatului real.</Text>
        </Panel>:<Panel><Text style={s.body}>Selectează un meci din fila Meciuri. Aplicația va cere cotele furnizorului conectat, dacă există ID și acoperire.</Text></Panel>}
      </>}
      {tab==='matei'&&<>
        <Panel style={s.hero}><Tag color={mateiActive?C.green:C.cyan}>ASISTENT VOCAL GROQ</Tag><Text style={s.heroTitle}>Vorbește cu Prințesa</Text><Text style={s.muted}>Conversație vocală în română, cu răspunsuri Groq și căutare web la întrebările actuale. Activează microfonul o singură dată; Prințesa ascultă, răspunde cu voce și reia ascultarea.</Text></Panel>
        <Panel>
          <Tag color={C.green}>CONECTARE GROQ · CHEIE API</Tag>
          <Text style={s.body}>Introdu aici cheia Groq (începe cu gsk_). Se salvează numai pe acest telefon.</Text>
          <TextInput value={groqDraft} onChangeText={setGroqDraft} placeholder="Introdu cheia Groq API (gsk_...)" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input}/>
          <View style={s.row}><Button title="Salvează cheia Groq" onPress={saveGroqKey}/><Button title={groqTestBusy?"Se testează…":"Testează Groq"} kind="secondary" onPress={testGroq} disabled={groqTestBusy||mateiBusy}/></View>
          <Text style={s.muted}>{groqTestStatus}</Text>
          <Text style={s.muted}>{groqKey?"Cheia Groq este salvată local.":"Cheia Groq nu este configurată."}</Text>
        </Panel>
        <Panel>
          <View style={{alignItems:'center',paddingVertical:8}}>
            <View style={[s.mateiOrb,{backgroundColor:mateiActive?'#125B55':'#17344A',borderColor:mateiActive?C.green:C.cyan}]}><Text style={{fontSize:34}}>🎙️</Text></View>
            <Text style={{color:mateiActive?C.green:C.muted,fontWeight:'900',marginTop:10}}>{mateiActive?(mateiListening?'ASCULTĂ':'PRINȚESA ESTE ACTIVĂ'):'PRINȚESA ESTE OPRITĂ'}</Text>
            <Button title={mateiActive?'OPREȘTE PRINȚESA':'ACTIVEAZĂ CONVERSAȚIA VOCALĂ'} onPress={toggleMatei}/>
            <Text style={[s.muted,{textAlign:'center',marginTop:10}]}>{mateiStatus}</Text>
          </View>
        </Panel>
        {mateiBusy&&<Text style={s.muted}>Prințesa pregătește răspunsul…</Text>}
        <Button title="Oprește vocea Prințesei" kind="secondary" onPress={interruptMateiSpeech}/>
      </>}
      {tab==='tickets'&&<>
        <Heading>Verificare bilete</Heading>
        <Panel>
          <Tag color={feed?.ticket?.status==='candidate'?C.green:C.yellow}>BILET GENERAT AUTOMAT</Tag>
          <Text style={s.body}>{feed?.ticket?.status==='candidate'?'Biletul automat curent este disponibil.':'Momentan nu sunt suficiente selecții verificate pentru a genera un bilet automat.'}</Text>
          <Text style={s.muted}>Creat: {feed?.ticket?.createdAt?new Date(feed.ticket.createdAt).toLocaleString('ro-RO'):'—'} · Selecții: {(feed?.ticket?.selections||[]).length} · Țintă: {feed?.ticket?.requiredSelections||'12-15'}</Text>
          <View style={s.stats}>
            <Panel style={s.stat}><Text style={[s.statValue,{color:C.green}]}>{(feed?.learning?.settledSelections||[]).filter(x=>x.won===true).length}</Text><Text style={s.muted}>Verzi</Text></Panel>
            <Panel style={s.stat}><Text style={[s.statValue,{color:C.red}]}>{(feed?.learning?.settledSelections||[]).filter(x=>x.won===false).length}</Text><Text style={s.muted}>Roșii</Text></Panel>
            <Panel style={s.stat}><Text style={[s.statValue,{color:C.yellow}]}>{(feed?.ticket?.selections||[]).length}</Text><Text style={s.muted}>În așteptare</Text></Panel>
          </View>
          {(feed?.ticket?.selections||[]).map((p,i)=><View key={'current'+i} style={s.oddRow}>
            <View style={{flex:1}}><Text style={s.body}>{p.home} – {p.away}</Text><Text style={s.muted}>{p.market} · {p.selection} · cotă {p.odds??'—'}</Text></View>
            <Tag color={C.yellow}>ÎN AȘTEPTARE</Tag>
          </View>)}
          {!(feed?.ticket?.selections||[]).length&&<Text style={s.muted}>Biletul automat nu are momentan selecții eligibile. Sistemul nu completează artificial biletele.</Text>}
          <View style={s.separator}/>
          <Text style={s.sectionLabel}>ULTIMELE REZULTATE VERIFICATE ALE BILETULUI</Text>
          {(feed?.learning?.settledSelections||[]).map((p,i)=><View key={'settled'+i} style={s.oddRow}>
            <View style={{flex:1}}><Text style={s.body}>{p.match}</Text><Text style={s.muted}>{p.market}</Text></View>
            <Tag color={p.won?C.green:C.red}>{p.won?'VERDE · CÂȘTIGAT':'ROȘU · PIERDUT'}</Tag>
          </View>)}
          {!(feed?.learning?.settledSelections||[]).length&&<Text style={s.muted}>Nu există încă rezultate închise în ultima actualizare a motorului.</Text>}
          <Button title={busy?'Se actualizează…':'ACTUALIZEAZĂ BILETELE ȘI REZULTATELE'} onPress={loadFeed} disabled={busy}/>
          <Text style={s.muted}>Statutul biletului automat se actualizează odată cu rularea motorului zilnic și preluarea rezultatelor finale. Apasă actualizare pentru a încărca cea mai recentă versiune a feed-ului.</Text>
        </Panel>
        <Heading>Selecții manuale <Button title="Șterge" kind="ghost" small onPress={clearTickets}/></Heading>
        <Panel>
          <Text style={s.body}>Verifică automat selecțiile salvate manual cu rezultatele disponibile prin API-Football.</Text>
          <View style={s.stats}>
            <Panel style={s.stat}><Text style={[s.statValue,{color:C.green}]}>{tickets.filter(x=>x.status==='won').length}</Text><Text style={s.muted}>Verzi</Text></Panel>
            <Panel style={s.stat}><Text style={[s.statValue,{color:C.red}]}>{tickets.filter(x=>x.status==='lost').length}</Text><Text style={s.muted}>Roșii</Text></Panel>
            <Panel style={s.stat}><Text style={[s.statValue,{color:C.yellow}]}>{tickets.filter(x=>!x.status||x.status==='pending').length}</Text><Text style={s.muted}>În așteptare</Text></Panel>
          </View>
          <Button title={ticketVerifyBusy?'Se verifică rezultatele…':'VERIFICĂ SELECȚIILE SALVATE'} onPress={verifyTickets} disabled={ticketVerifyBusy}/>
          <Text style={s.muted}>{ticketVerifyStatus}</Text>
          <Text style={s.muted}>Pentru verificarea selecțiilor manuale este necesară cheia API-Football. Selecțiile vechi fără data/ID-ul meciului și piețele care nu pot fi calculate sigur rămân în așteptare.</Text>
        </Panel>
        <Heading>Selecții salvate ({tickets.length})</Heading>
        {tickets.map((x)=><Panel key={x.id}>
          <Text style={s.body}>{x.match}</Text><Text style={s.muted}>{x.market} · {x.selection} · cotă {x.odd??'—'}</Text>
          {x.score&&<Text style={s.muted}>Scor verificat: {x.score}</Text>}
          <View style={s.row}><Tag color={x.status==='won'?C.green:x.status==='lost'?C.red:x.status==='void'?C.muted:C.yellow}>{x.status==='won'?'VERDE · CÂȘTIGAT':x.status==='lost'?'ROȘU · PIERDUT':x.status==='void'?'VOID / ANULAT':'ÎN AȘTEPTARE'}</Tag>
            <Button title="Marchează verde" small kind="secondary" onPress={()=>setResult(x.id,'won')}/><Button title="Marchează roșu" small kind="secondary" onPress={()=>setResult(x.id,'lost')}/><Button title="Void" small kind="ghost" onPress={()=>setResult(x.id,'void')}/></View>
        </Panel>)}
        {!tickets.length&&<Panel><Text style={s.muted}>Nu ai adăugat încă selecții. Deschide un meci și alege o cotă disponibilă.</Text></Panel>}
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
          <Tag color={C.green}>PRINȚESA · GROQ CU CĂUTARE WEB</Tag>
          <Text style={s.body}>Motor conversațional rapid Groq, cu browser_search integrat pentru informații actuale. Cheia se păstrează local pe telefon. Planul gratuit are limite de utilizare care pot varia în funcție de model și cont.</Text>
          <TextInput value={groqDraft} onChangeText={setGroqDraft} placeholder="Cheie Groq API (gsk_...)" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input}/>
          <View style={s.row}><Button title="Salvează cheia Groq" onPress={saveGroqKey}/><Button title={groqTestBusy?"Se testează…":"Testează Groq + internet"} kind="secondary" onPress={testGroq} disabled={groqTestBusy||mateiBusy}/></View>
          <Text style={s.muted}>{groqTestStatus}</Text>
          <Text style={s.muted}>{groqKey?'Cheia Groq este salvată local.':'Cheia Groq nu este configurată.'}</Text>
        </Panel>

        <Panel>
          <Tag color={C.cyan}>GOOGLE GEMINI · 3.5 FLASH LITE</Tag>
          <Text style={s.body}>Motor de rezervă Google Gemini. Modelul setat în test este gemini-3.5-flash-lite, cu Google Search dacă proiectul permite funcția. Cheia se păstrează local pe telefon.</Text>
          <TextInput value={geminiDraft} onChangeText={setGeminiDraft} placeholder="Cheie Google Gemini API (AIza...)" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input}/>
          <View style={s.row}><Button title="Salvează cheia Gemini" onPress={saveGeminiKey}/><Button title={geminiTestBusy?"Se testează…":"Testează Gemini 3.5"} kind="secondary" onPress={testGemini} disabled={geminiTestBusy||mateiBusy}/></View>
          <Text style={s.muted}>{geminiTestStatus}</Text>
          <Text style={s.muted}>{geminiKey?'Cheia Gemini este salvată local.':'Cheia Gemini nu este configurată.'}</Text>
        </Panel>
        <Panel>
          <Tag color={rundownKey?C.green:C.purple}>THE RUNDOWN V2 · COTE ȘI PIEȚE</Tag>
          <Text style={s.body}>Introdu cheia TheRundown V2. Aplicația o salvează local pe telefon și o folosește la căutarea cotelor pentru meciul selectat sau introdus manual. Nu o publica în GitHub și nu o trimite în conversație.</Text>
          <TextInput value={rundownDraft} onChangeText={setRundownDraft} placeholder="TheRundown API key" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input}/>
          <View style={s.row}><Button title="Salvează TheRundown" onPress={saveRundownKey}/><Button title={rundownBusy?'Se testează…':'Testează conexiunea'} kind="secondary" onPress={testRundown} disabled={rundownBusy}/></View>
          <Text style={s.muted}>{rundownStatus}</Text>
          <Text style={s.muted}>{rundownKey?'Cheia TheRundown este configurată local.':'Cheia TheRundown nu este configurată.'}</Text>
          <Button title="Șterge cheia TheRundown" kind="ghost" onPress={()=>{setRundownDraft('');saveRundownKey();}}/>
          <Text style={s.muted}>Piețele și casele afișate depind de acoperirea și limitele planului TheRundown. Aplicația nu inventează cote lipsă.</Text>
        </Panel>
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
  mateiOrb:{width:94,height:94,borderRadius:47,borderWidth:2,alignItems:'center',justifyContent:'center'},
  input:{backgroundColor:C.panel2,borderWidth:1,borderColor:C.line,borderRadius:11,padding:12,color:C.text,marginVertical:10,fontSize:14},
  separator:{height:1,backgroundColor:C.line,marginVertical:13},sectionLabel:{color:C.cyan,fontSize:10,fontWeight:'900',letterSpacing:1},
  oddRow:{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:10,borderBottomWidth:1,borderColor:C.line},odd:{color:C.green,fontWeight:'900',fontSize:16,minWidth:42,textAlign:'right'},
  row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:7,marginTop:9},loading:{position:'absolute',top:80,right:15,backgroundColor:C.panel,padding:10,borderRadius:10,flexDirection:'row',gap:8,alignItems:'center'},
  footer:{paddingVertical:7,paddingHorizontal:12,borderTopWidth:1,borderColor:C.line},footerText:{fontSize:9,color:C.muted,textAlign:'center'}
});
