'use strict';

const norm=value=>String(value??'').toLowerCase();
const num=value=>value===null||value===undefined||value===''?NaN:Number(value);

function scoreInfo(event){
  const score=event?.score||{};
  const half=score.halftime||score.half_time||event?.halftime||event?.half_time||{};
  const home=num(score.score_home??score.home_score??score.fulltime?.home??event?.score_home??event?.goals?.home);
  const away=num(score.score_away??score.away_score??score.fulltime?.away??event?.score_away??event?.goals?.away);
  const halfHome=num(half.home??score.score_home_1st_half??event?.half_time_home??event?.half_score_home);
  const halfAway=num(half.away??score.score_away_1st_half??event?.half_time_away??event?.half_score_away);
  const status=norm(score.event_status||score.status||event?.event_status||event?.status||event?.fixture?.status?.long||event?.fixture?.status?.short||score.event_status_detail||'');
  return {home,away,halfHome,halfAway,status,stats:event?.apiStats||null,players:event?.apiPlayerStats||null,
    final:/\b(ft|aet|pen|final|complete|completed|ended|finished|match finished)\b/.test(status),
    void:/cancel|postpon|void|abandon/.test(status)};
}

function settlePick(pick,event){
  const score=scoreInfo(event);
  if(score.void)return 'void';
  if(!score.final||!Number.isFinite(score.home)||!Number.isFinite(score.away))return 'pending';
  const market=norm(pick?.market),selection=norm(pick?.selection),period=norm(pick?.period||''),context=market+' '+period;
  const isHalfFull=/half time\/full time|ht\/ft|half-time\/full-time/.test(context);
  const isFirstHalf=!isHalfFull&&/first half|1st half|half time|halftime|half-time|1st period/.test(context);
  const isSecondHalf=/second half|2nd half|second period/.test(context);
  if((isFirstHalf||isSecondHalf||isHalfFull)&&(!Number.isFinite(score.halfHome)||!Number.isFinite(score.halfAway)))return 'pending';
  const resultCode=(home,away)=>home>away?'1':home<away?'2':'x';
  if(isHalfFull){
    const parts=selection.match(/(home|away|draw|tie|1|x|2)\s*[\/-]\s*(home|away|draw|tie|1|x|2)/i);
    if(!parts)return 'pending';
    const token=value=>/^(home|1)$/.test(value)?'1':/^(away|2)$/.test(value)?'2':'x';
    const actual=resultCode(score.halfHome,score.halfAway)+'/'+resultCode(score.home,score.away);
    return token(parts[1])+'/'+token(parts[2])===actual?'won':'lost';
  }
  let home=score.home,away=score.away;
  if(isFirstHalf){home=score.halfHome;away=score.halfAway;}
  else if(isSecondHalf){home=score.home-score.halfHome;away=score.away-score.halfAway;if(home<0||away<0)return 'pending';}
  const total=home+away,result=resultCode(home,away);
  if(/both teams.*or|btts.*or|gg.*or|or.*3\+|or.*over.?2\.5/.test(market+' '+selection)){
    const yes=(home>0&&away>0)||total>=3;
    return (/no/.test(selection)?!yes:yes)?'won':'lost';
  }
  if(/both teams|btts|gg/.test(market)){
    const yes=home>0&&away>0;
    return (/no/.test(selection)?!yes:yes)?'won':'lost';
  }
  if(/double chance/.test(market)){
    const hasHome=/1|home|gazd/.test(selection),hasDraw=/x|draw|tie|remiza/.test(selection),hasAway=/2|away|oaspet/.test(selection);
    const valid=(hasHome&&hasDraw&&(result==='1'||result==='x'))||
      (hasHome&&hasAway&&result!=='x')||(hasDraw&&hasAway&&(result==='x'||result==='2'));
    return valid?'won':'lost';
  }
  if(/team total|team goals|home goals|away goals/.test(market)){
    const goals=/away|visitor|oaspet/.test(market+' '+selection)?away:home;
    const line=Number((selection.match(/(?:over|under|peste|sub)\s*(\d+(?:[.,]\d+)?)/i)||[])[1]?.replace(',','.'));
    if(!Number.isFinite(line))return 'pending';
    if(goals===line)return 'void';
    return (/over|peste/.test(selection)?goals>line:goals<line)?'won':'lost';
  }
  if(/player/.test(market)){
    const normalizeName=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
    const selected=normalizeName(selection);
    const player=Object.values(score.players||{}).find(item=>selected.includes(normalizeName(item.name)));
    if(!player)return 'pending';
    let value;
    if(/shot on target/.test(market))value=player.shotsOnTarget;
    else if(/shot/.test(market))value=player.shots;
    else if(/assist/.test(market))value=player.assists;
    else if(/card/.test(market))value=Number(player.yellowCards)+Number(player.redCards);
    else value=player.goals;
    if(!Number.isFinite(value))return 'pending';
    const lineMatch=selection.match(/(over|under|peste|sub)\s*(\d+(?:[.,]\d+)?)/i);
    if(lineMatch){
      const line=Number(lineMatch[2].replace(',','.'));
      if(value===line)return 'void';
      return (/(over|peste)/.test(lineMatch[1])?value>line:value<line)?'won':'lost';
    }
    return value>0?'won':'lost';
  }
  if(/corner|card|booking|offside|save/.test(market)){
    if(isFirstHalf||isSecondHalf)return 'pending';
    const stats=score.stats;
    if(!stats?.home||!stats?.away)return 'pending';
    const metric=/corner/.test(market)?'corners':/offside/.test(market)?'offsides':/save/.test(market)?'saves':
      /red card/.test(market)?'redCards':/yellow card/.test(market)?'yellowCards':'cards';
    const valueFor=side=>{
      const row=stats[side]||{};
      if(metric==='cards'){
        if(row.yellowCards===null||row.yellowCards===undefined){
          if(row.redCards===null||row.redCards===undefined)return NaN;
          return Number(row.redCards);
        }
        return Number(row.yellowCards)+(row.redCards===null||row.redCards===undefined?0:Number(row.redCards));
      }
      const raw=row[metric];
      return raw===null||raw===undefined?NaN:Number(raw);
    };
    if(/red card/.test(market)&&!/(over|under|peste|sub)/.test(selection)){
      const homeRed=valueFor('home'),awayRed=valueFor('away');
      if(!Number.isFinite(homeRed)||!Number.isFinite(awayRed))return 'pending';
      const yes=homeRed+awayRed>0;
      return (/no|not/.test(selection)?!yes:yes)?'won':'lost';
    }
    const homeSide=/home|host|gazd/.test(market+' '+selection);
    const awaySide=/away|visitor|oaspet/.test(market+' '+selection);
    const homeValue=valueFor('home'),awayValue=valueFor('away');
    const value=homeSide?homeValue:awaySide?awayValue:homeValue+awayValue;
    if(!Number.isFinite(value))return 'pending';
    const lineMatch=selection.match(/(over|under|peste|sub)\s*(\d+(?:[.,]\d+)?)/i);
    if(lineMatch){
      const line=Number(lineMatch[2].replace(',','.'));
      if(value===line)return 'void';
      return (/(over|peste)/.test(lineMatch[1])?value>line:value<line)?'won':'lost';
    }
    return 'pending';
  }
  if(/exact goals|total goals exact/.test(market)){
    const exact=Number((selection.match(/\d+/)||[])[0]);
    return Number.isFinite(exact)?(total===exact?'won':'lost'):'pending';
  }
  if(/total|goals|range|interval/.test(market)){
    const range=selection.match(/(?:^|\s)(\d+)\s*[-–]\s*(\d+)(?:\s|$)/);
    if(range){const low=Number(range[1]),high=Number(range[2]);return total>=low&&total<=high?'won':'lost';}
    const lineMatch=selection.match(/(over|under|peste|sub)\s*(\d+(?:[.,]\d+)?)/i);
    if(lineMatch){
      const line=Number(lineMatch[2].replace(',','.'));
      if(total===line)return 'void';
      return (/(over|peste)/.test(lineMatch[1])?total>line:total<line)?'won':'lost';
    }
  }
  if(/moneyline|winner|1x2|match result|full.?time result|half.?time result|second.?half result/.test(market)){
    if(/draw|tie/.test(selection))return result==='x'?'won':'lost';
    if(/home/.test(selection))return result==='1'?'won':'lost';
    if(/away/.test(selection))return result==='2'?'won':'lost';
    const homeName=norm(event?.teams?.find?.(team=>team.is_home)?.name||event?.home_team||'');
    const awayName=norm(event?.teams?.find?.(team=>team.is_away)?.name||event?.away_team||'');
    if(homeName&&selection.includes(homeName))return result==='1'?'won':'lost';
    if(awayName&&selection.includes(awayName))return result==='2'?'won':'lost';
    if(/^1$/.test(selection))return result==='1'?'won':'lost';
    if(/^2$/.test(selection))return result==='2'?'won':'lost';
    if(/^x$/.test(selection))return result==='x'?'won':'lost';
  }
  return 'pending';
}

module.exports={scoreInfo,settlePick};
