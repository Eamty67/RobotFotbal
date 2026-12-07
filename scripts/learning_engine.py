#!/usr/bin/env python3
"""Evaluate prior match predictions and calibrate future probabilities from settled results."""
import json
import math
from datetime import datetime, timezone, timedelta
from pathlib import Path
from match_intelligence import normalize_team

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/"data"
FEED=DATA/"football-data.json"
HISTORY=DATA/"learning-history.json"
MIN_BIN_SAMPLES=30
MAX_SAMPLES=50000

def number(value):
    try:
        if value is None or value=="": return None
        return float(value)
    except (TypeError,ValueError):
        return None

def result_code(home,away):
    return "1" if home>away else ("2" if home<away else "X")

def add_sample(samples,seen,fixture_key,date,family,probability,hit):
    p=number(probability)
    if p is None or not 0<=p<=1: return
    identity=fixture_key+"|"+family
    if identity in seen: return
    seen.add(identity)
    samples.append({"fixture":fixture_key,"date":date,"family":family,
                    "p":p,"hit":1 if hit else 0})

def _settle_one(previous,results,samples,seen):
    added=0
    for fixture_key,analysis in (previous or {}).items():
        parts=str(fixture_key).split("|",2)
        if len(parts)!=3: continue
        date,home,away=parts
        result=results.get((date,normalize_team(home),normalize_team(away)))
        if not result: continue
        hg=number(result.get("homeGoals")); ag=number(result.get("awayGoals"))
        if hg is None or ag is None: continue
        hg,ag=int(hg),int(ag)
        total=hg+ag
        actual=result_code(hg,ag)
        model=analysis.get("model") or {}
        before=len(samples)
        for label,prob in (model.get("oneXTwo") or {}).items():
            if label in ("home","draw","away"):
                target={"home":"1","draw":"X","away":"2"}[label]
                add_sample(samples,seen,fixture_key,date,"ft_1x2_"+label,prob,actual==target)
        btts_yes=hg>0 and ag>0
        btts=model.get("btts") or {}
        add_sample(samples,seen,fixture_key,date,"ft_btts_yes",btts.get("yes"),btts_yes)
        add_sample(samples,seen,fixture_key,date,"ft_btts_no",btts.get("no"),not btts_yes)
        for line,values in (model.get("totalGoals") or {}).items():
            ln=number(line)
            if ln is None or total==ln: continue
            add_sample(samples,seen,fixture_key,date,"ft_total_"+str(line)+"_over",values.get("over"),total>ln)
            add_sample(samples,seen,fixture_key,date,"ft_total_"+str(line)+"_under",values.get("under"),total<ln)
        for interval,prob in (model.get("goalIntervals") or {}).items():
            try: low,high=map(int,interval.split("-"))
            except Exception: continue
            add_sample(samples,seen,fixture_key,date,"ft_interval_"+interval,prob,low<=total<=high)
        for side,goals in (("home",hg),("away",ag)):
            for count,prob in (model.get(side+"Goals") or {}).items():
                add_sample(samples,seen,fixture_key,date,"ft_"+side+"_goals_"+str(count),prob,goals==int(count))
        hh=number(result.get("halfHome")); ha=number(result.get("halfAway"))
        if hh is not None and ha is not None:
            hh,ha=int(hh),int(ha)
            ht_code=result_code(hh,ha)
            ht_total=hh+ha
            ht_btts=hh>0 and ha>0
            half=model.get("halfTime") or {}
            for label,prob in (half.get("oneXTwo") or {}).items():
                if label in ("home","draw","away"):
                    target={"home":"1","draw":"X","away":"2"}[label]
                    add_sample(samples,seen,fixture_key,date,"ht_1x2_"+label,prob,ht_code==target)
            for name,prob in (half.get("btts") or {}).items():
                if name in ("yes","no"):
                    add_sample(samples,seen,fixture_key,date,"ht_btts_"+name,prob,ht_btts if name=="yes" else not ht_btts)
            for line,values in (half.get("totalGoals") or {}).items():
                ln=number(line)
                if ln is None or ht_total==ln: continue
                add_sample(samples,seen,fixture_key,date,"ht_total_"+str(line)+"_over",values.get("over"),ht_total>ln)
                add_sample(samples,seen,fixture_key,date,"ht_total_"+str(line)+"_under",values.get("under"),ht_total<ln)
            for interval,prob in (half.get("goalIntervals") or {}).items():
                try: low,high=map(int,interval.split("-"))
                except Exception: continue
                add_sample(samples,seen,fixture_key,date,"ht_interval_"+interval,prob,low<=ht_total<=high)
            sh,sa=hg-hh,ag-ha
            if sh>=0 and sa>=0:
                second=model.get("secondHalf") or {}
                sh_code=result_code(sh,sa); sh_total=sh+sa; sh_btts=sh>0 and sa>0
                for label,prob in (second.get("oneXTwo") or {}).items():
                    if label in ("home","draw","away"):
                        target={"home":"1","draw":"X","away":"2"}[label]
                        add_sample(samples,seen,fixture_key,date,"sh_1x2_"+label,prob,sh_code==target)
                for name,prob in (second.get("btts") or {}).items():
                    if name in ("yes","no"):
                        add_sample(samples,seen,fixture_key,date,"sh_btts_"+name,prob,sh_btts if name=="yes" else not sh_btts)
                for line,values in (second.get("totalGoals") or {}).items():
                    ln=number(line)
                    if ln is None or sh_total==ln: continue
                    add_sample(samples,seen,fixture_key,date,"sh_total_"+str(line)+"_over",values.get("over"),sh_total>ln)
                    add_sample(samples,seen,fixture_key,date,"sh_total_"+str(line)+"_under",values.get("under"),sh_total<ln)
                for interval,prob in (second.get("goalIntervals") or {}).items():
                    try: low,high=map(int,interval.split("-"))
                    except Exception: continue
                    add_sample(samples,seen,fixture_key,date,"sh_interval_"+interval,prob,low<=sh_total<=high)
            htft=(model.get("halfFullTime") or {})
            ft_code=actual
            for key,prob in htft.items():
                add_sample(samples,seen,fixture_key,date,"htft_"+key,prob,key==ht_code+"/"+ft_code)
        added+=len(samples)-before
    return added

