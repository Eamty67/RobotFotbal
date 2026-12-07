#!/usr/bin/env python3
"""Free-tier football data collector and conservative daily ticket builder.
All provider keys are optional GitHub Actions secrets. Missing data is never fabricated.
"""
import os, json, csv, io, time, math, urllib.request, urllib.parse
from datetime import datetime, timezone, date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)
TODAY = datetime.now(timezone.utc).date()
END = TODAY + timedelta(days=7)
UA = "AI-Hub-Fotbal/2.0 (+https://github.com/Eamty67/RobotFotbal)"
LAST_THERUNDOWN_REQUEST = 0.0

def get_json(url, headers=None, timeout=25):
    global LAST_THERUNDOWN_REQUEST
    if "therundown.io" in url:
        wait = 1.10 - (time.monotonic() - LAST_THERUNDOWN_REQUEST)
        if wait > 0: time.sleep(wait)
        LAST_THERUNDOWN_REQUEST = time.monotonic()
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))
def get_text(url):
    req=urllib.request.Request(url,headers={"User-Agent":UA})
    with urllib.request.urlopen(req,timeout=25) as r: return r.read().decode("utf-8-sig")
def is_forbidden_market(name, market_id=None):
    text=str(name or "").casefold()
    return str(market_id or "")=="2" or any(term in text for term in
        ("handicap","spread","correct score","exact score","winning margin"))

def safe_float(x):
    try: return float(str(x).replace(",", "."))
    except Exception: return None
def decimal_odds(price):
    """Convert TheRundown American prices to decimal odds."""
    p=safe_float(price)
    if p is None or p == 0: return None
    return 1 + (p/100 if p > 0 else 100/abs(p))
def american_to_prob(price):
    p=safe_float(price)
    if p is None or p == 0: return None
    return 100/(p+100) if p > 0 else abs(p)/(abs(p)+100)
def fetch_open_matchday():
    leagues = {
      "ENG_1_premier-league":"Premier League","ESP_1_la-liga":"La Liga","GER_1_bundesliga":"Bundesliga",
      "ITA_1_serie-a":"Serie A","FRA_1_ligue-1":"Ligue 1","NED_1_eredivisie":"Eredivisie",
      "POR_1_primeira-liga":"Primeira Liga","BEL_1_pro-league":"Belgian Pro League",
      "TUR_1_super-lig":"Süper Lig","GRE_1_super-league":"Super League Greece",
      "AUT_1_bundesliga":"Austrian Bundesliga","SUI_1_super-league":"Swiss Super League",
      "DEN_1_superliga":"Danish Superliga","SCO_1_premiership":"Scottish Premiership",
      "CZE_1_chance-liga":"Czech First League","CRO_1_hnl":"Croatian HNL",
      "POL_1_ekstraklasa":"Polish Ekstraklasa","ROU_1_liga-1":"Romanian Liga 1",
      "UKR_1_premier-league":"Ukrainian Premier League",
      "UEFA_1_champions-league":"UEFA Champions League","UEFA_1_europa-league":"UEFA Europa League",
      "UEFA_1_conference-league":"UEFA Conference League"
    }
    fixtures=[]; results=[]; downloaded=0
    for code,name in leagues.items():
      for kind,target in (("fixtures",fixtures),("results",results)):
        url=f"https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/{code}/{kind}_2627.csv"
        try: rows=list(csv.DictReader(io.StringIO(get_text(url))))
        except Exception as e: print("OpenMatchday skip",code,kind,str(e)); continue
        downloaded+=1
        for row in rows:
          try: d=date.fromisoformat((row.get("date") or "")[:10])
          except Exception: continue
          h=(row.get("home") or "").strip(); a=(row.get("away") or "").strip()
          if not h or not a: continue
          if kind=="fixtures" and TODAY <= d <= END:
            target.append({"date":d.isoformat(),"time":row.get("time",""),"home":h,"away":a,"competition":name,"source":"Open Matchday"})
          elif kind=="results" and TODAY-timedelta(days=540) <= d < TODAY:
            target.append({"date":d.isoformat(),"home":h,"away":a,"competition":name,
              "homeGoals":row.get("ft_home") or None,"awayGoals":row.get("ft_away") or None,
              "halfHome":row.get("ht_home") or None,"halfAway":row.get("ht_away") or None,
              "cornersHome":row.get("home_corners") or None,"cornersAway":row.get("away_corners") or None,
              "yellowHome":row.get("home_yellow") or None,"yellowAway":row.get("away_yellow") or None,
              "shotsHome":row.get("home_shots") or None,"shotsAway":row.get("away_shots") or None,
              "source":row.get("source") or "Open Matchday"})
    return fixtures,results,downloaded

