#!/usr/bin/env python3
"""Periodic per-match intelligence enrichment for AI HUB FOTBAL.
Uses API-Football only when its key is configured; all missing coverage is explicit.
"""
import os, json, urllib.request, urllib.parse, datetime, math, re, unicodedata, difflib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
FEED=ROOT/"data"/"football-data.json"
KEY=os.getenv("API_FOOTBALL_KEY") or os.getenv("APISPORTS_KEY")
BASE="https://v3.football.api-sports.io"
UA="AI-Hub-Fotbal/2.1"

MARKETS=[
("1X2","Rezultat final 1X2"),("DOUBLE_CHANCE","Șansă dublă"),("DRAW_NO_BET","Rambursare la egal"),
("TOTAL_GOALS_0_5","Total goluri 0.5"),("TOTAL_GOALS_1_5","Total goluri 1.5"),
("TOTAL_GOALS_2_5","Total goluri 2.5"),("TOTAL_GOALS_3_5","Total goluri 3.5"),
("TOTAL_GOALS_4_5","Total goluri 4.5"),("TOTAL_GOALS_5_5","Total goluri 5.5"),("TOTAL_GOALS_6_5","Total goluri 6.5"),("BTTS","Ambele echipe marchează"),
("HOME_GOALS","Goluri echipa gazdă"),("AWAY_GOALS","Goluri echipa oaspete"),
("HOME_CLEAN_SHEET","Gazda fără gol primit"),("AWAY_CLEAN_SHEET","Oaspeții fără gol primit"),
("HT_1X2","Rezultat pauză"),("HT_DOUBLE_CHANCE","Șansă dublă la pauză"),
("HT_TOTAL_0_5","Goluri pauză 0.5"),("HT_TOTAL_1_5","Goluri pauză 1.5"),("HT_TOTAL_2_5","Goluri pauză 2.5"),("HT_TOTAL_3_5","Goluri pauză 3.5"),
("HT_BTTS","Ambele marchează în prima repriză"),("HT_FT","Pauză/final"),
("GOAL_FIRST","Prima echipă care marchează"),("GOAL_LAST","Ultima echipă care marchează"),
("EXACT_GOALS","Număr exact de goluri"),("GOAL_INTERVAL","Interval goluri"),
("CORNERS_TOTAL_7_5","Total cornere 7.5"),("CORNERS_TOTAL_8_5","Total cornere 8.5"),
("CORNERS_TOTAL_9_5","Total cornere 9.5"),("HOME_CORNERS","Cornere gazde"),
("AWAY_CORNERS","Cornere oaspeți"),("CORNERS_HT","Cornere prima repriză"),("CORNERS_SH","Cornere repriza a doua"),
("CARDS_TOTAL_2_5","Total cartonașe 2.5"),("CARDS_TOTAL_3_5","Total cartonașe 3.5"),("CARDS_HT","Cartonașe prima repriză"),("CARDS_SH","Cartonașe repriza a doua"),
("HOME_CARDS","Cartonașe gazde"),("AWAY_CARDS","Cartonașe oaspeți"),
("RED_CARD","Cartonaș roșu în meci"),("PLAYER_TO_SCORE","Jucător marchează"),
("PLAYER_SHOTS","Șuturi jucător"),("PLAYER_SHOTS_ON_TARGET","Șuturi pe poartă jucător"),
("PLAYER_ASSISTS","Jucător oferă assist"),("PLAYER_CARDS","Jucător primește cartonaș"),
("OFFSIDES_TOTAL","Total ofsaiduri"),("SAVES_TOTAL","Total parade portari"),
("PENALTY_AWARDED","Penalty acordat"),("WIN_TO_NIL","Victorie fără gol primit")
]

def api(path, params):
    if not KEY: return {}
    q=urllib.parse.urlencode({k:v for k,v in params.items() if v is not None})
    req=urllib.request.Request(BASE+path+"?"+q,headers={"x-apisports-key":KEY,"User-Agent":UA})
    with urllib.request.urlopen(req,timeout=22) as r: return json.loads(r.read().decode("utf-8"))