def _sample_date(sample):
    try:return datetime.fromisoformat(str(sample.get("date",""))).date()
    except Exception:return datetime.min.date()

def build_calibration(samples):
    buckets={}
    family_brier={}
    used_count=0
    cutoff=(datetime.now(timezone.utc)-timedelta(days=365)).date()
    for sample in samples:
        try:
            if datetime.fromisoformat(str(sample.get("date",""))).date()<cutoff: continue
        except Exception:
            continue
        used_count+=1
        family=sample["family"]; p=float(sample["p"]); hit=int(sample["hit"])
        bucket=str(min(9,max(0,int(p*10))))
        item=buckets.setdefault(family,{}).setdefault(bucket,{"n":0,"predicted":0.0,"hits":0,"brier":0.0})
        item["n"]+=1; item["predicted"]+=p; item["hits"]+=hit; item["brier"]+=(p-hit)**2
        f=family_brier.setdefault(family,{"n":0,"brier":0.0})
        f["n"]+=1; f["brier"]+=(p-hit)**2
    summary={}
    for family,bins in buckets.items():
        summary[family]={}
        for bucket,item in bins.items():
            n=item["n"]
            summary[family][bucket]={"n":n,"meanPredicted":item["predicted"]/n,
              "observedRate":item["hits"]/n,"brier":item["brier"]/n,
              "usable":n>=MIN_BIN_SAMPLES}
    scores={family:{"n":item["n"],"brier":item["brier"]/max(1,item["n"])}
            for family,item in family_brier.items()}
    return {"bins":summary,"scores":scores,"sampleCount":used_count,
            "minimumBinSamples":MIN_BIN_SAMPLES,"updatedAt":datetime.now(timezone.utc).isoformat()}

def calibrate(probability,family,calibration):
    p=number(probability)
    if p is None: return probability
    bucket=str(min(9,max(0,int(p*10))))
    item=((calibration or {}).get("bins") or {}).get(family,{}).get(bucket)
    if not item or not item.get("usable"): return p
    # Shrink the observed frequency toward the original model estimate to reduce overfit.
    adjusted=0.65*p+0.35*float(item["observedRate"])
    return max(0.001,min(0.999,adjusted))

def _calibrate_distribution(values,prefix,calibration):
    adjusted={k:calibrate(v,prefix+"_"+str(k),calibration) for k,v in (values or {}).items()}
    total=sum(adjusted.values())
    return {k:v/total for k,v in adjusted.items()} if total>0 else values

