import React, {useEffect, useMemo, useState, useCallback, useRef} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SafeAreaView, ScrollView, View, Text, TouchableOpacity, TextInput,
  StyleSheet, RefreshControl, StatusBar, BackHandler, Linking
} from 'react-native';

const FEED = 'https://raw.githubusercontent.com/Eamty67/RobotFotbal/AI-Hub/data/football-data.json';
const C = {
  bg:'#08111F', surface:'#101D30', surface2:'#172840', line:'#263B55',
  white:'#F5F8FF', muted:'#9BAEC7', green:'#36E39A', greenDark:'#123D35',
  blue:'#67B7FF', cyan:'#62E0E8', amber:'#FFC56B', red:'#FF7887',
  purple:'#B59BFF'
};
const TABS = [
  {id:'home', label:'Acasă', icon:'⌂'},
  {id:'matches', label:'Meciuri', icon:'⚽'},
  {id:'ai', label:'AI HUB', icon:'✦'},
  {id:'history', label:'Istoric', icon:'◷'},
  {id:'settings', label:'API / Setări', icon:'⚙'}
];
const dayKey = (d) => {
  const x = d || new Date();
  return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
};
const dateLabel = (v) => {
  if (!v) return 'Dată neconfirmată';
  const d = new Date(v+'T12:00:00');
  return isNaN(d.getTime()) ? v : d.toLocaleDateString('ro-RO',{weekday:'short',day:'2-digit',month:'short'});
};
const timeLabel = (v) => v ? String(v).slice(0,5) : 'ora TBA';
const same = (a,b) => String(a||'').trim().toLowerCase() === String(b||'').trim().toLowerCase();
const pct = (v) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : (Number(v)*100).toFixed(1)+'%';

function Pill({children,color=C.blue,soft}) {
  return <View style={[s.pill,{borderColor:color+'77',backgroundColor:soft||color+'18'}]}>
    <Text style={[s.pillText,{color}]}>{children}</Text>
  </View>;
}
function Panel({children,style}) {
  return <View style={[s.panel,style]}>{children}</View>;
}
function SectionTitle({title,action,onAction}) {
  return <View style={s.sectionHead}>
    <Text style={s.sectionTitle}>{title}</Text>
    {action ? <TouchableOpacity onPress={onAction}><Text style={s.action}>{action}</Text></TouchableOpacity> : null}
  </View>;
}
function Empty({title,detail}) {
  return <Panel style={s.empty}>
    <Text style={s.emptyIcon}>◌</Text>
    <Text style={s.emptyTitle}>{title}</Text>
    <Text style={s.mutedText}>{detail}</Text>
  </Panel>;
}
function MatchRow({match,onPress,compact}) {
  return <TouchableOpacity activeOpacity={0.82} onPress={onPress} style={s.matchRow}>
    <View style={s.matchTop}>
      <Text style={s.competition} numberOfLines={1}>{match.competition || 'Competiție'}</Text>
      <Text style={s.matchDate}>{dateLabel(match.date)} · {timeLabel(match.time)}</Text>
    </View>
    <View style={s.teams}>
      <View style={s.teamSide}>
        <Text style={s.teamName} numberOfLines={1}>{match.home}</Text>
        <Text style={s.vs}>GAZDĂ</Text>
      </View>
      <View style={s.vsBadge}><Text style={s.vsBadgeText}>VS</Text></View>
      <View style={[s.teamSide,{alignItems:'flex-end'}]}>
        <Text style={[s.teamName,{textAlign:'right'}]} numberOfLines={1}>{match.away}</Text>
        <Text style={s.vs}>OASPETE</Text>
      </View>
    </View>
    {!compact ? <View style={s.matchBottom}>
      <Text style={s.mutedText}>Deschide analiza meciului</Text>
      <Text style={s.arrow}>›</Text>
    </View> : null}
  </TouchableOpacity>;
}
function Stat({label,value,color=C.white}) {
  return <View style={s.statBox}>
    <Text style={s.statLabel}>{label}</Text>
    <Text style={[s.statValue,{color}]}>{value}</Text>
  </View>;
}