TEAM_ALIASES={
    "man utd":"manchester united","man united":"manchester united",
    "man city":"manchester city","spurs":"tottenham",
    "tottenham hotspur":"tottenham","barca":"barcelona",
    "psg":"paris saint germain","inter":"inter milan",
    "bayern":"bayern munich","atletico":"atletico madrid",
    "atleti":"atletico madrid","wolves":"wolverhampton",
    "wolverhampton wanderers":"wolverhampton","newcastle utd":"newcastle united",
    "athletic club":"athletic bilbao","athletic":"athletic bilbao","espanyol barcelona":"espanyol","sporting lisbon":"sporting","psv eindhoven":"psv","ac milan":"milan","as roma":"roma",
    "ssc napoli":"napoli","bayer leverkusen":"leverkusen",
    "borussia dortmund":"dortmund","sevilla fc":"sevilla",
    "malaga cf":"malaga","rcd espanyol":"espanyol",
    "rcd espanyol de barcelona":"espanyol","sporting cp":"sporting"
}

def normalize_team(value):
    text=unicodedata.normalize("NFKD",str(value or "")).encode("ascii","ignore").decode("ascii").casefold()
    text=re.sub(r"\b(de|del|fc|cf|afc|ac|sc|fk|rcd|rc|ssc|club|football|the)\b"," ",text)
    text=" ".join(text.replace("&"," and ").replace("."," ").replace("-"," ").split())
    return TEAM_ALIASES.get(text,text)

def same_team(a,b):
    x=normalize_team(a); y=normalize_team(b)
    if not x or not y: return False
    if x==y: return True
    ratio=difflib.SequenceMatcher(None,x,y).ratio()
    xt=set(x.split()); yt=set(y.split())
    overlap=len(xt&yt)/max(1,len(xt|yt))
    return ratio>=0.88 or overlap>=0.80

def n(v):
    try: return float(v)
    except Exception: return None

def recent_form(team, results, limit=10):
    rows=[]
    for r in results:
        if same_team(r.get("home"),team) or same_team(r.get("away"),team):
            hg=n(r.get("homeGoals")); ag=n(r.get("awayGoals"))
            if hg is None or ag is None: continue
            home=same_team(r.get("home"),team)
            gf,ga=(hg,ag) if home else (ag,hg)
            rows.append((r.get("date",""),gf,ga,r))
    rows.sort(key=lambda x:x[0],reverse=True); rows=rows[:limit]
    if not rows: return {"matches":0,"status":"date insuficiente"}
    w=sum(1 for _,gf,ga,_ in rows if gf>ga); d=sum(1 for _,gf,ga,_ in rows if gf==ga)
    return {"matches":len(rows),"wins":w,"draws":d,"losses":len(rows)-w-d,
      "goalsFor":sum(x[1] for x in rows),"goalsAgainst":sum(x[2] for x in rows),
      "avgGoalsFor":round(sum(x[1] for x in rows)/len(rows),2),
      "avgGoalsAgainst":round(sum(x[2] for x in rows)/len(rows),2),
      "cleanSheets":sum(1 for x in rows if x[2]==0),
      "scoredIn":sum(1 for x in rows if x[1]>0),
      "over15":sum(1 for x in rows if x[1]+x[2]>1),
      "over25":sum(1 for x in rows if x[1]+x[2]>2),
      "btts":sum(1 for x in rows if x[1]>0 and x[2]>0),
      "lastMatches":[{"date":x[0],"gf":int(x[1]),"ga":int(x[2])} for x in rows]}

def h2h_form(home,away,results,limit=8):
    rows=[r for r in results if ((same_team(r.get("home"),home) and same_team(r.get("away"),away)) or (same_team(r.get("home"),away) and same_team(r.get("away"),home))) and n(r.get("homeGoals")) is not None and n(r.get("awayGoals")) is not None]
    rows.sort(key=lambda x:x.get("date",""),reverse=True); rows=rows[:limit]
    if not rows: return {"matches":0,"status":"fără istoric direct disponibil"}
    return {"matches":len(rows),"homeWins":sum(1 for r in rows if same_team(r["home"],home) and n(r.get("homeGoals"))>n(r.get("awayGoals"))),
      "draws":sum(1 for r in rows if n(r.get("homeGoals"))==n(r.get("awayGoals"))),
      "awayWins":sum(1 for r in rows if same_team(r["home"],away) and n(r.get("homeGoals"))>n(r.get("awayGoals"))),
      "goals":[{"date":r.get("date"),"home":r.get("home"),"away":r.get("away"),
                "score":str(r.get("homeGoals"))+"-"+str(r.get("awayGoals"))} for r in rows]}


ALLOWED_GOAL_RANGES=("1-3","1-4","1-5","2-4","2-5","2-6","3-5","3-6")