def apply_model_calibration(model,calibration):
    model=dict(model or {})
    model["oneXTwo"]=_calibrate_distribution(model.get("oneXTwo"),"ft_1x2",calibration)
    one=model.get("oneXTwo") or {}
    model["doubleChance"]={"1X":one.get("home",0)+one.get("draw",0),
                           "12":one.get("home",0)+one.get("away",0),
                           "X2":one.get("draw",0)+one.get("away",0)}
    btts=model.get("btts") or {}
    if "yes" in btts:
        yes=calibrate(btts["yes"],"ft_btts_yes",calibration);model["btts"]={"yes":yes,"no":1-yes}
    for line,values in (model.get("totalGoals") or {}).items():
        over=calibrate(values.get("over"),"ft_total_"+str(line)+"_over",calibration)
        values["over"]=over;values["under"]=max(0.0,1.0-over-float(values.get("push",0)))
    model["goalIntervals"]={k:calibrate(v,"ft_interval_"+k,calibration) for k,v in (model.get("goalIntervals") or {}).items()}
    model["homeGoals"]=_calibrate_distribution(model.get("homeGoals"),"ft_home_goals",calibration)
    model["awayGoals"]=_calibrate_distribution(model.get("awayGoals"),"ft_away_goals",calibration)
    for prefix,key in (("ht","halfTime"),("sh","secondHalf")):
        period=model.get(key) or {}
        if not period: continue
        period["oneXTwo"]=_calibrate_distribution(period.get("oneXTwo"),prefix+"_1x2",calibration)
        btts=period.get("btts") or {}
        if "yes" in btts:
            yes=calibrate(btts["yes"],prefix+"_btts_yes",calibration);period["btts"]={"yes":yes,"no":1-yes}
        for line,values in (period.get("totalGoals") or {}).items():
            over=calibrate(values.get("over"),prefix+"_total_"+str(line)+"_over",calibration)
            values["over"]=over;values["under"]=max(0.0,1.0-over)
        period["goalIntervals"]={k:calibrate(v,prefix+"_interval_"+k,calibration) for k,v in (period.get("goalIntervals") or {}).items()}
        period["homeGoals"]=_calibrate_distribution(period.get("homeGoals"),prefix+"_home_goals",calibration)
        period["awayGoals"]=_calibrate_distribution(period.get("awayGoals"),prefix+"_away_goals",calibration)
        model[key]=period
    model["halfFullTime"]=_calibrate_distribution(model.get("halfFullTime"),"htft",calibration)
    model["modelCalibration"]={"sampleCount":calibration.get("sampleCount",0),
       "calibratedBins":sum(1 for bins in calibration.get("bins",{}).values() for item in bins.values() if item.get("usable")),
       "minimumBinSamples":MIN_BIN_SAMPLES}
    return model

def main():
    data=json.loads(FEED.read_text(encoding="utf-8"))
    learning=json.loads(HISTORY.read_text(encoding="utf-8")) if HISTORY.exists() else {}
    samples=list(learning.get("modelEvaluations") or [])
    seen={x.get("fixture","")+"|"+x.get("family","") for x in samples}
    results={}
    for row in data.get("results",[]):
        results[(str(row.get("date","")),normalize_team(row.get("home")) or "",normalize_team(row.get("away")) or "")]=row
    added=_settle_one(data.get("previousMatchIntelligence") or {},results,samples,seen)
    cutoff=(datetime.now(timezone.utc)-timedelta(days=365)).date()
    samples=[x for x in samples if _sample_date(x)>=cutoff][-MAX_SAMPLES:]
    calibration=build_calibration(samples)
    for item in data.get("matchIntelligence",{}).values():
        model=item.get("model")
        if model:item["model"]=apply_model_calibration(model,calibration)
    data["modelLearning"]={"newSamples":added,"totalSamples":calibration["sampleCount"],
       "calibratedBins":sum(1 for bins in calibration["bins"].values() for x in bins.values() if x.get("usable")),
       "minimumBinSamples":MIN_BIN_SAMPLES,"brierScores":calibration.get("scores",{}),
       "updatedAt":calibration["updatedAt"]}
    data.pop("previousMatchIntelligence",None)
    learning["modelEvaluations"]=samples
    learning["modelCalibration"]=calibration
    learning["modelLearning"]=data["modelLearning"]
    FEED.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    HISTORY.write_text(json.dumps(learning,ensure_ascii=False,indent=2),encoding="utf-8")
    print("Model learning:",added,"new outcomes;",len(samples),"stored samples;",data["modelLearning"]["calibratedBins"],"calibrated bins")

if __name__=="__main__":
    main()