def fetch_api_football():
    key=os.getenv("API_FOOTBALL_KEY") or os.getenv("APISPORTS_KEY")
    if not key: return [],[],[]
    base="https://v3.football.api-sports.io"
    headers={"x-apisports-key":key}
    q=urllib.parse.urlencode({"from":TODAY.isoformat(),"to":END.isoformat(),"timezone":"Europe/Bucharest"})
    payload=get_json(base+"/fixtures?"+q,headers)
    fixtures=[]; odds=[]; predictions=[]
    for item in payload.get("response",[]):
      fx=item.get("fixture",{}); teams=item.get("teams",{}); league=item.get("league",{})
      home=(teams.get("home") or {}).get("name"); away=(teams.get("away") or {}).get("name")
      if not home or not away: continue
      dt=fx.get("date","")
      fixtures.append({"date":dt[:10],"time":dt[11:16],"home":home,"away":away,
        "competition":league.get("name",""),"fixtureId":fx.get("id"),
        "homeTeamId":(teams.get("home") or {}).get("id"),"awayTeamId":(teams.get("away") or {}).get("id"),
        "leagueId":league.get("id"),"season":league.get("season"),"source":"API-Football"})
    # API-Football returns 10 odds fixtures per page; paginate up to four pages per date.
    # This keeps the daily total below the 100-request Free quota after model enrichment.
    for day in range(8):
      d=(TODAY+timedelta(days=day)).isoformat()
      try:
        for page in range(1,5):
          data=get_json(base+"/odds?"+urllib.parse.urlencode({"date":d,"page":page}),headers)
          for row in data.get("response",[]):
            fx=row.get("fixture",{}); teams=row.get("teams",{})
            home=(teams.get("home") or {}).get("name"); away=(teams.get("away") or {}).get("name")
            for book in row.get("bookmakers",[]):
              for market in book.get("bets",[]):
                if is_forbidden_market(market.get("name")): continue
                for value in market.get("values",[]):
                  odd=safe_float(value.get("odd"))
                  if odd and odd>1:
                    odds.append({"date":d,"home":home,"away":away,"market":market.get("name"),
                      "selection":value.get("value"),"odds":odd,"bookmaker":book.get("name"),
                      "source":"API-Football"})
          paging=data.get("paging") or {}
          total_pages=int(paging.get("total") or 1)
          if page>=total_pages: break
      except Exception as e: print("API-Football odds skip",d,str(e))
    return fixtures,odds,predictions