def _score_row(row):
    hg=n(row.get("homeGoals")); ag=n(row.get("awayGoals"))
    if hg is None or ag is None: return None
    return int(hg),int(ag)

def _date_weight(value, now=None):
    now=now or datetime.datetime.now(datetime.timezone.utc).date()
    try:
        d=datetime.date.fromisoformat(str(value)[:10])
        age=max(0,(now-d).days)
        return 0.5**(age/180.0)
    except Exception:
        return 0.35

def _poisson(lam,k):
    lam=max(0.001,float(lam))
    return math.exp(-lam+k*math.log(lam)-math.lgamma(k+1))

def _dc_tau(h,a,lh,la,rho):
    if h==0 and a==0: return 1.0-lh*la*rho
    if h==0 and a==1: return 1.0+lh*rho
    if h==1 and a==0: return 1.0+la*rho
    if h==1 and a==1: return 1.0-rho
    return 1.0

def _fit_rho(rows,lh,la):
    if len(rows)<25: return 0.0
    best=(float("-inf"),0.0)
    for step in range(-30,31):
        rho=step*0.005
        score=0.0
        for row in rows:
            goals=_score_row(row)
            if not goals: continue
            h,a=goals; tau=_dc_tau(h,a,lh,la,rho)
            if tau<=0: continue
            p=_poisson(lh,h)*_poisson(la,a)*tau
            if p>0: score+=_date_weight(row.get("date"))*math.log(p)
        if score>best[0]: best=(score,rho)
    return best[1]

def build_model_context(results):
    grouped={}
    valid=[]
    for row in results:
        goals=_score_row(row)
        if not goals: continue
        valid.append(row)
        grouped.setdefault(row.get("competition") or "Global",[]).append(row)
    if valid: grouped["__GLOBAL__"]=valid
    context={}
    for league,rows in grouped.items():
        total=len(rows)
        home_avg=sum(_score_row(x)[0] for x in rows)/max(1,total)
        away_avg=sum(_score_row(x)[1] for x in rows)/max(1,total)
        half_for=half_total=0.0
        for row in rows:
            hh=n(row.get("halfHome")); ha=n(row.get("halfAway"))
            goals=_score_row(row)
            if hh is not None and ha is not None and goals:
                half_for+=hh+ha; half_total+=sum(goals)
        half_share=max(0.35,min(0.50,half_for/half_total)) if half_total>0 else 0.43
        rho=_fit_rho(rows,home_avg,away_avg)
        context[league]={"homeAvg":home_avg,"awayAvg":away_avg,"rho":rho,
                         "halfShare":half_share,"sample":total}
    if "__GLOBAL__" not in context:
        context["__GLOBAL__"]={"homeAvg":1.45,"awayAvg":1.15,"rho":0.0,"halfShare":0.43,"sample":0}
    return context

def _team_venue_rates(team,venue,results,competition,prior_for,prior_against):
    primary=[]; secondary=[]
    for row in results:
        if competition and row.get("competition")!=competition: continue
        goals=_score_row(row)
        if not goals: continue
        hg,ag=goals
        if same_team(row.get("home"),team):
            item=(row.get("date",""),hg,ag,1.0)
            (primary if venue=="home" else secondary).append(item)
        elif same_team(row.get("away"),team):
            item=(row.get("date",""),ag,hg,1.0)
            (primary if venue=="away" else secondary).append(item)
    primary.sort(key=lambda x:x[0],reverse=True)
    secondary.sort(key=lambda x:x[0],reverse=True)
    selected=primary[:12]
    if len(selected)<4:
        selected += [(d,gf,ga,0.5) for d,gf,ga,_ in secondary[:(12-len(selected))]]
    prior_strength=4.0
    num_for=prior_for*prior_strength; num_against=prior_against*prior_strength
    denominator=prior_strength
    for d,gf,ga,venue_factor in selected:
        weight=_date_weight(d)*venue_factor
        num_for+=gf*weight; num_against+=ga*weight; denominator+=weight
    return {"attack":num_for/denominator,"defence":num_against/denominator,"matches":len(selected)}

def _score_matrix(lh,la,rho,max_goals=8):
    matrix=[]
    for h in range(max_goals+1):
        row=[]
        for a in range(max_goals+1):
            p=_poisson(lh,h)*_poisson(la,a)*_dc_tau(h,a,lh,la,rho)
            row.append(max(0.0,p))
        matrix.append(row)
    total=sum(sum(row) for row in matrix)
    return [[x/total for x in row] for row in matrix] if total else matrix

