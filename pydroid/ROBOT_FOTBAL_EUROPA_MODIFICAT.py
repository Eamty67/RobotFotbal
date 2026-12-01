# -*- coding: utf-8 -*-
"""
ROBOT FOTBAL EUROPA - TheRundown API v2
Pydroid 3 + Kivy | cote reale | catalog complet piețe | generator beam-search | 6 bilete
Nu inventeaza meciuri, cote sau probabilitati.
"""
import os, json, time, math, re, html, threading, urllib.request, urllib.parse, urllib.error
from datetime import datetime, timezone, timedelta

API = "https://therundown.io/api/v2"
FD_API = "https://api.football-data.org/v4"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_FILE = os.path.join(BASE_DIR, "robot_fotbal_config.json")
TICKETS_FILE = os.path.join(BASE_DIR, "robot_fotbal_bilete_salvate.json")
CACHE_FILE = os.path.join(BASE_DIR, "robot_fotbal_cache.json")
API_INTERVAL = 1.15
MARKET_BATCH_SIZE = 12  # TheRundown accepts at most 12 market IDs per request.
NUMAR_BILETE = 6
COTA_MINIMA_BILET = 40.0
COTA_MINIMA_SELECTIE = 1.10
COTA_MAXIMA_SELECTIE = 1.50
_last_call = 0.0
_api_blocked_until = 0.0
_api_block_reason = ""

# Piețe pre-meci fotbal: 1X2, handicap, total. Casele din planul Free.
MARKET_IDS = ()  # gol: solicită toate piețele disponibile în răspunsul API
BOOKMAKERS = {"19": "DraftKings", "22": "BetMGM", "23": "FanDuel"}
AFFILIATE_IDS = tuple(BOOKMAKERS)
# ID-uri europene cunoscute TheRundown; orice ID trebuie să existe și în catalog.
KNOWN_EUROPE_IDS = {11, 12, 13, 14, 15, 16, 17}
EURO_TERMS = (
    "premier league", "epl", "championship", "fa cup", "efl cup", "carabao",
    "la liga", "laliga", "segunda", "copa del rey", "bundesliga", "dfb pokal",
    "serie a", "serie b", "coppa italia", "ligue 1", "ligue 2", "coupe de france",
    "champions league", "europa league", "conference league", "uefa", "eredivisie",
    "primeira liga", "liga portugal", "scottish", "super lig", "jupiler",
    "belgian pro", "allsvenskan", "eliteserien", "superligaen", "ekstraklasa",
    "hnl", "greek super", "league of ireland", "liga 1 romania", "superliga romania",
    "austrian bundesliga", "swiss super", "danish superliga", "czech first",
    "serbian super", "croatian first", "bulgarian first", "polish ekstraklasa",
    "portuguese league", "turkish super", "ukrainian premier", "euro qualifiers",
    "nations league", "european championship"
)
NON_EURO = (
    "mls", "major league soccer", "liga mx", "j1 league", "j-league", "a-league",
    "k league", "saudi", "brasileirao", "brasileiro", "libertadores",
    "sudamericana", "nfl", "ncaa", "rugby", "nwsl", "usl", "college"
)

def read_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default

def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)

def read_config():
    return read_json(CONFIG_FILE, {})

def save_config(cfg):
    write_json(CONFIG_FILE, cfg)

def api_json(url, key, timeout=35):
    global _last_call, _api_blocked_until, _api_block_reason
    now_mono = time.monotonic()
    if now_mono < _api_blocked_until:
        remaining = max(1, int(_api_blocked_until - now_mono))
        raise RuntimeError("TheRundown API este în pauză după HTTP 429. Reîncearcă peste {} secunde. {}".format(remaining, _api_block_reason))
    delay = API_INTERVAL - (now_mono - _last_call)
    if delay > 0:
        time.sleep(delay)
    _last_call = time.monotonic()
    req = urllib.request.Request(url, headers={
        "X-TheRundown-Key": key, "Accept": "application/json",
        "User-Agent": "RobotFotbalEuropa/2.0"
    })
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8", "replace")), dict(r.headers.items())
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")[:600]
        if e.code == 429:
            retry = e.headers.get("Retry-After") if e.headers else None
            wait = None
            if retry:
                try:
                    wait = max(1, int(float(retry)))
                except Exception:
                    try:
                        from email.utils import parsedate_to_datetime
                        wait = max(1, int((parsedate_to_datetime(retry) - datetime.now(timezone.utc)).total_seconds()))
                    except Exception:
                        wait = None
            if wait is None:
                m = re.search(r"(?:retry|reincerc|wait|încearcă).*?(\d+(?:\.\d+)?)\s*(?:sec|s)", body, re.I)
                wait = max(60, int(float(m.group(1)))) if m else 3600
            _api_blocked_until = time.monotonic() + wait
            _api_block_reason = "HTTP 429; limita furnizorului trebuie respectată."
            raise RuntimeError("TheRundown HTTP 429. Pauză automată {} secunde; nu se mai trimit cereri în acest interval.".format(wait))
        raise RuntimeError("TheRundown HTTP {}: {}".format(e.code, body))
    except urllib.error.URLError as e:
        raise RuntimeError("Conexiune TheRundown: {}".format(e.reason))