def fetch_therundown():
    """Fetch TheRundown V2 soccer odds only for dates that actually have fixtures."""
    key=os.getenv("THERUNDOWN_API_KEY")
    if not key: return [],[]
    sports=[(11,"Premier League"),(12,"Ligue 1"),(13,"Bundesliga"),
            (14,"La Liga"),(15,"Serie A"),(16,"Champions League"),
            (33,"Europa League")]
    headers={"X-TheRundown-Key":key}
    ids=",".join(str(x[0]) for x in sports)
    try:
      date_payload=get_json("https://therundown.io/api/v2/sports/dates?"+
        urllib.parse.urlencode({"sport_ids":ids,"format":"epoch","exclude_canceled":"true"}),
        headers,timeout=12)
    except Exception as e:
      print("TheRundown dates error",str(e))
      return [],[]
    events=[]; odds=[]
    for sport_id,league in sports:
      body=date_payload.get(str(sport_id),{}) if isinstance(date_payload,dict) else {}
      stamps=body.get("dates",[]) if isinstance(body,dict) else []
      active_dates=[]
      for stamp in stamps or []:
        try:
          d=datetime.fromtimestamp(float(stamp),timezone.utc).date()
          if TODAY <= d <= END: active_dates.append(d.isoformat())
        except Exception: continue
      for d in sorted(set(active_dates)):
        all_market_ids=[]
        interval_ids=[]
        # Discover the provider's complete market catalog for this sport/date.
        # Fetch every listed market in bounded batches instead of hard-coding only
        # moneyline and totals; missing catalog entries are never fabricated.
        try:
          catalog=get_json(f"https://therundown.io/api/v2/sports/{sport_id}/markets/{d}?include_counts=1",headers,timeout=10)
          definitions=catalog if isinstance(catalog,list) else (catalog.get("markets") or catalog.get("response") or [])
          for definition in definitions:
            market_name=str(definition.get("name") or definition.get("market_name") or "").casefold()
            market_id=definition.get("id") or definition.get("market_id")
            if market_id is None or is_forbidden_market(market_name,market_id): continue
            market_id=str(market_id)
            if market_id not in all_market_ids: all_market_ids.append(market_id)
            if ("goal" in market_name or "total" in market_name) and any(x in market_name for x in ("range","interval","between")):
              interval_ids.append(market_id)
        except Exception as e:
          print("TheRundown market catalog unavailable",sport_id,d,str(e))
        if not all_market_ids: all_market_ids=["1","3"]
        try:
          payload={"events":[]}
          # Keep request URLs bounded while retrieving all catalogued main markets.
          chunks=[all_market_ids[i:i+12] for i in range(0,len(all_market_ids),12)]
          for market_chunk in chunks:
            params=urllib.parse.urlencode({
              "market_ids":",".join(market_chunk), "affiliate_ids":"19,22,23",
              "main_line":"true", "hide_closed":"true"
            })
            url=f"https://therundown.io/api/v2/sports/{sport_id}/events/{d}?{params}"
            chunk_data=get_json(url,headers,timeout=12)
            base_events={str(x.get("event_id")):x for x in payload.get("events",[])}
            for event in chunk_data.get("events",[]):
              eid=str(event.get("event_id"))
              if eid in base_events:
                base_events[eid].setdefault("markets",[]).extend(event.get("markets",[]))
              else:
                payload["events"].append(event)
                base_events[eid]=event
          # Fetch alternate goal-interval lines separately when catalogued.
          if interval_ids:
            extra_params=urllib.parse.urlencode({
              "market_ids":",".join(interval_ids[:20]), "affiliate_ids":"19,22,23",
              "main_line":"false", "hide_closed":"true"
            })
            extra_url=f"https://therundown.io/api/v2/sports/{sport_id}/events/{d}?{extra_params}"
            try:
              extra=get_json(extra_url,headers,timeout=12)
              base_events={str(x.get("event_id")):x for x in payload.get("events",[])}
              for extra_event in extra.get("events",[]):
                eid=str(extra_event.get("event_id"))
                if eid in base_events:
                  base_events[eid].setdefault("markets",[]).extend(extra_event.get("markets",[]))
                else:
                  payload.setdefault("events",[]).append(extra_event)
                  base_events[eid]=extra_event
            except Exception as e:
              print("TheRundown alternate goal-range prices unavailable",sport_id,d,str(e))
          for ev in payload.get("events",[]):
            teams=ev.get("teams") or []
            home_obj=next((x for x in teams if x.get("is_away") is False),None)
            away_obj=next((x for x in teams if x.get("is_away") is True),None)
            if not home_obj or not away_obj:
              if len(teams)<2: continue
              away_obj,home_obj=teams[0],teams[1]
            home=home_obj.get("name"); away=away_obj.get("name")
            if not home or not away: continue
            event_date=(ev.get("event_date") or d)[:10]
            events.append({"date":event_date,"home":home,"away":away,
              "competition":league,"eventId":ev.get("event_id"),"source":"TheRundown"})
            for market in ev.get("markets",[]):
              market_id=int(market.get("market_id") or 0)
              market_name=market.get("name") or ("moneyline" if market_id==1 else "total")
              if is_forbidden_market(market_name,market_id): continue
              for participant in market.get("participants",[]):
                participant_name=(participant.get("name") or participant.get("participant_name") or "").strip()
                for line in participant.get("lines",[]) or [{}]:
                  line_value=line.get("value")
                  for affiliate_id,price_obj in (line.get("prices") or {}).items():
                    if not isinstance(price_obj,dict) or price_obj.get("price") is None: continue
                    american=safe_float(price_obj.get("price"))
                    dec=decimal_odds(american)
                    if not dec or dec<1.01 or dec>100: continue
                    prob=american_to_prob(american)
                    if not prob: continue
                    selection=participant_name
                    if line_value not in (None,""): selection=f"{selection} {line_value}".strip()
                    odds.append({"date":event_date,"home":home,"away":away,
                      "market":market_name,"marketId":market_id,"selection":selection,
                      "odds":round(dec,4),"americanOdds":american,
                      "impliedProbability":prob,"bookmaker":str(affiliate_id),
                      "source":"TheRundown","eventId":ev.get("event_id")})
        except Exception as e:
          print("TheRundown skip",sport_id,d,str(e))
        time.sleep(1.05)
    return events,odds