def _matrix_result(matrix):
    home=draw=away=btts=0.0
    totals={}; home_goals={}; away_goals={}
    for h,row in enumerate(matrix):
        home_goals[str(h)]=sum(row)
        for a,p in enumerate(row):
            away_goals[str(a)]=away_goals.get(str(a),0.0)+p
            if h>a: home+=p
            elif h==a: draw+=p
            else: away+=p
            if h>0 and a>0: btts+=p
            totals[h+a]=totals.get(h+a,0.0)+p
    return home,draw,away,btts,totals,home_goals,away_goals

def goal_model(home,away,results,competition,contexts):
    ctx=contexts.get(competition) or contexts["__GLOBAL__"]
    effective_competition=competition if competition in contexts else None
    home_rates=_team_venue_rates(home,"home",results,effective_competition,ctx["homeAvg"],ctx["awayAvg"])
    away_rates=_team_venue_rates(away,"away",results,effective_competition,ctx["awayAvg"],ctx["homeAvg"])
    lh=max(0.20,min(4.0,0.55*(home_rates["attack"]+away_rates["defence"])/2+0.45*ctx["homeAvg"]))
    la=max(0.20,min(4.0,0.55*(away_rates["attack"]+home_rates["defence"])/2+0.45*ctx["awayAvg"]))
    rho=ctx["rho"]
    matrix=_score_matrix(lh,la,rho,8)
    ph,pd,pa,btts,totals,home_goals,away_goals=_matrix_result(matrix)
    total_goals={}
    for line in (0.5,1.5,2.5,3.5,4.5,5.5,6.5):
        over=sum(p for total,p in totals.items() if total>line)
        under=sum(p for total,p in totals.items() if total<line)
        push=max(0.0,1.0-over-under)
        total_goals[str(line)]={"over":over,"under":under,"push":push}
    def interval_probs(distribution):
        values={}
        for item in ALLOWED_GOAL_RANGES:
            low,high=map(int,item.split("-"))
            values[item]=sum(p for total,p in distribution.items() if low<=total<=high)
        return values
    intervals=interval_probs(totals)
    share=ctx["halfShare"]
    first=_score_matrix(lh*share,la*share,rho,8)
    second=_score_matrix(lh*(1-share),la*(1-share),rho,8)
    hph,hpd,hpa,hbtts,ht_totals,ht_home_goals,ht_away_goals=_matrix_result(first)
    ht_total_probs={str(line):{"over":sum(p for total,p in ht_totals.items() if total>line),
                               "under":sum(p for total,p in ht_totals.items() if total<line)}
                    for line in (0.5,1.5,2.5,3.5)}
    sph,spd,spa,sbtts,sh_totals,sh_home_goals,sh_away_goals=_matrix_result(second)
    sh_total_probs={str(line):{"over":sum(p for total,p in sh_totals.items() if total>line),
                               "under":sum(p for total,p in sh_totals.items() if total<line)}
                    for line in (0.5,1.5,2.5,3.5)}
    htft={f"{ht}/{ft}":0.0 for ht in ("1","X","2") for ft in ("1","X","2")}
    for hh,row in enumerate(first):
        for ha,p_half in enumerate(row):
            ht="1" if hh>ha else ("2" if hh<ha else "X")
            for sh,second_row in enumerate(second):
                for sa,p_second in enumerate(second_row):
                    ft_home,ft_away=hh+sh,ha+sa
                    ft="1" if ft_home>ft_away else ("2" if ft_home<ft_away else "X")
                    htft[f"{ht}/{ft}"]+=p_half*p_second
    return {
      "modelVersion":"poisson-dixon-coles-v1",
      "expectedGoals":{"home":round(lh,3),"away":round(la,3),"total":round(lh+la,3)},
      "oneXTwo":{"home":ph,"draw":pd,"away":pa},
      "doubleChance":{"1X":ph+pd,"12":ph+pa,"X2":pd+pa},
      "btts":{"yes":btts,"no":1-btts},
      "totalGoals":total_goals,"goalIntervals":intervals,
      "homeGoals":home_goals,"awayGoals":away_goals,
      "halfTime":{"oneXTwo":{"home":hph,"draw":hpd,"away":hpa},
                  "btts":{"yes":hbtts,"no":1-hbtts},"totalGoals":ht_total_probs,
                  "goalIntervals":interval_probs(ht_totals),
                  "homeGoals":ht_home_goals,"awayGoals":ht_away_goals},
      "secondHalf":{"oneXTwo":{"home":sph,"draw":spd,"away":spa},
                    "btts":{"yes":sbtts,"no":1-sbtts},"totalGoals":sh_total_probs,
                    "goalIntervals":interval_probs(sh_totals),
                    "homeGoals":sh_home_goals,"awayGoals":sh_away_goals},
      "halfFullTime":htft,
      "modelContext":{"rho":rho,"halfShare":share,"leagueResults":ctx["sample"],
                      "homeRecentVenueMatches":home_rates["matches"],
                      "awayRecentVenueMatches":away_rates["matches"]}
    }