def fd_json(url, token, timeout=25):
    req = urllib.request.Request(url, headers={"X-Auth-Token": token, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8", "replace"))
    except Exception as e:
        raise RuntimeError("Football-Data.org: {}".format(str(e)[:250]))

def rows_of(data, keys):
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for k in keys:
            if isinstance(data.get(k), list):
                return data[k]
    return []

def load_cache():
    return read_json(CACHE_FILE, {"snapshots": {}, "catalog": {}, "last_dates": {}})

def save_cache(cache):
    write_json(CACHE_FILE, cache)

def cached_call(cache, cache_key, ttl, loader):
    item = cache.get("snapshots", {}).get(cache_key)
    now = time.time()
    if item and now - float(item.get("saved", 0)) < ttl:
        return item.get("data"), True
    data = loader()
    cache.setdefault("snapshots", {})[cache_key] = {"saved": now, "data": data}
    return data, False

def parse_dt(value):
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None

def decimal_odds(value):
    """TheRundown poate livra cote americane sau zecimale."""
    try:
        x = float(value)
        if not math.isfinite(x) or x == 0:
            return None
        if x >= 100:
            result = 1.0 + x / 100.0
        elif x <= -100:
            result = 1.0 + 100.0 / abs(x)
        elif 1.01 <= x < 100:
            result = x
        else:
            return None
        return result if math.isfinite(result) and result > 1.0 else None
    except (ValueError, TypeError, OverflowError):
        return None

def normalize_sport_catalog(data):
    catalog = {}
    for row in rows_of(data, ("sports", "data")):
        if not isinstance(row, dict):
            continue
        sid = row.get("sport_id", row.get("id"))
        name = str(row.get("name") or row.get("sport_name") or row.get("league_name") or "").strip()
        if sid is None or not name:
            continue
        try:
            sid = int(sid)
        except Exception:
            continue
        meta = " ".join(str(row.get(k) or "") for k in (
            "sport", "sport_type", "category", "group", "parent_name", "description"
        )).lower()
        text = (name + " " + meta).lower()
        if any(x in text for x in NON_EURO):
            continue
        # ID-urile oficiale europene sunt acceptate numai dacă sunt în catalog.
        # Pentru alte ligi, numele trebuie să identifice clar o competiție europeană.
        if sid in KNOWN_EUROPE_IDS or any(term in name.lower() for term in EURO_TERMS):
            catalog[sid] = name
    return catalog

def load_reference_catalogs(key, log, cache, force=False):
    cat = cache.setdefault("catalog", {})
    now = time.time()
    if not force and cat.get("sports") and now - cat.get("sports_saved", 0) < 86400:
        sports = cat["sports"]
    else:
        data, _ = api_json(API + "/sports", key)
        sports = normalize_sport_catalog(data)
        cat["sports"], cat["sports_saved"] = sports, now
    if not sports:
        raise RuntimeError("Catalogul TheRundown nu confirmă competiții europene de fotbal.")
    # Nu cerem /markets: ID-urile 1,2,3 sunt piețele pre-meci standard.
    books = dict(BOOKMAKERS)
    if force or not cat.get("affiliates") or now - cat.get("affiliates_saved", 0) >= 86400:
        try:
            data, _ = api_json(API + "/affiliates", key)
            found = {}
            for row in rows_of(data, ("affiliates", "data")):
                if not isinstance(row, dict):
                    continue
                aid = str(row.get("affiliate_id", row.get("id", "")))
                if aid in BOOKMAKERS:
                    found[aid] = BOOKMAKERS[aid]
            if found:
                cat["affiliates"] = found
                cat["affiliates_saved"] = now
        except Exception as e:
            log("Catalog case: {}".format(str(e)[:160]))
    if cat.get("affiliates"):
        books = {k: v for k, v in BOOKMAKERS.items() if k in cat["affiliates"]}
    if not books:
        raise RuntimeError("Casele 19/22/23 nu sunt disponibile în catalogul contului.")
    log("Competiții europene validate: {} | Case urmărite: {}".format(len(sports), ", ".join(books.values())))
    return sports, books

def get_event_teams(event):
    home = away = None
    teams = event.get("teams") or []
    for team in teams:
        if not isinstance(team, dict):
            continue
        name = team.get("name") or team.get("team_name")
        if team.get("is_away") is True:
            away = name
        elif team.get("is_away") is False:
            home = name
    names = [t.get("name") or t.get("team_name") for t in teams
             if isinstance(t, dict) and (t.get("name") or t.get("team_name"))]
    if not home and len(names) >= 1:
        home = names[0]
    if not away and len(names) >= 2:
        away = names[1]
    return home or event.get("home_team"), away or event.get("away_team")

def allowed_event(event, sport_name):
    fields = [sport_name]
    for key in ("sport", "sport_name", "league", "league_name", "competition", "competition_name"):
        val = event.get(key)
        if isinstance(val, dict):
            val = val.get("name", "")
        if val:
            fields.append(str(val))
    text = " ".join(fields).lower()
    return not any(term in text for term in NON_EURO)

def fetch_schedule(key, sport_ids, first_day, last_day, cache, force=False, log=None):
    """Citește calendarul TheRundown; dacă este gol/în alt format,
    programează verificarea directă a fiecărei zile pentru fiecare sport.
    Endpointul de evenimente rămâne sursa finală pentru existența meciurilor.
    """
    sport_ids = set(int(x) for x in sport_ids)
    key_cache = "dates:" + ",".join(map(str, sorted(sport_ids))) + ":" + first_day.isoformat() + ":" + last_day.isoformat()
    if force:
        cache.setdefault("snapshots", {}).pop(key_cache, None)
    data, hit = cached_call(cache, key_cache, 15 * 60, lambda: api_json(
        API + "/sports/dates?" + urllib.parse.urlencode({
            "sport_ids": ",".join(map(str, sorted(sport_ids))),
            "format": "epoch", "exclude_canceled": "true"
        }), key)[0])

    result = set()

    def add_date(sid, value):
        try:
            if isinstance(value, (int, float)) or str(value).strip().isdigit():
                dt = datetime.fromtimestamp(float(value), timezone.utc)
            else:
                dt = parse_dt(value)
            if dt and first_day <= dt.date() <= last_day:
                result.add((int(sid), dt.date().isoformat()))
        except Exception:
            return

    def consume(sid, obj):
        if sid not in sport_ids:
            return
        if isinstance(obj, dict):
            values = obj.get("dates") or obj.get("available_dates") or obj.get("event_dates") or []
            if not values and obj.get("date") is not None:
                values = [obj.get("date")]
        elif isinstance(obj, list):
            values = obj
        else:
            values = []
        for value in values:
            if isinstance(value, dict):
                value = value.get("date") or value.get("event_date") or value.get("timestamp") or value.get("start_time")
            if value is not None:
                add_date(sid, value)

    if isinstance(data, dict):
        # Formă documentată: {"sport_id": {"dates": [...]}}.
        for sid_raw, obj in data.items():
            try:
                sid = int(sid_raw)
            except Exception:
                continue
            consume(sid, obj)
        # Unele răspunsuri pot împacheta lista sub data/sports.
        if not result:
            nested = data.get("data") or data.get("sports")
            if isinstance(nested, list):
                for row in nested:
                    if not isinstance(row, dict):
                        continue
                    sid = row.get("sport_id", row.get("id"))
                    if sid is not None:
                        consume(int(sid), row)
            elif isinstance(nested, dict):
                for sid_raw, obj in nested.items():
                    try:
                        consume(int(sid_raw), obj)
                    except Exception:
                        continue
    elif isinstance(data, list):
        for row in data:
            if isinstance(row, dict):
                sid = row.get("sport_id", row.get("id"))
                if sid is not None:
                    consume(int(sid), row)

    if not result:
        # Fallback robust: nu presupunem că lipsa calendarului înseamnă lipsa meciurilor.
        # fetch_picks va interoga endpointul oficial /sports/{id}/events/{YYYY-MM-DD}.
        day = first_day
        while day <= last_day:
            for sid in sport_ids:
                result.add((sid, day.isoformat()))
            day += timedelta(days=1)
        if log:
            log("/sports/dates nu a returnat date utilizabile; verific direct {} competiții × {} zile.".format(
                len(sport_ids), (last_day - first_day).days + 1))
    elif log:
        log("Calendar TheRundown: {} combinații competiție/zi{}.".format(len(result), " (cache)" if hit else ""))

    return sorted(result, key=lambda x: (x[1], x[0]))

def market_is_forbidden(market_name):
    """Exclude explicit handicap/spread și correct-score/exact-score."""
    name = str(market_name or "").lower()
    forbidden = (
        "handicap", "spread", "asian handicap", "european handicap",
        "correct score", "correct-score", "exact score", "scorecast",
        "winning margin", "alternate spread", "player prop", "player points",
        "player rebounds", "player assists", "shots on target", "goalscorer",
        "anytime scorer", "first goalscorer", "last goalscorer", "corner",
        "corners", "booking points", "yellow cards", "red cards", "futures"
    )
    return any(term in name for term in forbidden)

def extract_event_picks(event, sport_id, sport_name, books, start_limit, end_limit):
    """Parsează complet schema V2: market -> participants -> lines -> prices."""
    eid = str(event.get("event_id") or event.get("id") or "")
    dt = parse_dt(event.get("event_date") or event.get("event_time") or event.get("start_time"))
    home, away = get_event_teams(event)
    if not eid or not dt or not (start_limit <= dt <= end_limit) or not home or not away:
        return []
    if not allowed_event(event, sport_name):
        return []
    base = {"event_id": eid, "sport_id": sport_id, "sport": sport_name,
            "home": str(home), "away": str(away), "start": dt.isoformat()}
    grouped = {}

    def as_rows(value):
        if isinstance(value, list):
            return value
        if isinstance(value, dict):
            return list(value.values())
        return []

    for market in as_rows(event.get("markets") or []):
        if not isinstance(market, dict):
            continue
        mid = str(market.get("market_id", market.get("id", "")))
        mname = str(market.get("name") or market.get("market_name") or
                    market.get("description") or "Piață {}".format(mid)).strip()
        # ID 2 este spread în catalogul standard, dar excluderea principală
        # se face după denumire pentru a nu elimina accidental alte piețe.
        if market_is_forbidden(mname) or (mid == "2" and not mname):
            continue
        period = str(market.get("period") or market.get("period_name") or "")
        participants = as_rows(market.get("participants") or [])
        for participant in participants:
            if not isinstance(participant, dict):
                continue
            outcome = str(participant.get("name") or participant.get("participant_name") or
                          participant.get("label") or participant.get("type") or "").strip()
            if not outcome:
                continue
            lines = participant.get("lines")
            if lines is None and participant.get("prices") is not None:
                lines = [{"value": participant.get("line"), "prices": participant.get("prices")}]
            for line in as_rows(lines or []):
                if not isinstance(line, dict):
                    continue
                line_value = line.get("value", line.get("line"))
                line_key = "" if line_value is None else str(line_value)
                prices = line.get("prices") or {}
                if isinstance(prices, list):
                    price_rows = prices
                elif isinstance(prices, dict):
                    price_rows = []
                    for aid, info in prices.items():
                        if isinstance(info, dict):
                            row = dict(info)
                            row.setdefault("affiliate_id", aid)
                            price_rows.append(row)
                else:
                    price_rows = []
                for price_info in price_rows:
                    if not isinstance(price_info, dict) or price_info.get("closed_at"):
                        continue
                    aid = str(price_info.get("affiliate_id", price_info.get("affiliate", "")))
                    if aid not in books:
                        continue
                    odds = decimal_odds(price_info.get("price", price_info.get("odds")))
                    if odds is None or abs(odds - 0.0001) < 1e-8:
                        continue
                    group_key = (mid, mname, period, line_key, aid)
                    grouped.setdefault(group_key, []).append({
                        "outcome": outcome, "odds": odds, "market": mname,
                        "market_id": mid, "period": period, "line": line_key,
                        "bookmaker": books[aid], "affiliate_id": aid
                    })

    result = []
    for (mid, mname, period, line, aid), entries in grouped.items():
        unique = {}
        for entry in entries:
            old = unique.get(entry["outcome"])
            if old is None or entry["odds"] > old["odds"]:
                unique[entry["outcome"]] = entry
        # Fără minimum două rezultate comparabile nu calculăm o probabilitate
        # fără marjă și nu afișăm o probabilitate inventată.
        if len(unique) < 2:
            continue
        inv = {name: 1.0 / item["odds"] for name, item in unique.items()}
        total = sum(inv.values())
        if total <= 0:
            continue
        for outcome, item in unique.items():
            pick = dict(base)
            pick.update(item)
            pick["outcome"] = outcome
            pick["p"] = inv[outcome] / total
            pick["prob_method"] = "Fără marjă: aceeași casă, piață, perioadă și linie"
            result.append(pick)
    return result

def discover_market_ids(key, sport_id, date_str, cache, force=False):
    """Descoperă toate piețele publicate pentru competiția și data cerută."""
    cache_key = "market_catalog:{}:{}".format(sport_id, date_str)
    if force:
        cache.setdefault("snapshots", {}).pop(cache_key, None)

    def loader():
        url = API + "/sports/{}/markets/{}".format(
            urllib.parse.quote(str(sport_id), safe=""),
            urllib.parse.quote(str(date_str), safe=""))
        payload, _ = api_json(url, key)
        return payload

    data, hit = cached_call(cache, cache_key, 6 * 60 * 60, loader)
    rows = rows_of(data, ("markets", "market_definitions", "data"))
    ids, labels = [], {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        mid = row.get("market_id", row.get("id"))
        name = str(row.get("name") or row.get("market_name") or row.get("description") or "").strip()
        if mid is None:
            continue
        try:
            mid = int(mid)
        except (TypeError, ValueError):
            continue
        ids.append(mid)
        if name:
            labels[mid] = name
    return sorted(set(ids)), hit, labels

def fetch_picks(key, log, force=False):
    cache = load_cache()
    sports, books = load_reference_catalogs(key, log, cache, force=force)
    now = datetime.now(timezone.utc)
    # Include și meciurile de astăzi, nu doar zilele următoare.
    first = now.date()
    last = now.date() + timedelta(days=7)
    schedule = fetch_schedule(key, set(sports), first, last, cache, force=force, log=log)
    if not schedule:
        save_cache(cache)
        raise RuntimeError("TheRundown nu a publicat meciuri în următoarele 1–7 zile.")
    start_limit = datetime.combine(first, datetime.min.time(), timezone.utc)
    end_limit = datetime.combine(last, datetime.max.time(), timezone.utc)
    picks, event_count, cached_count, failed = [], set(), 0, []
    for sid, day in schedule:
        # Cache scurt pentru refresh normal; actualizarea forțată recitește direct API-ul.
        try:
            market_ids, market_cache_hit, market_labels = discover_market_ids(key, sid, day, cache, force=force)
            if market_ids:
                log("{} {}: {} ID-uri de piață publicate{}: {}.".format(
                    sports[sid], day, len(market_ids), " (cache)" if market_cache_hit else " (API)",
                    " | ".join("{}={}".format(mid, market_labels.get(mid, "denumire indisponibilă"))
                               for mid in market_ids)))
            else:
                log("{} {}: catalogul piețelor nu a returnat ID-uri; cer piețele implicite ale evenimentului.".format(
                    sports[sid], day))
        except Exception as market_error:
            market_ids, market_labels = [], {}
            log("Catalog piețe {} {} indisponibil: {}. Încerc toate piețele returnate implicit de eveniment.".format(
                sports[sid], day, str(market_error)[:140]))
        # API-ul acceptă maximum 12 market_ids per cerere. Cerem toate piețele
        # disponibile în loturi și reunim piețele fiecărui eveniment înainte de analiză.
        market_batches = ([market_ids[i:i + MARKET_BATCH_SIZE]
                           for i in range(0, len(market_ids), MARKET_BATCH_SIZE)]
                          if market_ids else [[]])
        merged_events = {}
        batch_errors = []
        for batch_no, market_batch in enumerate(market_batches, 1):
            market_signature = ",".join(map(str, market_batch)) if market_batch else "implicit"
            cache_key = "events:{}:{}:markets{}:books{}".format(
                sid, day, market_signature, "-".join(AFFILIATE_IDS))

            def loader(sid=sid, day=day, market_batch=market_batch):
                params = {
                    "affiliate_ids": ",".join(AFFILIATE_IDS),
                    "main_line": "false", "hide_closed": "true"
                }
                if market_batch:
                    params["market_ids"] = ",".join(map(str, market_batch))
                url = "{}/sports/{}/events/{}?{}".format(
                    API, sid, day, urllib.parse.urlencode(params))
                payload, _ = api_json(url, key)
                if not isinstance(payload, dict):
                    raise RuntimeError("Răspuns evenimente invalid.")
                return payload.get("events") or []

            try:
                if force:
                    cache.setdefault("snapshots", {}).pop(cache_key, None)
                batch_events, hit = cached_call(cache, cache_key, 900, loader)
                if hit:
                    cached_count += 1
                for event in batch_events:
                    if not isinstance(event, dict):
                        continue
                    eid = str(event.get("event_id") or event.get("id") or "")
                    if not eid:
                        continue
                    if eid not in merged_events:
                        merged = dict(event)
                        merged["markets"] = []
                        merged_events[eid] = merged
                    target = merged_events[eid]
                    known = {
                        (str(m.get("market_id", "")), str(m.get("period", "")),
                         str(m.get("name") or m.get("market_name") or ""))
                        for m in target.get("markets", []) if isinstance(m, dict)
                    }
                    for market in event.get("markets") or []:
                        if not isinstance(market, dict):
                            continue
                        market_key = (
                            str(market.get("market_id", "")),
                            str(market.get("period", "")),
                            str(market.get("name") or market.get("market_name") or "")
                        )
                        if market_key not in known:
                            target["markets"].append(market)
                            known.add(market_key)
                log("{} {}: lot piețe {}/{} | evenimente primite: {}{}.".format(
                    sports[sid], day, batch_no, len(market_batches), len(batch_events),
                    " (cache)" if hit else " (API)"))
            except Exception as exc:
                message = "{} {} lot {}/{}: {}".format(
                    sports.get(sid, sid), day, batch_no, len(market_batches), str(exc)[:160])
                batch_errors.append(message)
                failed.append(message)
                log("Eroare " + message)
                # After HTTP 429 the API client blocks further requests; do not retry.
                if time.monotonic() < _api_blocked_until:
                    break

        log("{} {}: {} evenimente reunite din {} loturi de piețe.".format(
            sports[sid], day, len(merged_events), len(market_batches)))
        for event in merged_events.values():
            event_picks = extract_event_picks(event, sid, sports[sid], books, start_limit, end_limit)
            if event_picks:
                event_count.add(str(event.get("event_id") or event.get("id")))
                picks.extend(event_picks)
        if batch_errors and not merged_events:
            log("Nu s-a putut încărca niciun lot pentru {} {}.".format(sports[sid], day))
    save_cache(cache)
    # O singură selecție pe aceeași combinație eveniment/piață/linie/rezultat.
    unique = {}
    for pick in picks:
        key_id = (pick["event_id"], pick["market_id"], pick.get("period", ""), pick["line"], pick["outcome"])
        old = unique.get(key_id)
        if old is None or pick["p"] > old["p"]:
            unique[key_id] = pick
    picks = list(unique.values())
    picks.sort(key=lambda p: (p["p"], p["odds"]), reverse=True)
    market_names = sorted({str(p.get("market", "")).strip() for p in picks if p.get("market")})
    log("Meciuri cu cote: {} | selecții: {} | piețe distincte returnate: {} | cache: {} | case: {}".format(
        len(event_count), len(picks), len(market_names), cached_count, len(books)))
    if len(market_names) < 40:
        log("ATENȚIE: API-ul a furnizat doar {} piețe distincte eligibile; nu declar 40 dacă nu există în răspuns.".format(len(market_names)))
    interval_terms = ("1-3", "1–3", "1-4", "1–4", "1-5", "1–5", "2-4", "2–4", "2-5", "2–5", "2-6", "2–6", "3-5", "3–5", "3-6", "3–6")
    interval_picks = [p for p in picks if any(x in (str(p.get("outcome", "")) + " " + str(p.get("market", ""))).lower() for x in interval_terms)]
    psf_picks = [p for p in picks if any(x in (str(p.get("market", "")) + " " + str(p.get("outcome", ""))).lower() for x in ("half time/full time", "half-time/full-time", "halftime/fulltime", "ht/ft", "pauză/final", "pauza/final", "half time result"))]
    log("Intervale goluri returnate efectiv de API: {} selecții.".format(len(interval_picks)))
    log("PSF (pauză/final) returnat efectiv de API: {} selecții.".format(len(psf_picks)))
    log("Catalog piețe efectiv returnate în cote: {}.".format(" | ".join(market_names) if market_names else "niciuna"))
    if not picks and failed:
        raise RuntimeError("Nu s-au putut prelua cote. " + " | ".join(failed[:3]))
    return picks

def normalize_team(name):
    import unicodedata, re
    value = unicodedata.normalize("NFKD", str(name or "").lower())
    value = "".join(c for c in value if not unicodedata.combining(c))
    value = re.sub(r"[^a-z0-9]+", " ", value).strip()
    words = [w for w in value.split() if w not in ("fc", "cf", "afc", "sc", "club", "the")]
    return " ".join(words)

def football_data_analysis(token, picks, log):
    """Adaugă forma ultimelor meciuri din competițiile europene accesibile."""
    if not token:
        log("Football-Data.org: cheia opțională nu este configurată; istoricul rămâne indisponibil.")
        return
    today = datetime.now(timezone.utc).date()
    date_from = (today - timedelta(days=180)).isoformat()
    date_to = today.isoformat()
    codes = ("PL", "ELC", "BL1", "SA", "PD", "FL1", "DED", "PPL", "CL")
    all_matches, last_call = [], 0.0
    try:
        comp_data = fd_json(FD_API + "/competitions", token)
        available = {str(x.get("code", "")).upper() for x in comp_data.get("competitions", [])
                     if isinstance(x, dict)}
        selected = [c for c in codes if c in available]
        if not selected:
            raise RuntimeError("Contul nu expune competiții europene.")
        log("Football-Data.org: " + ", ".join(selected))
        for code in selected:
            wait = 6.2 - (time.monotonic() - last_call)
            if last_call and wait > 0:
                time.sleep(wait)
            query = urllib.parse.urlencode({"dateFrom": date_from, "dateTo": date_to, "status": "FINISHED"})
            payload = fd_json(FD_API + "/competitions/{}/matches?{}".format(code, query), token)
            last_call = time.monotonic()
            all_matches.extend(payload.get("matches", []))
        by_team, h2h = {}, {}
        for match in all_matches:
            home = (match.get("homeTeam") or {}).get("name")
            away = (match.get("awayTeam") or {}).get("name")
            score = (match.get("score") or {}).get("fullTime") or {}
            hs, aws = score.get("home"), score.get("away")
            if not home or not away or not isinstance(hs, int) or not isinstance(aws, int):
                continue
            hk, ak = normalize_team(home), normalize_team(away)
            date = match.get("utcDate", "")
            by_team.setdefault(hk, []).append((date, "V" if hs > aws else "E" if hs == aws else "Î", hs, aws))
            by_team.setdefault(ak, []).append((date, "V" if aws > hs else "E" if hs == aws else "Î", aws, hs))
            h2h.setdefault(tuple(sorted((hk, ak))), []).append(
                "{} {}-{} {}".format(home, hs, aws, away))
        for values in by_team.values():
            values.sort(key=lambda x: x[0], reverse=True)
        for values in h2h.values():
            values.reverse()
        for pick in picks:
            h = normalize_team(pick.get("home"))
            a = normalize_team(pick.get("away"))
            def form(team):
                rows = by_team.get(team, [])[:5]
                if not rows:
                    return "Istoric indisponibil"
                w = sum(1 for x in rows if x[1] == "V")
                d = sum(1 for x in rows if x[1] == "E")
                l = len(rows) - w - d
                gf, ga = sum(x[2] for x in rows), sum(x[3] for x in rows)
                return "{} meciuri: {}V {}E {}Î | {}-{}".format(len(rows), w, d, l, gf, ga)
            pick["fd_home_form"] = form(h)
            pick["fd_away_form"] = form(a)
            direct = h2h.get(tuple(sorted((h, a))), [])[-5:]
            pick["fd_h2h"] = "; ".join(direct) if direct else "Fără confruntări directe în istoricul disponibil"
        log("Football-Data.org: istoric încărcat pentru {} meciuri.".format(len(all_matches)))
    except Exception as exc:
        log("Football-Data.org: {}".format(str(exc)[:220]))

def add_market_analysis(pick):
    odds = float(pick.get("odds", 0) or 0)
    p = float(pick.get("p", 0) or 0)
    # Probabilitatea implicită brută este 1/cotă; p este probabilitatea
    # normalizată fără marjă din toate rezultatele aceleiași piețe/linii/case.
    pick["implied_probability"] = 1.0 / odds if odds > 1 else 0.0
    pick["fair_probability"] = p
    pick["probability_difference"] = (p - pick["implied_probability"]) * 100

def ticket_stats(ticket):
    if not ticket:
        return 0.0, 0.0
    return (math.prod(float(x["odds"]) for x in ticket),
            math.prod(float(x["p"]) for x in ticket))

def market_family(pick):
    """Grupează piețele reale pentru a evita ca un singur tip să domine biletele."""
    market = str(pick.get("market", "")).lower()
    outcome = str(pick.get("outcome", "")).lower()
    combined = market + " " + outcome
    if any(x in combined for x in ("moneyline", "1x2", "winner", "match result",
                                    "match odds", "câștigător", "castigator", "victorie")):
        return "Câștigător meci"
    if any(x in combined for x in ("double chance", "dublă șansă", "dubla sansa",
                                    "șansă dublă", "sansa dubla")):
        return "Șansă dublă"
    if re.search(r"(?<!\d)([0-9]+)\s*[-–]\s*([0-9]+)(?!\d)", outcome) or any(
        x in combined for x in ("goal range", "goals range", "interval goluri", "scor interval")):
        return "Intervale goluri"
    if any(x in combined for x in ("first half", "1st half", "1st-half", "second half",
                                    "2nd half", "2nd-half", "half time", "halftime",
                                    "prima repriz", "a doua repriz", "repriza")):
        return "Piețe reprize"
    if any(x in combined for x in ("total", "over", "under", "peste", "sub", "goluri")):
        return "Peste/Sub goluri"
    return str(pick.get("market") or "Alte piețe").strip()

def candidate_pool(picks, used, min_odds=1.10, max_odds=1.50):
    """
    Păstrează cele mai bune alternative din fiecare meci și familie de piață.
    Nu elimină din start toate piețele unui meci în favoarea unei singure selecții.
    """
    best = {}
    for p in picks:
        try:
            odds = float(p.get("odds", 0) or 0)
            prob = float(p.get("fair_probability", p.get("p", 0)) or 0)
        except (TypeError, ValueError):
            continue
        eid = str(p.get("event_id") or "")
        if not eid or not p.get("bookmaker") or not (min_odds <= odds <= max_odds):
            continue
        if not (0 < prob < 1) or used.get(eid, 0) >= 3:
            continue
        family = market_family(p)
        key = (eid, family)
        efficiency = -math.log(max(1e-12, prob)) / max(1e-9, math.log(odds))
        old = best.get(key)
        if old is None:
            best[key] = p
        else:
            old_odds = float(old.get("odds", 0) or 0)
            old_prob = float(old.get("fair_probability", old.get("p", 0)) or 0)
            old_efficiency = -math.log(max(1e-12, old_prob)) / max(1e-9, math.log(old_odds))
            if (efficiency, -prob, -odds) < (old_efficiency, -old_prob, -old_odds):
                best[key] = p
    return sorted(best.values(), key=lambda p: (
        -math.log(max(1e-12, float(p.get("fair_probability", p.get("p", 0)) or 0)))
        / max(1e-9, math.log(float(p.get("odds", 1.01) or 1.01))),
        -float(p.get("fair_probability", p.get("p", 0)) or 0),
        -float(p.get("odds", 0) or 0)
    ))

def search_ticket(pool, low, high, min_legs=1, max_legs=None, used=None, beam_width=9000):
    """Caută combinații cu o selecție/meci; optimizează probabilitatea cumulată."""
    if max_legs is None:
        max_legs = len(pool)
    max_legs = min(max_legs, len(pool), 30)
    if not pool or max_legs < min_legs:
        return []
    # Beam cu stări ordonate după log(probabilitate), fără limită fixă de 18 selecții.
    beam = [(0.0, 0.0, tuple())]  # log cotă, log probabilitate, indici
    solutions = []
    log_low, log_high = math.log(low), math.log(high)
    for depth in range(1, max_legs + 1):
        expanded = []
        for log_odds, log_prob, indices in beam:
            start = indices[-1] + 1 if indices else 0
            for i in range(start, len(pool)):
                p = pool[i]
                new_lo = log_odds + math.log(float(p["odds"]))
                if new_lo > log_high:
                    continue
                new_lp = log_prob + math.log(max(1e-12, float(p["p"])))
                new_indices = indices + (i,)
                state = (new_lo, new_lp, new_indices)
                if depth >= min_legs and log_low <= new_lo <= log_high:
                    solutions.append(state)
                if depth < max_legs and new_lo < log_low:
                    expanded.append(state)
        if not expanded:
            break
        # Păstrăm stări distribuite pe intervalul cotelor și cu probabilitate ridicată.
        expanded.sort(key=lambda s: (s[1], -abs((log_low + log_high) / 2 - s[0])), reverse=True)
        beam = expanded[:beam_width]
    if not solutions:
        return []
    solutions.sort(key=lambda s: (s[1], -len(s[2]), -abs((log_low + log_high) / 2 - s[0])), reverse=True)
    return [pool[i] for i in solutions[0][2]]

def build_target_ticket(picks, used, low, high, min_legs=1, max_legs=None):
    """Caută o combinație validă prin beam-search pe evenimente distincte."""
    pool = candidate_pool(picks, used, COTA_MINIMA_SELECTIE, COTA_MAXIMA_SELECTIE)
    limit = min(30, max_legs if max_legs is not None else 30)
    if not pool or limit < min_legs:
        return []

    # Maximum 5 alternative reale pentru fiecare meci; alegerea finală este
    # făcută global, nu printr-o selecție lacomă care poate rata cota 40.
    by_event = {}
    for pick in pool:
        eid = str(pick.get("event_id") or "")
        if not eid or used.get(eid, 0) >= 3:
            continue
        by_event.setdefault(eid, []).append(pick)

    events = []
    for eid, options in by_event.items():
        options.sort(key=lambda p: (
            -math.log(max(1e-12, float(p.get("p", 0) or 0)))
            / max(1e-9, math.log(float(p.get("odds", 1.01) or 1.01))),
            -float(p.get("p", 0) or 0)
        ))
        events.append(options[:5])
    events.sort(key=lambda opts: max(float(p.get("odds", 1.0)) for p in opts), reverse=True)

    log_low, log_high = math.log(float(low)), math.log(float(high))
    # state = (log odds, log probability, picks tuple)
    beam = [(0.0, 0.0, tuple())]
    beam_width = 7000
    bucket_width = 0.035

    for options in events:
        expanded = list(beam)
        for log_odds, log_prob, chosen in beam:
            if len(chosen) >= limit or log_odds >= log_low:
                continue
            for pick in options:
                odds = float(pick.get("odds", 0) or 0)
                prob = float(pick.get("p", 0) or 0)
                if not (COTA_MINIMA_SELECTIE <= odds <= COTA_MAXIMA_SELECTIE and 0 < prob < 1):
                    continue
                new_lo = log_odds + math.log(odds)
                if new_lo > log_high:
                    continue
                new_lp = log_prob + math.log(prob)
                expanded.append((new_lo, new_lp, chosen + (pick,)))

        # Păstrează cele mai bune stări în fiecare bandă de cotă, pentru ca
        # soluțiile apropiate de 40 să nu fie eliminate de cele cu cote mici.
        buckets = {}
        for state in expanded:
            lo, lp, selected = state
            if len(selected) > limit:
                continue
            bucket = (len(selected), int(lo / bucket_width))
            old = buckets.get(bucket)
            if old is None or lp > old[1]:
                buckets[bucket] = state
        beam = sorted(buckets.values(), key=lambda s: (s[1], s[0]), reverse=True)[:beam_width]
        if not beam:
            break

    solutions = [s for s in beam
                 if min_legs <= len(s[2]) <= limit and log_low <= s[0] <= log_high]
    if not solutions:
        # Beam-ul poate fi strâns; încearcă o construcție de rezervă cu
        # eficiență bună, dar fără să dubleze vreun meci.
        ranked = sorted(pool, key=lambda p: (
            -math.log(max(1e-12, float(p.get("p", 0) or 0)))
            / max(1e-9, math.log(float(p.get("odds", 1.01) or 1.01)))
        ))
        ticket, total = [], 1.0
        seen = set()
        for pick in ranked:
            eid = str(pick.get("event_id") or "")
            odds = float(pick.get("odds", 0) or 0)
            if not eid or eid in seen or used.get(eid, 0) >= 3 or len(ticket) >= limit:
                continue
            if total * odds > float(high):
                continue
            ticket.append(pick)
            seen.add(eid)
            total *= odds
            if total >= float(low):
                break
        if total < float(low):
            return []
    else:
        solutions.sort(key=lambda s: (s[1], -len(s[2])), reverse=True)
        ticket = list(solutions[0][2])

    for pick in ticket:
        eid = str(pick["event_id"])
        used[eid] = used.get(eid, 0) + 1
    return ticket

def build_safe_minimum_ticket(picks, used, target_odds=50.0, min_odds=1.10, max_odds=1.50):
    """Build from the highest fair-probability picks; never exceed 30 matches."""
    pool = candidate_pool(picks, used, min_odds, max_odds)
    ticket = []
    total_odds = 1.0
    for pick in pool:
        if len(ticket) >= 30:
            break
        ticket.append(pick)
        total_odds *= float(pick["odds"])
        if total_odds >= float(target_odds):
            break
    if total_odds < float(target_odds):
        return []
    for pick in ticket:
        eid = pick["event_id"]
        used[eid] = used.get(eid, 0) + 1
    return ticket

def make_sixth_ticket(picks):
    """Bilet 6: 10–15 meciuri distincte, cotă totală 40–100, șansă cumulată maximă."""
    best = {}
    for p in picks:
        eid = p.get("event_id")
        if not eid or not (0 < float(p.get("p", 0)) < 1) or float(p.get("odds", 0)) <= 1.0:
            continue
        old = best.get(eid)
        if old is None or float(p["p"]) > float(old["p"]):
            best[eid] = p
    pool = sorted(best.values(), key=lambda p: float(p["p"]), reverse=True)
    ticket = search_ticket(pool, 50.0, 100.0, 1, 30, beam_width=16000)
    if not ticket:
        return [], "Nu există o combinație reală de maximum 30 meciuri distincte cu o cotă totală între 50 și 100. Nu se inventează selecții."
    return ticket, "Maximum 30 meciuri distincte; cotă totală 50–100; combinația cu probabilitatea cumulată estimată cea mai mare găsită."

def load_tickets():
    return read_json(TICKETS_FILE, {"tickets": []})

def save_tickets(data):
    write_json(TICKETS_FILE, data)

def telegram_plain_text(message):
    """Transformă markup-ul Kivy în text simplu, lizibil în Telegram."""
    text = re.sub(r"\[/?b\]", "", str(message))
    text = re.sub(r"\[color=[^\]]+\]", "", text)
    text = text.replace("[/color]", "")
    text = text.replace("\r", "")
    return text.strip()


def telegram_send(cfg, message):
    token, chat = cfg.get("telegram_token", "").strip(), cfg.get("telegram_chat_id", "").strip()
    if not token or not chat:
        raise RuntimeError("Lipsesc tokenul Telegram sau Chat ID.")
    url = "https://api.telegram.org/bot{}/sendMessage".format(token)
    # Telegram nu permite culori arbitrare pentru textul botului; păstrăm
    # indicatorii emoji și împărțim raportul în mesaje fără să-l trunchiem.
    clean = telegram_plain_text(message)
    lines = clean.splitlines() or ["Raport fără conținut."]
    chunks, current = [], ""
    for line in lines:
        candidate = line if not current else current + "\n" + line
        if len(candidate) > 3900 and current:
            chunks.append(current)
            current = line
        else:
            current = candidate
        if len(current) > 3900:
            # Protecție pentru un singur rând neobișnuit de lung.
            chunks.extend(current[i:i + 3900] for i in range(0, len(current), 3900))
            current = ""
    if current:
        chunks.append(current)
    for chunk in chunks:
        body = urllib.parse.urlencode({"chat_id": chat, "text": chunk,
                                       "disable_web_page_preview": "true"}).encode()
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=25) as r:
            result = json.loads(r.read().decode("utf-8", "replace"))
        if not result.get("ok"):
            raise RuntimeError(result.get("description", "Telegram error"))

def event_score(key, event_id):
    data, _ = api_json(API + "/events/{}?affiliate_ids=0".format(
        urllib.parse.quote(str(event_id))), key)
    events = data.get("events", []) if isinstance(data, dict) else []
    return events[0] if events else None

def final_score_status(event):
    if not event:
        return None
    score = event.get("score") or {}
    status = str(score.get("event_status") or event.get("event_status") or event.get("status") or "").lower()
    if not any(x in status for x in ("final", "complete", "finished", "ended")):
        return None
    home, away = score.get("score_home"), score.get("score_away")
    if home is None or away is None:
        return None
    try:
        return int(home), int(away)
    except Exception:
        return None

def settle_pick(pick, hs, aws):
    market = str(pick.get("market", "")).lower()
    outcome = str(pick.get("outcome", "")).strip().lower()
    line = pick.get("line")
    try:
        line = float(line) if line not in (None, "") else None
    except Exception:
        line = None
    home, away = str(pick.get("home", "")).lower(), str(pick.get("away", "")).lower()
    winner = "home" if hs > aws else "away" if aws > hs else "draw"
    if pick.get("market_id") == "1" or any(x in market for x in ("moneyline", "1x2", "winner")):
        if outcome in (home, "home", "1"):
            return "won" if winner == "home" else "lost"
        if outcome in (away, "away", "2"):
            return "won" if winner == "away" else "lost"
        if outcome in ("draw", "tie", "x"):
            return "won" if winner == "draw" else "lost"
        return "unknown"
    # Scorul final nu este suficient pentru decontarea piețelor pe reprize.
    if any(x in market for x in ("first half", "1st half", "1st-half", "prima repriză", "prima repriza",
                                  "second half", "2nd half", "2nd-half", "a doua repriză", "a doua repriza",
                                  "half time", "halftime")):
        return "unknown"
    if any(x in market for x in ("total", "over/under", "goals range", "goal range", "interval goluri")):
        total = hs + aws
        # Interval de goluri: etichete de tip 1-3, 2–5 etc.
        interval = re.search(r"(?<!\d)([0-9]+)\s*[-–]\s*([0-9]+)(?!\d)", outcome)
        if interval:
            low, high = int(interval.group(1)), int(interval.group(2))
            return "won" if low <= total <= high else "lost"
        if line is None:
            return "unknown"
        if outcome.startswith("over") or outcome == "o":
            return "won" if total > line else "lost" if total < line else "push"
        if outcome.startswith("under") or outcome == "u":
            return "won" if total < line else "lost" if total > line else "push"
    if pick.get("market_id") == "2" or "handicap" in market or "spread" in market:
        if line is None:
            return "unknown"
        if outcome in (home, "home", "1"):
            margin = hs - aws + line
        elif outcome in (away, "away", "2"):
            margin = aws - hs + line
        else:
            return "unknown"
        return "won" if margin > 0 else "lost" if margin < 0 else "push"
    return "unknown"

# ---------------- KIVY UI ----------------
from kivy.app import App
from kivy.clock import Clock
from kivy.core.window import Window
from kivy.core.clipboard import Clipboard
from kivy.metrics import dp, sp
from kivy.uix.boxlayout import BoxLayout
from kivy.uix.button import Button
from kivy.uix.togglebutton import ToggleButton
from kivy.uix.label import Label
from kivy.uix.textinput import TextInput
from kivy.uix.scrollview import ScrollView
from kivy.uix.popup import Popup
from kivy.uix.gridlayout import GridLayout
from kivy.uix.tabbedpanel import TabbedPanel, TabbedPanelItem
from kivy.utils import get_color_from_hex

C = {"bg":"#081426","panel":"#14243d","text":"#f5f8ff","muted":"#b7c7df",
     "green":"#00a878","blue":"#1677ff","purple":"#9b4dff","orange":"#ff7a1a",
     "cyan":"#00bcd4","gray":"#526782","yellow":"#ffd43b","red":"#ef4444"}

class RobotAndroid(App):
    def build(self):
        self.title = "ROBOT FOTBAL EUROPA"
        Window.clearcolor = get_color_from_hex(C["bg"])
        self.cfg, self.picks, self.busy = read_config(), [], False
        self.last_refresh = "—"
        root = BoxLayout(orientation="vertical", padding=dp(6), spacing=dp(5))
        head = Label(text="[b][color=#55d6ff]ROBOT FOTBAL EUROPA[/color][/b]\n[color=#7df9c5]TheRundown API v2 | COTE REALE[/color]",
                     markup=True, size_hint_y=None, height=dp(52), font_size=sp(18))
        root.add_widget(head)
        root.add_widget(Label(text="[b][color=#ffd43b]TABLOU GENERAL[/color][/b]", markup=True,
                              size_hint_y=None, height=dp(22), font_size=sp(13)))
        self.dash = GridLayout(cols=3, spacing=dp(4), size_hint_y=None, row_default_height=dp(43), row_force_default=True)
        self.dash.bind(minimum_height=self.dash.setter("height"))
        self.dash_labels = {}
        for key, caption, value, color in [
            ("matches","MECIURI","0",C["blue"]),("leagues","COMPETIȚII EU","0",C["purple"]),
            ("odds","COTE","0",C["cyan"]),("books","CASE","0",C["green"]),
            ("tickets","BILETE","0",C["orange"]),("updated","ACTUALIZAT","—",C["gray"])]:
            b = Button(text="[b]{}[/b]\n{}".format(caption,value), markup=True, font_size=sp(10),
                       background_normal="", background_color=get_color_from_hex(color))
            self.dash.add_widget(b); self.dash_labels[key] = b
        root.add_widget(self.dash)
        actions = GridLayout(cols=2, spacing=dp(5), size_hint_y=None, row_default_height=dp(38), row_force_default=True)
        actions.bind(minimum_height=actions.setter("height"))
        self.add_btn(actions,"CONFIGURARE API",self.configure,C["blue"])
        self.add_btn(actions,"ACTUALIZEAZĂ MECIURI",lambda:self.refresh(False),C["green"])
        self.add_btn(actions,"ACTUALIZARE FORȚATĂ",lambda:self.refresh(True),C["orange"])
        self.add_btn(actions,"GENEREAZĂ 6 BILETE ROBOT",self.generate,C["purple"])
        self.add_btn(actions,"2 BILETE MANUALE",self.manual_menu,C["orange"])
        self.add_btn(actions,"ISTORIC BILETE",self.history,C["gray"])
        self.add_btn(actions,"ȘTERGE BILETE",self.delete_tickets,C["red"])
        self.add_btn(actions,"VERIFICĂ REZULTATE",self.verify_tickets,C["cyan"])
        self.add_btn(actions,"TEST TELEGRAM",self.test_telegram,C["blue"])
        root.add_widget(actions)
        self.status = Label(text="Configurează cheia TheRundown API.", size_hint_y=None,
                            height=dp(25), color=get_color_from_hex(C["yellow"]), font_size=sp(12))
        root.add_widget(self.status)
        tabs = TabbedPanel(do_default_tab=False, tab_width=dp(100))
        tm = TabbedPanelItem(text="MECIURI"); self.matches_label = self.text_label()
        tm.add_widget(self.wrap_label(self.matches_label)); tabs.add_widget(tm)
        tl = TabbedPanelItem(text="JURNAL"); self.log_label = self.text_label("Program pornit.")
        tl.add_widget(self.wrap_label(self.log_label)); tabs.add_widget(tl)
        root.add_widget(tabs)
        self.log("Program pornit. Configurează cheia API.")
        self.update_dashboard()
        return root

    def add_btn(self, parent, title, callback, color):
        b = Button(text=title, font_size=sp(10), bold=True, size_hint_y=None, height=dp(38),
                   background_normal="", background_color=get_color_from_hex(color))
        b.bind(on_release=lambda *_: callback()); parent.add_widget(b)

    def text_label(self, text=""):
        label = Label(text=text, markup=True, size_hint_y=None, halign="left", valign="top",
                      color=get_color_from_hex(C["text"]), font_size=sp(12), padding=(dp(8),dp(8)))
        label.bind(width=lambda o,w:setattr(o,"text_size",(w-dp(16),None)))
        label.bind(texture_size=lambda o,s:setattr(o,"height",s[1]+dp(20)))
        return label

    def wrap_label(self, label):
        scroll = ScrollView(do_scroll_x=False); scroll.add_widget(label); return scroll

    def log(self, message):
        stamp = datetime.now().strftime("%H:%M:%S")
        def update(_):
            if hasattr(self,"log_label"):
                self.log_label.text += "\n[{}] {}".format(stamp,message)
                self.log_label.texture_update()
        Clock.schedule_once(update,0)

    def set_status(self, message):
        Clock.schedule_once(lambda *_:setattr(self.status,"text",message),0)

    def popup(self, title, message):
        label = self.text_label(message)
        box = BoxLayout(orientation="vertical", spacing=dp(6), padding=dp(8))
        box.add_widget(self.wrap_label(label))
        close = Button(text="ÎNCHIDE", size_hint_y=None, height=dp(44),
                       background_normal="", background_color=get_color_from_hex(C["gray"]))
        box.add_widget(close)
        pop = Popup(title=title, content=box, size_hint=(.96,.9))
        close.bind(on_release=pop.dismiss); pop.open()

    def configure(self):
        # Câmpuri vizibile + buton dedicat de lipire din clipboard-ul Android.
        fields = [("TheRundown API key", "therundown_api_key"),
                  ("Football-Data.org key (opțional)", "football_data_api_key"),
                  ("Telegram token (opțional)", "telegram_token"),
                  ("Telegram Chat ID", "telegram_chat_id")]
        box = BoxLayout(orientation="vertical", padding=dp(8), spacing=dp(6))
        scroll = ScrollView(do_scroll_x=False)
        form = GridLayout(cols=1, spacing=dp(7), size_hint_y=None)
        form.bind(minimum_height=form.setter("height"))
        inputs = {}

        for title, key in fields:
            form.add_widget(Label(text=title, size_hint_y=None, height=dp(25),
                                  halign="left", valign="middle"))
            inp = TextInput(text=str(self.cfg.get(key, "")), password=False,
                            multiline=False, write_tab=False, size_hint_y=None,
                            height=dp(46), padding=(dp(8), dp(10)))
            inputs[key] = inp
            form.add_widget(inp)
            paste_btn = Button(text="LIPEȘTE DIN CLIPBOARD", size_hint_y=None,
                               height=dp(38), background_normal="",
                               background_color=get_color_from_hex(C["blue"]))
            def paste_value(_btn, target=inp):
                try:
                    value = Clipboard.paste()
                    if value:
                        target.text = str(value).strip()
                        target.focus = True
                        self.set_status("Text lipit din clipboard.")
                    else:
                        self.popup("CLIPBOARD GOL", "Copiază mai întâi cheia API, apoi apasă LIPEȘTE DIN CLIPBOARD.")
                except Exception as exc:
                    self.popup("EROARE CLIPBOARD", "Nu pot citi clipboard-ul Android: {}".format(exc))
            paste_btn.bind(on_release=paste_value)
            form.add_widget(paste_btn)

        scroll.add_widget(form)
        box.add_widget(scroll)
        row = BoxLayout(size_hint_y=None, height=dp(46), spacing=dp(6))
        save = Button(text="SALVEAZĂ", background_normal="",
                      background_color=get_color_from_hex(C["green"]))
        cancel = Button(text="ANULEAZĂ")
        row.add_widget(save)
        row.add_widget(cancel)
        box.add_widget(row)
        pop = Popup(title="CONFIGURARE API / TELEGRAM", content=box,
                    size_hint=(.96, .92), auto_dismiss=False)

        def do_save(*_):
            for _, key in fields:
                self.cfg[key] = inputs[key].text.strip()
            try:
                save_config(self.cfg)
            except Exception as exc:
                self.popup("EROARE SALVARE", str(exc))
                return
            pop.dismiss()
            self.set_status("Configurație salvată.")
            self.log("Configurație salvată local.")

        save.bind(on_release=do_save)
        cancel.bind(on_release=pop.dismiss)
        pop.open()

    def refresh(self, force=False):
        if self.busy: return
        key=self.cfg.get("therundown_api_key","").strip()
        if not key: self.popup("LIPSEȘTE CHEIA","Configurează cheia TheRundown."); return
        self.busy=True; self.set_status("Se preiau meciurile și cotele...")
        threading.Thread(target=self.refresh_worker,args=(key,force),daemon=True).start()

    def refresh_worker(self,key,force):
        try:
            picks=fetch_picks(key,self.log,force)
            football_data_analysis(self.cfg.get('football_data_api_key','').strip(), picks, self.log)
            for p in picks: add_market_analysis(p)
            self.picks=picks
            self.last_refresh=datetime.now().astimezone().strftime("%d.%m %H:%M")
            Clock.schedule_once(lambda *_:self.show_picks(),0)
            self.set_status("Actualizat {} | meciuri: {} | selecții: {}".format(
                self.last_refresh, len({p["event_id"] for p in picks}), len(picks)))
        except Exception as e:
            self.log("EROARE ACTUALIZARE: "+str(e)); self.set_status("Actualizare eșuată. Vezi jurnalul.")
        finally:
            self.busy=False
            Clock.schedule_once(lambda *_:self.update_dashboard(),0)

    def show_picks(self):
        if not self.picks:
            self.matches_label.text = "[b][color=#ffd43b]Nu există cote validate. Apasă ACTUALIZEAZĂ MECIURI.[/color][/b]"
            self.update_dashboard()
            return
        grouped = {}
        for p in self.picks:
            grouped.setdefault(str(p.get("event_id", "")), []).append(p)
        market_names = sorted({str(p.get("market", "")).strip() for p in self.picks if p.get("market")})
        interval_terms = ("1-3", "1–3", "1-4", "1–4", "1-5", "1–5", "2-4", "2–4", "2-5", "2–5", "2-6", "2–6", "3-5", "3–5", "3-6", "3–6")
        interval_count = sum(1 for p in self.picks if any(term in (str(p.get("outcome", "")) + " " + str(p.get("market", ""))).lower() for term in interval_terms))
        psf_count = sum(1 for p in self.picks if any(term in (str(p.get("market", "")) + " " + str(p.get("outcome", ""))).lower() for term in ("half time/full time", "half-time/full-time", "halftime/fulltime", "ht/ft", "pauză/final", "pauza/final", "half time result")))
        lines = ["[b][color=#55d6ff]COTE REALE VALIDATE: {} selecții / {} meciuri[/color][/b]".format(
            len(self.picks), len(grouped)),
            "[color=#b7c7df]Piețe returnate efectiv de API: {}[/color]".format(", ".join(market_names) if market_names else "niciuna"),
            "[color=#b7c7df]Intervale goluri detectate: {} selecții | PSF detectat: {} selecții. Piețele indisponibile în feed-ul contului nu sunt inventate.[/color]".format(interval_count, psf_count),
            "[color=#b7c7df]Sunt excluse handicapul/spread și scorul corect. Probabilitatea fără marjă se calculează numai din rezultate comparabile ale aceleiași piețe/linii/case.[/color]"]
        ordered = sorted(grouped.values(), key=lambda items: (items[0].get("start", ""), items[0].get("home", "")))
        for items in ordered:
            p0 = items[0]
            dt = parse_dt(p0.get("start"))
            when = dt.astimezone().strftime("%d.%m.%Y %H:%M") if dt else "Oră indisponibilă"
            lines.append("\n[b][color=#55d6ff]{} - {}[/color][/b]".format(p0.get("home", "?"), p0.get("away", "?")))
            lines.append("[color=#b7c7df]{} | {}[/color]".format(p0.get("sport", "Competiție"), when))
            for pick in sorted(items, key=lambda x: (x.get("market", ""), x.get("outcome", ""), x.get("bookmaker", ""))):
                prob = float(pick.get("fair_probability", pick.get("p", 0)) or 0)
                raw = float(pick.get("implied_probability", 0) or 0)
                color = "#00d084" if prob >= .65 else "#ffd43b" if prob >= .45 else "#ff8a65"
                marker = "🟢" if prob >= .65 else "🟡" if prob >= .45 else "🟠"
                line = pick.get("line")
                line_text = " | Linie {}".format(line) if line not in (None, "") else ""
                lines.append("{} [color=#ff9f43]{}: {}{}[/color]".format(
                    marker, pick.get("market", "Piață"), pick.get("outcome", "-"), line_text))
                lines.append("   [color=#c792ea]Cotă reală: {:.2f}[/color] | [color={}]Șansă fără marjă: {:.1f}%[/color]".format(
                    float(pick.get("odds", 0)), color, prob * 100))
                lines.append("   [color=#b7c7df]Probabilitate brută 1/cotă: {:.1f}% | Casa: {}[/color]".format(
                    raw * 100, pick.get("bookmaker", "-")))
        self.matches_label.text = "\n".join(lines)
        self.matches_label.texture_update()
        self.update_dashboard()
        self.log("Lista meciurilor și cotelor reale a fost afișată pe rânduri.")

    def update_dashboard(self):
        if not hasattr(self,"dash_labels"): return
        values={"matches":len({p.get("event_id") for p in self.picks}),
                "leagues":len({p.get("sport") for p in self.picks}),
                "odds":len(self.picks),
                "books":len({p.get("bookmaker") for p in self.picks}),
                "tickets":len(load_tickets().get("tickets",[])),
                "updated":self.last_refresh}
        captions={"matches":"MECIURI","leagues":"COMPETIȚII EU","odds":"COTE","books":"CASE",
                  "tickets":"BILETE","updated":"ACTUALIZAT"}
        for k,v in values.items():
            self.dash_labels[k].text="[b]{}[/b]\n{}".format(captions[k],v)

    def generate(self):
        if not self.picks:
            self.popup("FĂ ACTUALIZAREA", "Apasă ACTUALIZEAZĂ MECIURI înainte de generare.")
            return
        used = {}
        generated = []
        eligible = candidate_pool(
            self.picks, {}, COTA_MINIMA_SELECTIE, COTA_MAXIMA_SELECTIE)
        for number in range(1, NUMAR_BILETE + 1):
            ticket = build_target_ticket(
                self.picks, used, COTA_MINIMA_BILET, 100000.0, 1, 30)
            odds_total, _ = ticket_stats(ticket)
            if ticket:
                note = ("Cotă totală {:.2f}; cote individuale {:.2f}–{:.2f}; "
                        "{} selecții; maximum 30; maximum 3 apariții/meci în toate biletele.").format(
                    odds_total, COTA_MINIMA_SELECTIE, COTA_MAXIMA_SELECTIE,
                    len(ticket))
            else:
                available = candidate_pool(
                    self.picks, used, COTA_MINIMA_SELECTIE, COTA_MAXIMA_SELECTIE)
                max_possible = math.prod(sorted(
                    [float(p["odds"]) for p in available], reverse=True)[:30]) if available else 1.0
                note = ("NEGENERAT: {} selecții eligibile disponibile pentru acest bilet; "
                        "cota maximă teoretică în 30 de meciuri este {:.2f}, iar ținta este {:.2f}. "
                        "Nu au fost relaxate criteriile.").format(
                    len(available), max_possible, COTA_MINIMA_BILET)
            generated.append(("BILET ROBOT {}".format(number), ticket, note))

        saved, report = [], []
        for name, ticket, note in generated:
            odds, prob = ticket_stats(ticket)
            report.append("[b][color=#55d6ff]{}[/color][/b]\nSelecții: {} | Cotă totală: {:.2f} | Probabilitate cumulată estimată: {:.8f}%\n[color=#ffd43b]{}[/color]".format(
                name, len(ticket), odds, prob * 100, note))
            report.append("[color=#b7c7df]Selecțiile sunt alese după probabilitatea reală fără marjă și eficiența probabilitate/cotă, cu cote individuale 1.10–1.50. Probabilitățile nu sunt garanții.[/color]")
            report.append("[color=#b7c7df]{}[/color]".format(note))
            if not ticket:
                report.append("[color=#ef4444]NEGENERAT: nu există suficiente selecții reale eligibile pentru atingerea cotei minime. Nu se inventează meciuri sau cote.[/color]")
            for i, pick in enumerate(ticket, 1):
                dt = parse_dt(pick.get("start"))
                when = dt.astimezone().strftime("%d.%m %H:%M") if dt else ""
                fair = float(pick.get("fair_probability", pick.get("p", 0)) or 0)
                report.append("[b]{}. {} - {}[/b]".format(i, pick.get("home"), pick.get("away")))
                report.append("   {} | Cotă: {:.2f} | Șansă estimată: {:.1f}% | {}".format(
                    pick.get("outcome"), float(pick.get("odds", 0)), fair * 100, when))
            report.append("")
            if ticket:
                saved.append({
                    "name": name, "type": "robot",
                    "created_at": datetime.now(timezone.utc).isoformat(),
                    "note": note,
                    "picks": [dict(pick, status="pending") for pick in ticket]
                })

        db = load_tickets()
        db.setdefault("tickets", []).extend(saved)
        save_tickets(db)
        self.update_dashboard()
        text = "\n".join(report)
        self.popup("REZULTAT GENERARE - 6 BILETE ROBOT", text)
        made = sum(bool(item[1]) for item in generated)
        self.log("Bilete robot generate și salvate automat: {}/{}. Cotă minimă {:.2f}; cote individuale {:.2f}–{:.2f}; maximum 30 meciuri.".format(
            made, NUMAR_BILETE, COTA_MINIMA_BILET,
            COTA_MINIMA_SELECTIE, COTA_MAXIMA_SELECTIE))
        if self.cfg.get("telegram_token") and self.cfg.get("telegram_chat_id") and saved:
            threading.Thread(target=self.telegram_worker, args=(text,), daemon=True).start()

    def manual_menu(self):
        if not self.picks:
            self.popup("BILETE MANUALE", "Actualizează mai întâi meciurile și cotele reale.")
            return
        box = BoxLayout(orientation="vertical", spacing=dp(8), padding=dp(10))
        box.add_widget(Label(text="Alege biletul manual pe care vrei să îl completezi.", size_hint_y=None, height=dp(48)))
        pop = Popup(title="2 BILETE MANUALE", content=box, size_hint=(.9, .42))
        for slot in (1, 2):
            btn = Button(text="DESCHIDE BILET MANUAL {}".format(slot), size_hint_y=None, height=dp(48),
                         background_normal="", background_color=get_color_from_hex(C["blue"]))
            btn.bind(on_release=lambda _btn, n=slot: (pop.dismiss(), self.manual_picker(n)))
            box.add_widget(btn)
        close = Button(text="ÎNCHIDE", size_hint_y=None, height=dp(42))
        close.bind(on_release=pop.dismiss)
        box.add_widget(close)
        pop.open()

    def manual_picker(self, slot):
        eligible = []
        seen = set()
        for pick in sorted(self.picks, key=lambda x: float(x.get("fair_probability", x.get("p", 0)) or 0), reverse=True):
            try:
                odds = float(pick.get("odds", 0) or 0)
                prob = float(pick.get("fair_probability", pick.get("p", 0)) or 0)
            except (TypeError, ValueError):
                continue
            eid = pick.get("event_id")
            if not eid or eid in seen or not (1.10 <= odds <= 1.50) or not (0 < prob < 1):
                continue
            seen.add(eid)
            eligible.append(pick)

        if not eligible:
            self.popup("BILET MANUAL", "Nu există selecții reale cu cote între 1.10 și 1.50.")
            return

        outer = BoxLayout(orientation="vertical", spacing=dp(6), padding=dp(8))
        outer.add_widget(Label(text="BILET MANUAL {} | Selectează maximum 30 de meciuri (cote 1.10–1.50).".format(slot),
                               size_hint_y=None, height=dp(42)))
        scroll = ScrollView(do_scroll_x=False)
        rows = GridLayout(cols=1, spacing=dp(4), size_hint_y=None)
        rows.bind(minimum_height=rows.setter("height"))
        toggles = []
        for pick in eligible:
            dt = parse_dt(pick.get("start"))
            when = dt.astimezone().strftime("%d.%m %H:%M") if dt else ""
            label = "{} - {}\n{}: {} | {:.2f} | {:.1f}% | {}".format(
                pick.get("home"), pick.get("away"), pick.get("market"), pick.get("outcome"),
                float(pick.get("odds", 0)), float(pick.get("fair_probability", pick.get("p", 0))) * 100, when)
            toggle = ToggleButton(text=label, size_hint_y=None, height=dp(62),
                                  background_normal="", background_down="",
                                  background_color=get_color_from_hex(C["panel"]),
                                  color=get_color_from_hex(C["text"]), halign="left")
            toggles.append((toggle, pick))
            rows.add_widget(toggle)
        scroll.add_widget(rows)
        outer.add_widget(scroll)
        buttons = BoxLayout(size_hint_y=None, height=dp(46), spacing=dp(6))
        save = Button(text="SALVEAZĂ BILETUL", background_normal="",
                      background_color=get_color_from_hex(C["green"]))
        cancel = Button(text="ANULEAZĂ")
        buttons.add_widget(save)
        buttons.add_widget(cancel)
        outer.add_widget(buttons)
        pop = Popup(title="SELECTARE BILET MANUAL {}".format(slot), content=outer, size_hint=(.97, .94), auto_dismiss=False)

        def do_save(*_):
            selected = [pick for toggle, pick in toggles if toggle.state == "down"]
            if not selected:
                self.popup("BILET GOL", "Selectează cel puțin un meci.")
                return
            if len(selected) > 30:
                self.popup("LIMITĂ DEPĂȘITĂ", "Un bilet poate avea maximum 30 de meciuri.")
                return
            name = "BILET MANUAL {}".format(slot)
            manual = {"name": name, "type": "manual", "created_at": datetime.now(timezone.utc).isoformat(),
                      "note": "Selecții alese manual; cote individuale 1.10–1.50; maximum 30 meciuri.",
                      "picks": [dict(pick, status="pending") for pick in selected]}
            db = load_tickets()
            db["tickets"] = [t for t in db.get("tickets", []) if t.get("name") != name]
            db.setdefault("tickets", []).append(manual)
            save_tickets(db)
            pop.dismiss()
            self.update_dashboard()
            odds, _ = ticket_stats(selected)
            self.popup("BILET MANUAL SALVAT", "{}\nMeciuri: {}\nCotă totală: {:.2f}".format(name, len(selected), odds))
            self.log("{} salvat automat în istoricul local.".format(name))

        save.bind(on_release=do_save)
        cancel.bind(on_release=pop.dismiss)
        pop.open()

    def telegram_worker(self,text):
        try: telegram_send(self.cfg,text); self.log("Raport trimis pe Telegram.")
        except Exception as e: self.log("Telegram: "+str(e))

    def test_telegram(self):
        if not self.cfg.get("telegram_token") or not self.cfg.get("telegram_chat_id"):
            self.popup("TELEGRAM","Completează tokenul și Chat ID."); return
        threading.Thread(target=self.telegram_worker,args=("🤖 Test Robot Fotbal: conexiune funcțională.",),daemon=True).start()

    def verify_tickets(self):
        # Verificare strict locală: nu citește cheia API și nu pornește nicio cerere online.
        if self.busy:
            return
        self.busy = True
        self.set_status("Verificare locală bilete salvate — ZERO cereri API.")
        threading.Thread(target=self.verify_worker, daemon=True).start()

    def verify_worker(self):
        try:
            db = load_tickets()
            cache = load_cache()
            cached_events = {}
            # Caută scoruri numai în răspunsurile deja salvate pe telefon.
            for snap in cache.get("snapshots", {}).values():
                payload = snap.get("data") if isinstance(snap, dict) else None
                if isinstance(payload, dict):
                    events = payload.get("events", [])
                elif isinstance(payload, list):
                    events = payload
                else:
                    events = []
                for event in events:
                    if isinstance(event, dict):
                        eid = event.get("event_id", event.get("id"))
                        if eid is not None:
                            cached_events[str(eid)] = event
            pending_count = 0
            settled_count = 0
            no_local_score = 0
            for ticket in db.get("tickets", []):
                for pick in ticket.get("picks", []):
                    if pick.get("status", "pending") != "pending":
                        continue
                    pending_count += 1
                    eid = str(pick.get("event_id", ""))
                    event = cached_events.get(eid)
                    result = final_score_status(event) if event else None
                    if result is None:
                        no_local_score += 1
                        continue
                    hs, aws = result
                    pick["score"] = "{}-{}".format(hs, aws)
                    status = settle_pick(pick, hs, aws)
                    if status == "unknown":
                        pick["status"] = "unverified"
                    else:
                        pick["status"] = status
                        settled_count += 1
            save_tickets(db)
            message = "Verificare locală terminată: {} selecții decontate; {} fără scor final în cache. ZERO cereri API.".format(settled_count, no_local_score)
            self.set_status(message)
            self.log(message)
            if pending_count == 0:
                self.log("Nu există selecții în așteptare.")
        except Exception as e:
            self.log("Eroare verificare locală: " + str(e))
            self.set_status("Verificarea locală a eșuat. Vezi jurnalul.")
        finally:
            self.busy = False
            Clock.schedule_once(lambda *_: self.update_dashboard(), 0)

    def delete_tickets(self):
        current = load_tickets().get("tickets", [])
        if not current:
            self.popup("ȘTERGERE BILETE", "Nu există bilete salvate.")
            return

        box = BoxLayout(orientation="vertical", spacing=dp(8), padding=dp(10))
        box.add_widget(Label(
            text="Vrei să ștergi toate cele {} bilete salvate?\nAcțiunea nu poate fi anulată.".format(len(current)),
            size_hint_y=None, height=dp(76), halign="center", valign="middle"))
        row = BoxLayout(size_hint_y=None, height=dp(46), spacing=dp(8))
        confirm = Button(text="ȘTERGE TOATE", background_normal="",
                         background_color=get_color_from_hex(C["red"]))
        cancel = Button(text="ANULEAZĂ", background_normal="",
                        background_color=get_color_from_hex(C["gray"]))
        row.add_widget(confirm)
        row.add_widget(cancel)
        box.add_widget(row)
        pop = Popup(title="CONFIRMĂ ȘTERGEREA", content=box,
                    size_hint=(.92, .34), auto_dismiss=False)

        def do_delete(*_):
            try:
                save_tickets({"tickets": []})
                pop.dismiss()
                self.update_dashboard()
                self.set_status("Toate biletele au fost șterse. Robotul poate genera din nou.")
                self.log("Biletele salvate au fost șterse local. Selecțiile și analiza API au rămas disponibile.")
            except Exception as exc:
                self.popup("EROARE ȘTERGERE", str(exc))

        confirm.bind(on_release=do_delete)
        cancel.bind(on_release=pop.dismiss)
        pop.open()

    def history(self):
        tickets=load_tickets().get("tickets",[])
        if not tickets:self.popup("ISTORIC","Nu există bilete salvate.");return
        lines=[]
        for t in tickets[-30:]:
            odds,prob=ticket_stats(t.get("picks",[]))
            lines.append("[b]{}[/b] | {} selecții | cotă {:.2f} | șansă cumulată {:.8f}%".format(
                t.get("name","Bilet"),len(t.get("picks",[])),odds,prob*100))
            for p in t.get("picks",[]):
                status=p.get("status","pending").upper()
                icon="🟢" if status=="WON" else "🔴" if status=="LOST" else "🟡"
                lines.append("{} {} - {} | {}: {} | scor {} | {}".format(
                    icon,p.get("home"),p.get("away"),p.get("market"),p.get("outcome"),p.get("score","-"),status))
            lines.append("")
        self.popup("ISTORIC BILETE","\n".join(lines))

if __name__ == "__main__":
    RobotAndroid().run()