def build_ticket(fixtures, odds):
    # Keep only verified, priced selections. No synthetic markets or fabricated odds.
    bymatch={}
    for o in odds:
      if not o.get("home") or not o.get("away") or not o.get("odds"): continue
      key=(o["date"],o["home"].casefold(),o["away"].casefold())
      price=safe_float(o.get("odds"))
      # Only verified decimal prices in the requested 1.10-1.50 range.
      if price is None or price < 1.10 or price > 1.50: continue
      market_id=o.get("marketId")
      market_name=(o.get("market") or "").lower()
      if market_id == 2 or "spread" in market_name or "handicap" in market_name: continue
      p=o.get("impliedProbability")
      if not p: p=1/price
      # Bookmaker margin is not removed without the complete market; conservative haircut.
      p=max(0.01,min(0.99,p*0.97))
      row={**o,"estimatedProbability":round(p,5)}
      bymatch.setdefault(key,[]).append(row)
    candidates=[]
    for f in fixtures:
      key=(f["date"],f["home"].casefold(),f["away"].casefold())
      for o in bymatch.get(key,[]):
        if o["estimatedProbability"]>=0.64:
          candidates.append({**o,"competition":f.get("competition") or o.get("competition"),
            "home":f["home"],"away":f["away"]})
    # One selection per match; choose highest estimated probability. Then choose 12-15.
    best={}
    for c in candidates:
      k=(c["date"],c["home"].casefold(),c["away"].casefold())
      if k not in best or c["estimatedProbability"]>best[k]["estimatedProbability"]: best[k]=c
    ordered=sorted(best.values(),key=lambda x:(-x["estimatedProbability"],x["date"]))
    ticket=ordered[:15] if len(ordered)>=12 else []
    joint=math.prod(x["estimatedProbability"] for x in ticket) if ticket else None
    return {"createdAt":datetime.now(timezone.utc).isoformat(),"status":"candidate" if ticket else "insufficient_verified_selections",
      "requiredSelections":"12-15","selections":ticket,
      "estimatedJointProbability":round(joint,6) if joint is not None else None,
      "note":"Estimare orientativă din prețuri de piață ajustate conservator; selecțiile nu sunt independente în mod garantat. Nu este promisiune de câștig."}