def market_index(odds, fixture):
    found={}
    for o in odds:
        if (o.get("date")==fixture.get("date") and
            str(o.get("home","")).casefold()==str(fixture.get("home","")).casefold() and
            str(o.get("away","")).casefold()==str(fixture.get("away","")).casefold()):
            key=str(o.get("market","")).casefold()
            found.setdefault(key,[]).append(o)
    return found

def market_matches(code,name,selection):
    name=name.casefold(); selection=selection.casefold()
    combined=name+" "+selection
    if any(term in combined for term in ("handicap","spread","correct score","exact score","winning margin")): return False
    first=any(x in name for x in ("1st half","first half","half time","halftime","half-time"))
    second=any(x in name for x in ("2nd half","second half","second period"))
    full=not first and not second
    if code=="1X2": return full and any(x in name for x in ("match winner","1x2","fulltime result","full time result"))
    if code=="DOUBLE_CHANCE": return full and "double chance" in name
    if code=="DRAW_NO_BET": return full and "draw no bet" in name
    if code.startswith("TOTAL_GOALS_"):
        line=code.replace("TOTAL_GOALS_","").replace("_",".")
        return full and any(x in name for x in ("over/under","goals over","total goals")) and line in selection
    if code=="BTTS": return full and ("both teams score" in name or "both teams to score" in name)
    if code in ("HOME_GOALS","AWAY_GOALS"):
        return full and ("team total" in name or "team goals" in name) and (("home" in selection) if code=="HOME_GOALS" else ("away" in selection))
    if code.endswith("CLEAN_SHEET"): return full and "clean sheet" in name and (("home" in selection) if code.startswith("HOME") else ("away" in selection))
    if code=="HT_1X2": return first and any(x in name for x in ("match winner","result","1x2"))
    if code=="HT_DOUBLE_CHANCE": return first and "double chance" in name
    if code=="HT_BTTS": return first and "both teams" in name
    if code.startswith("HT_TOTAL_"):
        line=code.replace("HT_TOTAL_","").replace("_",".")
        return first and any(x in name for x in ("over/under","total goals")) and line in selection
    if code=="HT_GOAL_INTERVAL":
        allowed={"1-3","1-4","1-5","2-4","2-5","2-6","3-5","3-6"}
        ranges={a+"-"+b for a,b in re.findall(r"(?<!\d)(\d{1,2})\s*(?:[-–]|to|p[aă]n[aă]\s+la)\s*(\d{1,2})(?!\d)",combined)}
        return first and bool(ranges & allowed)
    if code=="HT_FT": return "half time/full time" in name or "ht/ft" in name
    if code=="SH_1X2": return second and any(x in name for x in ("match winner","result","1x2"))
    if code=="SH_DOUBLE_CHANCE": return second and "double chance" in name
    if code=="SH_BTTS": return second and "both teams" in name
    if code.startswith("SH_TOTAL_"):
        line=code.replace("SH_TOTAL_","").replace("_",".")
        return second and any(x in name for x in ("over/under","total goals")) and line in selection
    if code=="SH_GOAL_INTERVAL":
        allowed={"1-3","1-4","1-5","2-4","2-5","2-6","3-5","3-6"}
        ranges={a+"-"+b for a,b in re.findall(r"(?<!\d)(\d{1,2})\s*(?:[-–]|to|p[aă]n[aă]\s+la)\s*(\d{1,2})(?!\d)",combined)}
        return second and bool(ranges & allowed)
    if code in ("SH_HOME_GOALS","SH_AWAY_GOALS"):
        return second and ("team total" in name or "team goals" in name) and (("home" in selection) if code=="SH_HOME_GOALS" else ("away" in selection))
    if code=="GOAL_FIRST": return "first goal" in name
    if code=="GOAL_LAST": return "last goal" in name
    if code=="EXACT_GOALS": return "exact goals" in name or "total goals exact" in name
    if code=="GOAL_INTERVAL":
        allowed={"1-3","1-4","1-5","2-4","2-5","2-6","3-5","3-6"}
        ranges={a+"-"+b for a,b in re.findall(r"(?<!\d)(\d{1,2})\s*(?:[-–]|to|p[aă]n[aă]\s+la)\s*(\d{1,2})(?!\d)",combined)}
        return full and bool(ranges & allowed)
    if code.startswith("CORNERS_TOTAL_"):
        line=code.replace("CORNERS_TOTAL_","").replace("_",".")
        return full and "corner" in name and any(x in name for x in ("over/under","total")) and line in selection
    if code in ("HOME_CORNERS","AWAY_CORNERS"):
        return full and "team corners" in name and (("home" in selection) if code=="HOME_CORNERS" else ("away" in selection))
    if code=="CORNERS_HT": return first and "corner" in name
    if code=="CORNERS_SH": return second and "corner" in name
    if code.startswith("CARDS_TOTAL_"):
        line=code.replace("CARDS_TOTAL_","").replace("_",".")
        return full and any(x in name for x in ("card","booking")) and any(x in name for x in ("over/under","total")) and line in selection
    if code in ("HOME_CARDS","AWAY_CARDS"):
        return full and ("team cards" in name or "team bookings" in name) and (("home" in selection) if code=="HOME_CARDS" else ("away" in selection))
    if code=="CARDS_HT": return first and any(x in name for x in ("card","booking"))
    if code=="CARDS_SH": return second and any(x in name for x in ("card","booking"))
    if code=="RED_CARD": return "red card" in name
    if code=="PLAYER_TO_SCORE": return "player" in name and any(x in name for x in ("score","goalscorer"))
    if code=="PLAYER_SHOTS": return "player" in name and "shot" in name and "target" not in name
    if code=="PLAYER_SHOTS_ON_TARGET": return "player" in name and ("shot on target" in name or "shots on target" in name)
    if code=="PLAYER_ASSISTS": return "player" in name and "assist" in name
    if code=="PLAYER_CARDS": return "player" in name and "card" in name
    if code=="OFFSIDES_TOTAL": return "offside" in name
    if code=="SAVES_TOTAL": return "save" in name and ("total" in name or "over/under" in name)
    if code=="PENALTY_AWARDED": return "penalty" in name and ("awarded" in name or "to be awarded" in name)
    if code=="WIN_TO_NIL": return "win to nil" in name
    return False