export default function App() {
  const [tab,setTab] = useState('home');
  const [feed,setFeed] = useState(null);
  const [refreshing,setRefreshing] = useState(false);
  const [range,setRange] = useState(7);
  const [search,setSearch] = useState('');
  const [selected,setSelected] = useState(null);
  const scrollRef = useRef(null);
  const [previousTab,setPreviousTab] = useState('matches');
  const [apiFootballKey,setApiFootballKey] = useState('');
  const [theRundownKey,setTheRundownKey] = useState('');
  const [keysSaved,setKeysSaved] = useState(false);
  const [keysMessage,setKeysMessage] = useState('');

  useEffect(() => {
    AsyncStorage.multiGet(['ai_hub_api_football_key','ai_hub_therundown_key']).then(rows => {
      setApiFootballKey(rows[0]?.[1] || '');
      setTheRundownKey(rows[1]?.[1] || '');
      setKeysSaved(Boolean((rows[0]?.[1] || '') || (rows[1]?.[1] || '')));
    }).catch(() => setKeysMessage('Nu am putut citi cheile salvate pe acest telefon.'));
  },[]);

  const saveApiKeys = useCallback(async () => {
    try {
      await AsyncStorage.multiSet([
        ['ai_hub_api_football_key',apiFootballKey.trim()],
        ['ai_hub_therundown_key',theRundownKey.trim()]
      ]);
      setKeysSaved(Boolean(apiFootballKey.trim() || theRundownKey.trim()));
      setKeysMessage('Cheile au fost salvate pe acest telefon.');
    } catch (e) { setKeysMessage('Salvarea cheilor a eșuat. Încearcă din nou.'); }
  },[apiFootballKey,theRundownKey]);

  const clearApiKeys = useCallback(async () => {
    try {
      await AsyncStorage.multiRemove(['ai_hub_api_football_key','ai_hub_therundown_key']);
      setApiFootballKey(''); setTheRundownKey(''); setKeysSaved(false);
      setKeysMessage('Cheile au fost șterse de pe acest telefon.');
    } catch (e) { setKeysMessage('Nu am putut șterge cheile.'); }
  },[]);

  const goBack = useCallback(() => {
    if (tab === 'analysis') {
      setSelected(null);
      setTab(previousTab === 'analysis' ? 'matches' : previousTab);
      return true;
    }
    if (tab !== 'home') {
      setTab('home');
      return true;
    }
    return false;
  },[tab,previousTab]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  },[goBack]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const r = await fetch(FEED+'?v='+Date.now());
      if (!r.ok) throw new Error('HTTP '+r.status);
      setFeed(await r.json());
    } catch (e) {
      setFeed(old => old || {fixtures:[],odds:[],results:[],error:String(e)});
    } finally { setRefreshing(false); }
  },[]);
  useEffect(() => { refresh(); },[refresh]);

  const allMatches = feed && Array.isArray(feed.fixtures) ? feed.fixtures : [];
  const matches = useMemo(() => {
    const now = new Date(); now.setHours(0,0,0,0);
    const q = search.trim().toLowerCase();
    return allMatches.filter(m => {
      const d = new Date((m.date||'')+'T12:00:00');
      const days = Math.floor((d-now)/86400000);
      const within = days >= 0 && days <= range;
      const text = [m.home,m.away,m.competition].join(' ').toLowerCase();
      return within && (!q || text.includes(q));
    }).sort((a,b) => ((a.date||'')+(a.time||'')).localeCompare((b.date||'')+(b.time||'')));
  },[allMatches,range,search]);
  const todayMatches = matches.filter(m => m.date === dayKey());
  const ticket = feed && feed.ticket ? feed.ticket : {};
  const selections = Array.isArray(ticket.selections) ? ticket.selections : [];
  const odds = feed && Array.isArray(feed.odds) ? feed.odds : [];
  const history = feed && feed.learning && Array.isArray(feed.learning.history) ? feed.learning.history : [];
  const sources = feed && feed.sources ? feed.sources : {};
  const generated = feed && feed.generatedAt ? new Date(feed.generatedAt).toLocaleString('ro-RO') : 'Nu există actualizare publicată';

  function openMatch(m) {
    setPreviousTab(tab === 'analysis' ? previousTab : tab);
    setSelected(m);
    setTab('analysis');
  }
  function oddsFor(m) {
    return odds.filter(o => o.date === m.date && same(o.home,m.home) && same(o.away,m.away));
  }
  const selectedIntel = selected && feed && feed.matchIntelligence
    ? feed.matchIntelligence[String(selected.date)+'|'+selected.home+'|'+selected.away] : null;

  const header = <View style={s.header}>
    <View style={s.brandLine}>
      {tab !== 'home' ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Înapoi" style={s.headerBackButton} onPress={goBack}><Text style={s.headerBackText}>‹</Text></TouchableOpacity> : null}
      <View style={s.logo}><Text style={s.logoText}>AI</Text></View>
      <View style={{flex:1}}>
        <Text style={s.brand}>HUB <Text style={{color:C.green}}>FOTBAL</Text></Text>
        <Text style={s.brandSub}>ANALIZĂ · DATE · PROBABILITĂȚI</Text>
      </View>
      <TouchableOpacity style={s.refreshButton} onPress={refresh}>
        <Text style={s.refreshIcon}>↻</Text>
      </TouchableOpacity>
    </View>
    <View style={s.statusLine}>
      <View style={s.liveDot}/>
      <Text style={s.statusText}>DATE {feed && feed.generatedAt ? 'ACTUALIZATE' : 'ÎN AȘTEPTARE'}</Text>
      <Text style={s.statusTime}>{generated}</Text>
    </View>
  </View>;

  const homeScreen = <>
    <View style={s.welcome}>
      <Text style={s.eyebrow}>CENTRUL TĂU DE ANALIZĂ</Text>
      <Text style={s.heroTitle}>Fotbalul, explicat prin date.</Text>
      <Text style={s.heroCopy}>Meciuri, cote și estimări într-un singur loc. Fără cote inventate și fără promisiuni de câștig.</Text>
    </View>
    <View style={s.statsGrid}>
      <Stat label="MECIURI ÎN 7 ZILE" value={allMatches.length} color={C.cyan}/>
      <Stat label="PIEȚE CU COTE" value={odds.length} color={C.green}/>
      <Stat label="SELECȚII AI" value={selections.length} color={C.purple}/>
    </View>
    <Panel style={s.aiHero}>
      <View style={s.aiHeroTop}>
        <Pill color={C.green}>✦ ANALIZĂ AI ZILNICĂ</Pill>
        <Text style={s.aiSpark}>✧</Text>
      </View>
      <Text style={s.aiHeroTitle}>Biletul AI</Text>
      <Text style={s.aiHeroCopy}>{selections.length >= 12 ? 'Motorul a găsit selecții candidate. Verifică fiecare cotă și probabilitate înainte de a lua o decizie.' : 'Biletul se afișează numai când există minimum 12 selecții care trec verificările. Nu completăm lista cu pronosticuri slabe.'}</Text>
      <View style={s.aiHeroBottom}>
        <View>
          <Text style={s.heroNumber}>{selections.length}/15</Text>
          <Text style={s.mutedText}>selecții verificate în feed</Text>
        </View>
        <TouchableOpacity style={s.primaryButton} onPress={()=>setTab('ai')}>
          <Text style={s.primaryButtonText}>VEZI ANALIZA  ›</Text>
        </TouchableOpacity>
      </View>
    </Panel>
    <SectionTitle title="Meciurile de azi" action="TOATE ›" onAction={()=>{setRange(7);setTab('matches');}}/>
    {todayMatches.length ? todayMatches.slice(0,5).map((m,i)=><Panel key={m.date+m.home+m.away} style={s.matchPanel}><MatchRow match={m} onPress={()=>openMatch(m)} compact/></Panel>) :
      <Empty title="Programul zilei nu este încă disponibil" detail="Actualizează datele sau revino după publicarea programului de către surse."/>}
    <SectionTitle title="Surse de date" />
    <Panel>
      {Object.keys(sources).length ? Object.entries(sources).map(([name,v])=><View key={name} style={s.sourceLine}>
        <View style={{flex:1}}>
          <Text style={s.sourceName}>{name}</Text>
          <Text style={s.mutedText}>{v.enabled === false ? 'Cheie API opțională neconfigurată · sursele publice rămân active' : ((v.fixtures||0)+' meciuri · '+(v.odds||0)+' cote')}</Text>
        </View>
        <Pill color={v.enabled === false ? C.amber : C.green}>{v.enabled === false ? 'OPȚIONAL' : 'CONECTAT'}</Pill>
      </View>) : <Text style={s.bodyText}>Așteptăm prima actualizare a motorului de date.</Text>}
    </Panel>
    <Panel style={s.apiPanel}>
      <Text style={s.apiTitle}>Introdu cheile API aici</Text>
      <Text style={s.bodyText}>Nu trebuie să intri în alt meniu. Scrie cheia în câmpul furnizorului și apasă Salvează.</Text>
      <Text style={s.sourceName}>API-Football</Text>
      <TextInput value={apiFootballKey} onChangeText={setApiFootballKey} placeholder="Introdu cheia API-Football" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.apiKeyInput}/>
      <Text style={s.sourceName}>TheRundown</Text>
      <TextInput value={theRundownKey} onChangeText={setTheRundownKey} placeholder="Introdu cheia TheRundown" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.apiKeyInput}/>
      <TouchableOpacity style={s.primaryButton} onPress={saveApiKeys}><Text style={s.primaryButtonText}>SALVEAZĂ CHEILE</Text></TouchableOpacity>
      {keysMessage ? <Text style={[s.bodyText,{color:keysMessage.includes('eșuat')||keysMessage.includes('Nu am')?C.red:C.green}]}>{keysMessage}</Text> : null}
      <TouchableOpacity onPress={()=>setTab('settings')} style={s.secondaryButton}><Text style={s.secondaryText}>MAI MULTE SETĂRI API</Text></TouchableOpacity>
    </Panel>
  </>;

  const matchesScreen = <>
    <Text style={s.pageTitle}>Calendar meciuri</Text>
    <Text style={s.pageSubtitle}>Alege perioada și caută rapid echipa sau competiția.</Text>
    <View style={s.rangeRow}>
      {[1,3,7].map(n=><TouchableOpacity key={n} onPress={()=>setRange(n)} style={[s.rangeChip,range===n&&s.rangeChipOn]}>
        <Text style={[s.rangeText,range===n&&s.rangeTextOn]}>{n===1?'AZI':n+' ZILE'}</Text>
      </TouchableOpacity>)}
    </View>
    <TextInput value={search} onChangeText={setSearch} placeholder="Caută echipă sau campionat..." placeholderTextColor={C.muted} style={s.search}/>
    <View style={s.resultLine}><Text style={s.sectionTitle}>PROGRAM DISPONIBIL</Text><Pill color={C.cyan}>{matches.length} MECIURI</Pill></View>
    {matches.length ? matches.map(m=><Panel key={m.date+m.home+m.away} style={s.matchPanel}><MatchRow match={m} onPress={()=>openMatch(m)}/></Panel>) :
      <Empty title="Nu am găsit meciuri" detail="Verifică filtrul sau actualizează datele. Nu afișăm meciuri inventate."/>}
  </>;

  const analysisScreen = <>
    <TouchableOpacity accessibilityRole="button" onPress={goBack} style={s.backTopButton}><Text style={s.backTopText}>‹  ÎNAPOI</Text></TouchableOpacity>
    <Text style={s.pageTitle}>Analiză meci</Text>
    <Text style={s.pageSubtitle}>Comparație, piețe și cote publicate de surse.</Text>
    {selected ? <>
      <Panel style={s.detailHero}>
        <Pill color={C.cyan}>{selected.competition || 'COMPETIȚIE'}</Pill>
        <Text style={s.detailDate}>{dateLabel(selected.date)} · {timeLabel(selected.time)}</Text>
        <View style={s.detailTeams}>
          <Text style={s.detailTeam}>{selected.home}</Text>
          <Text style={s.detailVs}>VS</Text>
          <Text style={s.detailTeam}>{selected.away}</Text>
        </View>
        <Text style={s.mutedText}>Sursă program: {selected.source || 'neprecizată'}</Text>
      </Panel>
      {selectedIntel ? <>
        <SectionTitle title="Forma echipelor" />
        <View style={s.statsGrid}>
          {[
            {name:selected.home,form:selectedIntel.teamForm && selectedIntel.teamForm.home},
            {name:selected.away,form:selectedIntel.teamForm && selectedIntel.teamForm.away}
          ].map((x,i)=><Panel key={i} style={{flex:1}}>
            <Text style={s.sourceName} numberOfLines={1}>{x.name}</Text>
            <Text style={s.statValue}>{x.form && x.form.matches ? (x.form.wins+'V · '+x.form.draws+'E · '+x.form.losses+'Î') : '—'}</Text>
            <Text style={s.mutedText}>{x.form && x.form.matches ? ('Ultime '+x.form.matches+' meciuri · goluri '+x.form.goalsFor+':'+x.form.goalsAgainst) : 'Istoric insuficient'}</Text>
            <Text style={s.mutedText}>{x.form && x.form.matches ? ('Peste 2.5: '+x.form.over25+'/'+x.form.matches+' · BTTS: '+x.form.btts+'/'+x.form.matches) : 'Așteptăm rezultate istorice'}</Text>
          </Panel>)}
        </View>
        <SectionTitle title="Istoric direct" />
        <Panel>
          <Text style={s.bodyText}>{selectedIntel.headToHead && selectedIntel.headToHead.matches ? (selectedIntel.headToHead.matches+' confruntări · '+selectedIntel.headToHead.homeWins+' victorii gazde · '+selectedIntel.headToHead.draws+' egaluri · '+selectedIntel.headToHead.awayWins+' victorii oaspeți') : 'Nu există suficiente confruntări directe în baza de date.'}</Text>
        </Panel>
        <SectionTitle title="Lot, jucători și indisponibilități" />
        <Panel>
          {['home','away'].map(side=>{
            const p=selectedIntel.players && selectedIntel.players[side];
            return <View key={side} style={s.sourceLine}>
              <View style={{flex:1}}>
                <Text style={s.sourceName}>{side==='home'?selected.home:selected.away}</Text>
                <Text style={s.mutedText}>{p && p.items && p.items.length ? (p.items.length+' jucători cu statistici de sezon') : 'Statistici individuale încă indisponibile'}</Text>
                {p && p.items ? p.items.slice(0,5).map((player,j)=><Text key={'s'+j} style={s.mutedText}>{player.name}: {player.goals||0} goluri · {player.assists||0} assist · {player.minutes||0} min în sezon</Text>) : null}
                {p && p.recentItems ? p.recentItems.slice(0,5).map((player,j)=>{
                  const goals=(player.matches||[]).reduce((a,m)=>a+(Number(m.goals)||0),0);
                  const assists=(player.matches||[]).reduce((a,m)=>a+(Number(m.assists)||0),0);
                  const minutes=(player.matches||[]).reduce((a,m)=>a+(Number(m.minutes)||0),0);
                  return <Text key={'r'+j} style={s.mutedText}>{player.name}: ultimele meciuri · {goals} goluri · {assists} assist · {minutes} min</Text>;
                }) : null}
              </View>
            </View>;
          })}
          <Text style={s.bodyText}>Indisponibilități: {selectedIntel.injuries && selectedIntel.injuries.items && selectedIntel.injuries.items.length ? selectedIntel.injuries.items.map(x=>x.player+' ('+x.reason+')').join(', ') : 'Nu există confirmări în feed-ul disponibil; absența datelor nu înseamnă că lotul este complet.'}</Text>
        </Panel>
        <SectionTitle title={'Verificare piețe · '+selectedIntel.marketCount+' categorii'} />
        <Panel>
          <View style={s.marketLegend}>
            <Pill color={C.green}>{selectedIntel.oddsAvailableMarkets||0} cu cote</Pill>
            <Pill color={C.amber}>{Math.max(0,(selectedIntel.marketCount||0)-(selectedIntel.oddsAvailableMarkets||0))} fără cote în feed</Pill>
          </View>
          {(selectedIntel.markets||[]).map((m,i)=><View key={m.code||i} style={s.marketLine}>
            <View style={{flex:1}}>
              <Text style={s.oddsMarket}>{i+1}. {m.name}</Text>
              {m.offers && m.offers.length ? <Text style={s.mutedText} numberOfLines={2}>{m.offers.slice(0,3).map(o=>o.selection+': '+o.odds).join(' · ')}</Text> : <Text style={s.mutedText}>Nu a fost găsită cotă în sursele gratuite disponibile</Text>}
            </View>
            <Pill color={m.status==='odds_available'?C.green:C.amber}>{m.status==='odds_available'?'COTE':'LIPSĂ'}</Pill>
          </View>)}
        </Panel>
      </> : <Empty title="Analiza extinsă se încarcă" detail="Forma, jucătorii și cele 45 de categorii de piețe apar după următoarea actualizare a motorului de date."/>}
      <SectionTitle title="Cote disponibile" />
      {oddsFor(selected).length ? oddsFor(selected).map((o,i)=><View key={i} style={s.oddsRow}>
        <View style={{flex:1}}>
          <Text style={s.oddsMarket}>{o.market || 'Piață'}</Text>
          <Text style={s.mutedText}>{o.selection || 'Selecție'} · {o.bookmaker || o.source || 'Sursă'}</Text>
        </View>
        <View style={s.oddsRight}>
          <Text style={s.oddsPrice}>{Number(o.odds).toFixed(2)}</Text>
          <Text style={s.mutedText}>implicit {pct(o.impliedProbability || (o.odds ? 1/Number(o.odds) : null))}</Text>
        </View>
      </View>) : <Empty title="Nu există cote publicate pentru acest meci" detail="Statistica și cotele apar numai când furnizorii le livrează. Verifică din nou mai târziu."/>}
      <TouchableOpacity onPress={()=>{setSelected(null);setTab('matches');}} style={s.secondaryButton}><Text style={s.secondaryText}>ÎNAPOI LA LISTA MECIURILOR</Text></TouchableOpacity>
    </> : <>
      <Empty title="Selectează un meci" detail="Intră în Calendar meciuri și apasă pe meciul pe care vrei să îl analizezi."/>
      <TouchableOpacity style={s.primaryButtonWide} onPress={()=>setTab('matches')}><Text style={s.primaryButtonText}>DESCHIDE MECIURILE</Text></TouchableOpacity>
    </>}
  </>;

  const aiScreen = <>
    <View style={s.aiPageHero}>
      <Pill color={C.green}>✦ MOTOR AI · PRE-MATCH</Pill>
      <Text style={s.pageTitle}>Selecția zilei</Text>
      <Text style={s.aiHeroCopy}>Prioritate pentru probabilitatea estimată și calitatea datelor, nu pentru o cotă mare.</Text>
      <View style={s.ticketStats}>
        <View><Text style={s.ticketBig}>{selections.length}</Text><Text style={s.mutedText}>SELECȚII</Text></View>
        <View><Text style={s.ticketBig}>{ticket.estimatedJointProbability != null ? pct(ticket.estimatedJointProbability) : '—'}</Text><Text style={s.mutedText}>PROB. COMBINATĂ</Text></View>
        <View><Text style={s.ticketBig}>{ticket.status === 'candidate' ? 'CANDIDAT' : 'ÎN AȘTEPTARE'}</Text><Text style={s.mutedText}>STATUS</Text></View>
      </View>
    </View>
    {selections.length >= 12 ? selections.map((p,i)=><Panel key={p.eventId||p.date+p.home+p.away+p.market} style={s.selectionCard}>
      <View style={s.selectionHead}><Text style={s.selectionIndex}>#{String(i+1).padStart(2,'0')}</Text><Pill color={Number(p.estimatedProbability)>=0.85?C.green:C.amber}>{pct(p.estimatedProbability)} estimat</Pill></View>
      <Text style={s.selectionTeams}>{p.home} <Text style={{color:C.green}}>–</Text> {p.away}</Text>
      <Text style={s.bodyText}>{p.market}: <Text style={{color:C.white,fontWeight:'800'}}>{p.selection}</Text></Text>
      <View style={s.selectionFoot}>
        <Text style={s.mutedText}>Cotă {Number(p.odds).toFixed(2)} · {p.bookmaker || p.source || 'Sursă neprecizată'}</Text>
        <Text style={s.mutedText}>{dateLabel(p.date)}</Text>
      </View>
    </Panel>) : <Empty title="Nu există încă un bilet AI valid" detail={ticket.note || 'Sunt necesare minimum 12 selecții cu date și cote verificabile. Nu vom umple biletul artificial.'}/>}
    <Panel style={s.warningPanel}>
      <Text style={s.warningTitle}>Important despre probabilitate</Text>
      <Text style={s.bodyText}>Probabilitatea fiecărei selecții nu este probabilitatea biletului întreg. La 12 selecții, șansa combinată poate scădea mult. Estimările sunt informative, nu garanții și trebuie validate în timp prin rezultate reale.</Text>
    </Panel>
  </>;

  const settingsScreen = <>
    <Text style={s.pageTitle}>Setări și chei API</Text>
    <Text style={s.pageSubtitle}>Introdu aici cheile furnizorilor la care ai cont. Cheile sunt salvate pe acest telefon și câmpurile sunt mascate.</Text>
    <Panel style={s.apiPanel}>
      <View style={s.apiHeader}>
        <Pill color={C.cyan}>SURSA PUBLICĂ · FĂRĂ CHEIE</Pill>
        <Text style={s.apiTitle}>Open Matchday</Text>
      </View>
      <Text style={s.bodyText}>Furnizează programul meciurilor și rezultate istorice. Rămâne activă fără cheie API.</Text>
    </Panel>
    <Panel style={s.apiPanel}>
      <View style={s.apiHeader}>
        <Pill color={apiFootballKey.trim()?C.green:C.amber}>{apiFootballKey.trim()?'CHEIE INTRODUSĂ':'CHEIE NEINTRODUSĂ'}</Pill>
        <Text style={s.apiTitle}>API-Football</Text>
      </View>
      <Text style={s.mutedText}>Cheia API-Football / API-Sports</Text>
      <TextInput value={apiFootballKey} onChangeText={setApiFootballKey} placeholder="Introdu cheia API-Football" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.apiKeyInput}/>
    </Panel>
    <Panel style={s.apiPanel}>
      <View style={s.apiHeader}>
        <Pill color={theRundownKey.trim()?C.green:C.amber}>{theRundownKey.trim()?'CHEIE INTRODUSĂ':'CHEIE NEINTRODUSĂ'}</Pill>
        <Text style={s.apiTitle}>TheRundown</Text>
      </View>
      <Text style={s.mutedText}>Cheia API TheRundown v2</Text>
      <TextInput value={theRundownKey} onChangeText={setTheRundownKey} placeholder="Introdu cheia TheRundown" placeholderTextColor={C.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.apiKeyInput}/>
    </Panel>
    <TouchableOpacity style={s.primaryButton} onPress={saveApiKeys}>
      <Text style={s.primaryButtonText}>SALVEAZĂ CHEILE PE TELEFON</Text>
    </TouchableOpacity>
    {keysMessage ? <Text style={[s.bodyText,{color:keysMessage.includes('eșuat')||keysMessage.includes('Nu am')?C.red:C.green}]}>{keysMessage}</Text> : null}
    {keysSaved ? <TouchableOpacity onPress={clearApiKeys} style={s.secondaryButton}><Text style={s.secondaryButtonText}>ȘTERGE CHEILE SALVATE</Text></TouchableOpacity> : null}
    <Panel style={s.warningPanel}>
      <Text style={s.warningTitle}>Important – cum sunt folosite cheile</Text>
      <Text style={s.bodyText}>Cheile introduse aici sunt salvate local pe telefon. Ele NU sunt trimise automat către GitHub Actions și, în această versiune, colectorul de date din GitHub încă citește cheile din secretele GitHub. Salvarea în aplicație nu activează singură colectarea cotelor pe server. Nu trimite cheile nimănui și nu publica capturi în care sunt vizibile.</Text>
    </Panel>
    <Panel style={s.warningPanel}>
      <Text style={s.warningTitle}>Regula de siguranță a datelor</Text>
      <Text style={s.bodyText}>Aplicația va afișa numai cote reale furnizate de surse. Probabilitățile AI și cotele bookmakerilor sunt lucruri diferite; nu vom completa piețele cu valori inventate.</Text>
    </Panel>
  </>;
 
  const historyScreen = <>
    <Text style={s.pageTitle}>Istoric și performanță</Text>
    <Text style={s.pageSubtitle}>Rezultatele confirmate de motor, fără rescriere retroactivă.</Text>
    <View style={s.statsGrid}>
      <Stat label="ZILE EVALUATE" value={history.length} color={C.cyan}/>
      <Stat label="SELECȚII REZOLVATE" value={history.reduce((n,h)=>n+((h.settled||[]).length),0)} color={C.green}/>
      <Stat label="SURSE ACTIVE" value={Object.values(sources).filter(v=>v.enabled!==false).length} color={C.purple}/>
    </View>
    {history.length ? history.slice().reverse().map((h,i)=><Panel key={i}>
      <Text style={s.historyDate}>{dateLabel(h.date)}</Text>
      {(h.settled||[]).length ? h.settled.map((x,j)=><View key={j} style={s.historyLine}>
        <Text style={s.bodyText}>{x.match || 'Meci'} · {x.market || 'Piață'}</Text>
        <Pill color={x.won?C.green:C.red}>{x.won?'CORECT':'GREȘIT'}</Pill>
      </View>) : <Text style={s.mutedText}>Nu există încă selecții evaluate pentru această zi.</Text>}
    </Panel>) : <Empty title="Istoricul se construiește zilnic" detail="După ce meciurile se încheie și rezultatele sunt disponibile, predicțiile vor fi comparate cu rezultatele reale."/>}
  </>;

  return <SafeAreaView style={s.root}>
    <StatusBar barStyle="light-content" backgroundColor={C.bg}/>
    {header}
    <ScrollView ref={scrollRef} style={s.scroll} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.green}/>}>
      {tab==='home' ? homeScreen : tab==='matches' ? matchesScreen : tab==='analysis' ? analysisScreen : tab==='ai' ? aiScreen : tab==='settings' ? settingsScreen : historyScreen}
      <Text style={s.footer}>AI HUB FOTBAL · DATE CU SURSĂ · ESTIMĂRI FĂRĂ GARANȚII</Text>
    </ScrollView>
    <View style={s.scrollControls}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Derulează pagina în sus" onPress={()=>scrollRef.current?.scrollTo({y:0,animated:true})} style={s.scrollControlButton}><Text style={s.scrollControlText}>↑</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Derulează pagina în jos" onPress={()=>scrollRef.current?.scrollToEnd({animated:true})} style={s.scrollControlButton}><Text style={s.scrollControlText}>↓</Text></TouchableOpacity>
    </View>
    <View style={s.bottomNav}>
      {TABS.map(t=><TouchableOpacity key={t.id} onPress={()=>setTab(t.id)} style={s.navButton}>
        <Text style={[s.navIcon,tab===t.id&&s.navActive]}>{t.icon}</Text>
        <Text style={[s.navLabel,tab===t.id&&s.navActive]}>{t.label}</Text>
        {tab===t.id ? <View style={s.navIndicator}/> : <View style={s.navIndicatorSpace}/>}
      </TouchableOpacity>)}
    </View>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  root:{flex:1,backgroundColor:C.bg},
  header:{paddingHorizontal:18,paddingTop:8,paddingBottom:12,borderBottomWidth:1,borderBottomColor:C.line},
  brandLine:{flexDirection:'row',alignItems:'center',gap:11},
  headerBackButton:{width:34,height:40,borderRadius:11,backgroundColor:C.surface2,borderWidth:1,borderColor:C.line,alignItems:'center',justifyContent:'center'},
  headerBackText:{fontSize:31,lineHeight:34,color:C.green,fontWeight:'700',marginTop:-3},
  backTopButton:{alignSelf:'flex-start',backgroundColor:C.surface2,borderWidth:1,borderColor:C.green+'88',borderRadius:11,paddingHorizontal:15,paddingVertical:10,marginBottom:2},
  backTopText:{fontSize:11,color:C.green,fontWeight:'900',letterSpacing:.6},
  logo:{width:42,height:42,borderRadius:14,backgroundColor:C.greenDark,borderWidth:1,borderColor:C.green+'77',alignItems:'center',justifyContent:'center'},
  logoText:{color:C.green,fontWeight:'900',fontSize:16},
  brand:{fontSize:21,fontWeight:'900',letterSpacing:1.2,color:C.white},
  brandSub:{fontSize:8,color:C.muted,letterSpacing:1.2,marginTop:3},
  refreshButton:{width:40,height:40,borderRadius:13,backgroundColor:C.surface2,alignItems:'center',justifyContent:'center'},
  refreshIcon:{fontSize:25,color:C.green},
  statusLine:{flexDirection:'row',alignItems:'center',marginTop:11,gap:7},
  liveDot:{width:7,height:7,borderRadius:4,backgroundColor:C.green},
  statusText:{fontSize:9,color:C.green,fontWeight:'900',letterSpacing:1},
  statusTime:{fontSize:9,color:C.muted,marginLeft:'auto'},
  scroll:{flex:1},
  content:{padding:16,paddingBottom:24,gap:13},
  welcome:{paddingTop:4,paddingBottom:3},
  eyebrow:{color:C.green,fontSize:10,fontWeight:'900',letterSpacing:1.5},
  heroTitle:{color:C.white,fontSize:27,fontWeight:'900',lineHeight:33,marginTop:7},
  heroCopy:{color:C.muted,fontSize:13,lineHeight:19,marginTop:7},
  statsGrid:{flexDirection:'row',gap:8},
  statBox:{flex:1,backgroundColor:C.surface,borderWidth:1,borderColor:C.line,borderRadius:14,padding:12,minHeight:77,justifyContent:'space-between'},
  statLabel:{fontSize:8,color:C.muted,fontWeight:'900',letterSpacing:.5},
  statValue:{fontSize:23,fontWeight:'900',marginTop:8},
  panel:{backgroundColor:C.surface,borderWidth:1,borderColor:C.line,borderRadius:17,padding:14,gap:10},
  aiHero:{backgroundColor:'#102B2B',borderColor:'#286455',padding:16},
  aiHeroTop:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  aiSpark:{fontSize:28,color:C.green},
  pill:{alignSelf:'flex-start',paddingHorizontal:9,paddingVertical:5,borderRadius:20,borderWidth:1},
  pillText:{fontSize:9,fontWeight:'900',letterSpacing:.4},
  aiHeroTitle:{fontSize:23,fontWeight:'900',color:C.white},
  aiHeroCopy:{fontSize:12,color:'#C4D7D6',lineHeight:18},
  aiHeroBottom:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:3},
  heroNumber:{fontSize:28,fontWeight:'900',color:C.green},
  mutedText:{fontSize:10,color:C.muted,lineHeight:15},
  primaryButton:{backgroundColor:C.green,borderRadius:11,paddingHorizontal:14,paddingVertical:12},
  primaryButtonWide:{backgroundColor:C.green,borderRadius:11,padding:14,alignItems:'center'},
  primaryButtonText:{fontSize:10,color:'#062016',fontWeight:'900',letterSpacing:.5},
  sectionHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:3},
  sectionTitle:{fontSize:14,fontWeight:'900',color:C.white},
  action:{fontSize:10,color:C.green,fontWeight:'900'},
  matchPanel:{padding:0,overflow:'hidden'},
  matchRow:{padding:13,gap:11},
  matchTop:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},
  competition:{fontSize:9,color:C.cyan,fontWeight:'900',flex:1},
  matchDate:{fontSize:9,color:C.muted},
  teams:{flexDirection:'row',alignItems:'center',gap:8},
  teamSide:{flex:1},
  teamName:{fontSize:14,color:C.white,fontWeight:'900'},
  vs:{fontSize:8,color:C.muted,marginTop:3,letterSpacing:1},
  vsBadge:{width:31,height:31,borderRadius:10,backgroundColor:C.surface2,alignItems:'center',justifyContent:'center'},
  vsBadgeText:{fontSize:9,color:C.amber,fontWeight:'900'},
  matchBottom:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderTopWidth:1,borderTopColor:C.line,paddingTop:8},
  arrow:{fontSize:19,color:C.green},
  sourceLine:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line},
  sourceName:{fontSize:12,color:C.white,fontWeight:'800',marginBottom:3},
  bodyText:{fontSize:12,color:'#C5D1E2',lineHeight:18},
  pageTitle:{fontSize:25,color:C.white,fontWeight:'900',marginTop:3},
  pageSubtitle:{fontSize:12,color:C.muted,lineHeight:18,marginTop:-6},
  rangeRow:{flexDirection:'row',gap:8},
  rangeChip:{flex:1,paddingVertical:11,borderRadius:11,borderWidth:1,borderColor:C.line,alignItems:'center',backgroundColor:C.surface},
  rangeChipOn:{borderColor:C.green,backgroundColor:C.greenDark},
  rangeText:{fontSize:10,color:C.muted,fontWeight:'900'},
  rangeTextOn:{color:C.green},
  search:{backgroundColor:C.surface,borderWidth:1,borderColor:C.line,borderRadius:12,paddingHorizontal:13,paddingVertical:12,color:C.white,fontSize:13},
  resultLine:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  empty:{alignItems:'center',paddingVertical:24},
  emptyIcon:{fontSize:28,color:C.blue},
  emptyTitle:{fontSize:14,color:C.white,fontWeight:'900',textAlign:'center'},
  detailHero:{padding:17,backgroundColor:'#10243A'},
  detailDate:{fontSize:10,color:C.muted},
  detailTeams:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingVertical:9},
  detailTeam:{flex:1,fontSize:17,color:C.white,fontWeight:'900',textAlign:'center'},
  detailVs:{fontSize:11,color:C.amber,fontWeight:'900'},
  oddsRow:{flexDirection:'row',alignItems:'center',paddingVertical:11,paddingHorizontal:12,backgroundColor:C.surface,borderRadius:12,borderWidth:1,borderColor:C.line,gap:10},
  marketLegend:{flexDirection:'row',gap:7,flexWrap:'wrap'},
  marketLine:{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:9,borderBottomWidth:1,borderBottomColor:C.line},
  oddsMarket:{fontSize:12,color:C.white,fontWeight:'900'},
  oddsRight:{alignItems:'flex-end'},
  oddsPrice:{fontSize:18,color:C.green,fontWeight:'900'},
  secondaryButton:{borderWidth:1,borderColor:C.line,borderRadius:11,padding:13,alignItems:'center'},
  secondaryText:{fontSize:10,color:C.blue,fontWeight:'900'},
  aiPageHero:{backgroundColor:'#102B2B',borderRadius:17,borderWidth:1,borderColor:'#286455',padding:15,gap:10},
  ticketStats:{flexDirection:'row',justifyContent:'space-between',borderTopWidth:1,borderTopColor:'#286455',paddingTop:12,marginTop:3},
  ticketBig:{fontSize:18,color:C.white,fontWeight:'900'},
  selectionCard:{gap:9},
  selectionHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  selectionIndex:{fontSize:11,color:C.green,fontWeight:'900'},
  selectionTeams:{fontSize:16,color:C.white,fontWeight:'900'},
  selectionFoot:{flexDirection:'row',justifyContent:'space-between',gap:6,borderTopWidth:1,borderTopColor:C.line,paddingTop:8},
  warningPanel:{borderColor:'#72552B',backgroundColor:'#2B2418'},
  warningTitle:{fontSize:13,color:C.amber,fontWeight:'900'},
  apiPanel:{padding:16,gap:11},
  apiKeyInput:{backgroundColor:'#091525',borderWidth:1,borderColor:C.line,borderRadius:11,paddingHorizontal:13,paddingVertical:12,color:C.white,fontSize:13},
  secondaryButton:{borderWidth:1,borderColor:C.red+'88',borderRadius:12,padding:13,alignItems:'center'},
  secondaryButtonText:{color:C.red,fontSize:11,fontWeight:'900',letterSpacing:.5},
  apiHeader:{gap:8},
  apiTitle:{fontSize:19,color:C.white,fontWeight:'900'},
  secretName:{backgroundColor:'#07101D',borderWidth:1,borderColor:C.line,borderRadius:10,padding:12},
  secretCode:{fontSize:13,color:C.cyan,fontWeight:'900',letterSpacing:.5},
  apiButton:{backgroundColor:C.greenDark,borderWidth:1,borderColor:C.green,borderRadius:12,padding:14,alignItems:'center',marginTop:3},
  apiButtonText:{fontSize:11,color:C.green,fontWeight:'900',letterSpacing:.5},
  historyDate:{fontSize:13,color:C.cyan,fontWeight:'900'},
  historyLine:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingVertical:7,borderBottomWidth:1,borderBottomColor:C.line},
  scrollControls:{position:'absolute',right:12,bottom:76,gap:8,zIndex:20},
  scrollControlButton:{width:43,height:43,borderRadius:14,backgroundColor:C.greenDark,borderWidth:1,borderColor:C.green,alignItems:'center',justifyContent:'center',elevation:5},
  scrollControlText:{fontSize:25,color:C.green,fontWeight:'900',lineHeight:29},
  bottomNav:{height:65,flexDirection:'row',backgroundColor:'#0D1929',borderTopWidth:1,borderTopColor:C.line,paddingBottom:3},
  navButton:{flex:1,alignItems:'center',justifyContent:'center',gap:3},
  navIcon:{fontSize:19,color:C.muted},
  navLabel:{fontSize:9,color:C.muted,fontWeight:'800'},
  navActive:{color:C.green},
  navIndicator:{width:20,height:3,borderRadius:2,backgroundColor:C.green,marginTop:1},
  navIndicatorSpace:{height:4,marginTop:1},
  footer:{fontSize:8,color:'#62748D',textAlign:'center',letterSpacing:.7,marginTop:10,marginBottom:8}
});
// Trigger a fresh Android APK workflow for the current AI Hub screen.