def main():
    old={}
    hist_path=DATA/"learning-history.json"
    if hist_path.exists():
      try: old=json.loads(hist_path.read_text(encoding="utf-8"))
      except Exception: old={}
    previous_feed={}
    feed_path=DATA/"football-data.json"
    if feed_path.exists():
      try: previous_feed=json.loads(feed_path.read_text(encoding="utf-8"))
      except Exception: previous_feed={}
    previous_intelligence=previous_feed.get("matchIntelligence",{})
    om_f,results,om_count=fetch_open_matchday()
    api_f,api_odds,_=fetch_api_football()
    tr_f,tr_odds=fetch_therundown()
    # Deduplicate fixtures by date/home/away, prefer richer API fixture details.
    fixtures={}
    for f in om_f+tr_f+api_f:
      k=(f["date"],f["home"].casefold(),f["away"].casefold())
      fixtures[k]={**fixtures.get(k,{}),**f}
    odds=api_odds+tr_odds
    ticket=build_ticket(list(fixtures.values()),odds)
    # Resolve yesterday's previous ticket from actual final scores in the public results feed.
    results_map={(r["date"],r["home"].casefold(),r["away"].casefold()):r for r in results}
    previous=old.get("currentTicket",{})
    settled=[]
    for p in previous.get("selections",[]):
      k=(p.get("date"),p.get("home","").casefold(),p.get("away","").casefold())
      r=results_map.get(k)
      if r and r.get("homeGoals") is not None and r.get("awayGoals") is not None:
        # Settle only markets whose outcome can be derived safely from final scores.
        market=(p.get("market") or "").lower(); selection=(p.get("selection") or "").lower().strip()
        hg=int(r["homeGoals"]); ag=int(r["awayGoals"]); total=hg+ag
        home_name=(p.get("home") or "").casefold().strip()
        away_name=(p.get("away") or "").casefold().strip()
        outcome=None
        if "moneyline" in market or market in ("1x2","match winner","match result"):
          if "draw" in selection or selection in ("x","egal"): outcome=(hg==ag)
          elif "home" in selection or selection==home_name: outcome=(hg>ag)
          elif "away" in selection or selection==away_name: outcome=(ag>hg)
        elif "double chance" in market:
          if "1x" in selection: outcome=(hg>=ag)
          elif "x2" in selection: outcome=(ag>=hg)
          elif "12" in selection: outcome=(hg!=ag)
        elif ("total" in market or "over" in selection or "under" in selection) and ("over" in selection or "under" in selection):
          import re
          match_line=re.search(r"(?:over|under)\s*([0-9]+(?:[.,][0-9]+)?)",selection)
          if match_line:
            line=float(match_line.group(1).replace(",","."))
            if total==line: outcome=None
            else: outcome=total>line if "over" in selection else total<line
        elif "both teams" in market or "btts" in market or "both teams" in selection:
          if selection in ("yes","da"): outcome=(hg>0 and ag>0)
          elif selection in ("no","nu"): outcome=not (hg>0 and ag>0)
        if outcome is not None:
          settled.append({"match":p.get("home")+" - "+p.get("away"),"market":p.get("market"),"selection":p.get("selection"),"won":bool(outcome),"score":f"{hg}-{ag}"})
    history=old.get("history",[])+([{"date":TODAY.isoformat(),"settled":settled}] if settled else [])
    history=history[-365:]
    payload={"generatedAt":datetime.now(timezone.utc).isoformat(),"window":{"from":TODAY.isoformat(),"to":END.isoformat()},
      "sources":{"Open Matchday":{"fixtures":len(om_f),"results":len(results),"competitionsDownloaded":om_count},
       "API-Football":{"enabled":bool(os.getenv("API_FOOTBALL_KEY") or os.getenv("APISPORTS_KEY")),"fixtures":len(api_f),"odds":len(api_odds)},
       "TheRundown":{"enabled":bool(os.getenv("THERUNDOWN_API_KEY")),"fixtures":len(tr_f),"odds":len(tr_odds)}},
      "fixtures":sorted(fixtures.values(),key=lambda x:(x["date"],x.get("time",""))),
      "results":results,"odds":odds,"ticket":ticket,"previousMatchIntelligence":previous_intelligence,
      "learning":{"settledSelections":settled,"history":history}}
    (DATA/"football-data.json").write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    learning_payload={"history":history,"currentTicket":ticket,
      "modelEvaluations":old.get("modelEvaluations",[]),"modelCalibration":old.get("modelCalibration",{})}
    (DATA/"learning-history.json").write_text(json.dumps(learning_payload,ensure_ascii=False,indent=2),encoding="utf-8")
    print("Fixtures",len(fixtures),"results",len(results),"odds",len(odds),"ticket legs",len(ticket["selections"]),"joint",ticket["estimatedJointProbability"])
if __name__=="__main__": main()