def match_markets(odds_map):
    flat=[(name,row) for name,rows in odds_map.items() for row in rows]
    out=[]
    for code,label in MARKETS:
        matches=[row for name,row in flat if market_matches(code,name,str(row.get("selection","")))]
        if matches:
            out.append({"code":code,"name":label,"status":"odds_available",
              "offers":[{"selection":x.get("selection"),"odds":x.get("odds"),
                         "bookmaker":x.get("bookmaker"),"source":x.get("source")} for x in matches[:30]]})
        else:
            out.append({"code":code,"name":label,"status":"not_found_in_current_free_feed","offers":[]})
    return out

def main():
    if not FEED.exists(): raise SystemExit("football-data.json missing")
    data=json.loads(FEED.read_text(encoding="utf-8"))
    fixtures=data.get("fixtures",[]); results=data.get("results",[]); odds=data.get("odds",[])
    # Build league-level Poisson/Dixon-Coles context once, then score every upcoming fixture.
    model_context=build_model_context(results)
    analyses={}
    for f in fixtures:
        home,away=f.get("home",""),f.get("away","")
        if not home or not away: continue
        analyses[str(f.get("date"))+"|"+home+"|"+away]={
          "teamForm":{"home":recent_form(home,results),"away":recent_form(away,results)},
          "headToHead":h2h_form(home,away,results),
          "model":goal_model(home,away,results,f.get("competition"),model_context),
          "markets":match_markets(market_index(odds,f)),
          "marketCount":len(MARKETS),"oddsAvailableMarkets":sum(1 for m in match_markets(market_index(odds,f)) if m["status"]=="odds_available"),
          "players":{"status":"waiting_for_provider_player_feed","items":[]},
          "injuries":{"status":"waiting_for_provider_injury_feed","items":[]},
          "updatedAt":datetime.datetime.now(datetime.timezone.utc).isoformat()
        }
    # Keep within the 100-request free daily quota: up to 37 API calls per daily run; the collector uses about 9 more.
    if KEY and fixtures:
        api_meta={"enabled":True,"calls":0,"teamStatsUpdated":0,"playerStatsUpdated":0,"predictionsUpdated":0,"injuryBatches":0}
        now=datetime.datetime.now(datetime.timezone.utc)
        slot=now.hour//6
        team_map={}
        for f in fixtures:
            for side in ("home","away"):
                tid=f.get(side+"TeamId")
                if tid:
                    team_map.setdefault(str(tid),{"id":tid,"league":f.get("leagueId"),"season":f.get("season"),
                      "team":f.get(side,""),"fixture":f})
        teams=list(team_map.values())
        if teams:
            start=(slot*5)%len(teams)
            chosen=[teams[(start+i)%len(teams)] for i in range(min(5,len(teams)))]
            for t in chosen:
                try:
                    if t.get("league") and t.get("season"):
                        res=api("/teams/statistics",{"league":t["league"],"season":t["season"],"team":t["id"]})
                        api_meta["calls"]+=1
                        obj=(res.get("response") or {})
                        for f in fixtures:
                            if str(f.get("homeTeamId"))==str(t["id"]): analyses[str(f["date"])+"|"+f["home"]+"|"+f["away"]]["teamForm"]["home"]["seasonStats"]=obj
                            if str(f.get("awayTeamId"))==str(t["id"]): analyses[str(f["date"])+"|"+f["home"]+"|"+f["away"]]["teamForm"]["away"]["seasonStats"]=obj
                        api_meta["teamStatsUpdated"]+=1
                except Exception as e: print("team stats unavailable",t["team"],str(e))
            # Player season statistics for the same rotating sample of teams.
            for t in chosen:
                try:
                    if t.get("season"):
                        res=api("/players",{"team":t["id"],"season":t["season"],"page":1})
                        api_meta["calls"]+=1
                        players=[]
                        for row in res.get("response",[]):
                            p=row.get("player",{}); st=row.get("statistics",[])
                            stat=st[0] if st else {}
                            players.append({"id":p.get("id"),"name":p.get("name"),"age":p.get("age"),
                              "nationality":p.get("nationality"),"position":(stat.get("games") or {}).get("position"),
                              "appearances":(stat.get("games") or {}).get("appearences"),
                              "minutes":(stat.get("games") or {}).get("minutes"),
                              "rating":(stat.get("games") or {}).get("rating"),
                              "goals":(stat.get("goals") or {}).get("total"),
                              "assists":(stat.get("goals") or {}).get("assists"),
                              "shots":(stat.get("shots") or {}).get("total"),
                              "shotsOnTarget":(stat.get("shots") or {}).get("on"),
                              "cardsYellow":(stat.get("cards") or {}).get("yellow"),
                              "cardsRed":(stat.get("cards") or {}).get("red")})
                        for f in fixtures:
                            for side in ("home","away"):
                                if str(f.get(side+"TeamId"))==str(t["id"]):
                                    analyses[str(f["date"])+"|"+f["home"]+"|"+f["away"]]["players"][side]={"status":"season_stats","team":t["team"],"items":players}
                        api_meta["playerStatsUpdated"]+=1
                except Exception as e: print("player stats unavailable",t["team"],str(e))
        # Recent individual form: last two completed matches for two rotating teams.
        recent_by_team={}
        recent_fixture_ids=[]
        for t in chosen[:2]:
            try:
                res=api("/fixtures",{"team":t["id"],"last":5})
                api_meta["calls"]+=1
                for row in (res.get("response") or [])[-2:]:
                    fx=row.get("fixture",{})
                    if fx.get("id") and fx.get("status",{}).get("short") in ("FT","AET","PEN"):
                        recent_fixture_ids.append((fx.get("id"),t["id"]))
            except Exception as e: print("recent fixtures unavailable",t["team"],str(e))
        unique_ids=list(dict.fromkeys(x[0] for x in recent_fixture_ids))[:4]
        for fixture_id in unique_ids:
            try:
                res=api("/fixtures/players",{"fixture":fixture_id})
                api_meta["calls"]+=1
                for teamrow in (res.get("response") or []):
                    tid=str((teamrow.get("team") or {}).get("id"))
                    for prow in teamrow.get("players",[]):
                        p=prow.get("player",{}); stats={}
                        for item in (prow.get("statistics") or [{}])[0].get("games",{}).items():
                            stats[item[0]]=item[1]
                        raw=(prow.get("statistics") or [{}])[0]
                        def val(section,key):
                            return (raw.get(section) or {}).get(key)
                        recent_by_team.setdefault(tid,{}).setdefault(str(p.get("id")),{
                          "id":p.get("id"),"name":p.get("name"),"matches":[]})["matches"].append({
                          "fixtureId":fixture_id,"minutes":(raw.get("games") or {}).get("minutes"),
                          "rating":(raw.get("games") or {}).get("rating"),
                          "goals":val("goals","total"),"assists":val("goals","assists"),
                          "shots":val("shots","total"),"shotsOnTarget":val("shots","on"),
                          "passes":val("passes","total"),"tackles":val("tackles","total"),
                          "yellow":val("cards","yellow"),"red":val("cards","red")})
            except Exception as e: print("recent player match stats unavailable",fixture_id,str(e))
        for f in fixtures:
            key=str(f["date"])+"|"+f["home"]+"|"+f["away"]
            for side in ("home","away"):
                tid=str(f.get(side+"TeamId") or "")
                if tid in recent_by_team:
                    target=analyses[key]["players"].setdefault(side,{"status":"recent_match_performance","items":[]})
                    target["recentItems"]=list(recent_by_team[tid].values())
                    target["recentStatus"]="last_two_completed_matches"
        # Independent API-Football Poisson/statistical predictions; rotate the next 20 fixtures to respect the free daily quota.
        upcoming=sorted([f for f in fixtures if f.get("fixtureId")],key=lambda x:(x.get("date",""),x.get("time","")))
        if upcoming:
            start_prediction=(slot*20)%len(upcoming)
            prediction_batch=[upcoming[(start_prediction+i)%len(upcoming)] for i in range(min(20,len(upcoming)))]
            for f in prediction_batch:
                try:
                    res=api("/predictions",{"fixture":f["fixtureId"]})
                    api_meta["calls"]+=1
                    rows=res.get("response") or []
                    if rows:
                        row=rows[0]
                        key=str(f["date"])+"|"+f["home"]+"|"+f["away"]
                        analyses[key]["apiFootballPrediction"]={
                            "predictions":row.get("predictions") or {},
                            "comparison":row.get("comparison") or {},
                            "teams":row.get("teams") or {},
                            "updatedAt":datetime.datetime.now(datetime.timezone.utc).isoformat()
                        }
                        api_meta["predictionsUpdated"]+=1
                except Exception as e: print("fixture prediction unavailable",f.get("home"),f.get("away"),str(e))
        # Injury/suspension feed supports batching up to 20 fixture IDs.
        ids=[str(f.get("fixtureId")) for f in fixtures if f.get("fixtureId")]
        if ids:
            try:
                res=api("/injuries",{"ids":"-".join(ids[:20])})
                api_meta["calls"]+=1; api_meta["injuryBatches"]+=1
                for item in res.get("response",[]):
                    fx=item.get("fixture",{}); team=item.get("team",{}); player=item.get("player",{})
                    for f in fixtures:
                        if str(f.get("fixtureId"))==str(fx.get("id")):
                            key=str(f["date"])+"|"+f["home"]+"|"+f["away"]
                            analyses[key]["injuries"]["status"]="provider_data"
                            analyses[key]["injuries"]["items"].append({"team":team.get("name"),
                              "player":player.get("name"),"type":player.get("type"),"reason":player.get("reason")})
            except Exception as e: print("injury batch unavailable",str(e))
        data["apiFootballIntelligence"]=api_meta
    else:
        data["apiFootballIntelligence"]={"enabled":False,"note":"Configurează API_FOOTBALL_KEY în GitHub Secrets pentru date despre jucători, statistici și indisponibilități."}
    data["matchIntelligence"]=analyses
    data["marketCatalog"]=[{"code":c,"name":name} for c,name in MARKETS]
    data["intelligenceUpdatedAt"]=datetime.datetime.now(datetime.timezone.utc).isoformat()
    FEED.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print("Match intelligence:",len(analyses),"matches;",len(MARKETS),"markets per match; API calls:",data.get("apiFootballIntelligence",{}).get("calls",0))
if __name__=="__main__": main()
