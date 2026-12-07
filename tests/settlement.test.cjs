'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {scoreInfo,settlePick}=require('../src/settlement.cjs');

const event=(home,away,halfHome=0,halfAway=0,status='Match Finished')=>({
  event_status:status,
  score:{score_home:home,score_away:away,halftime:{home:halfHome,away:halfAway}},
  teams:[{name:'Home FC',is_home:true},{name:'Away FC',is_away:true}]
});

test('full-time winner, totals and allowed goal intervals settle from final score',()=>{
  const e=event(2,1,1,0);
  assert.equal(settlePick({market:'Match Winner',selection:'Home'},e),'won');
  assert.equal(settlePick({market:'Total Goals',selection:'Over 1.5'},e),'won');
  assert.equal(settlePick({market:'Total Goals',selection:'Under 2.5'},e),'lost');
  assert.equal(settlePick({market:'Goal Range',selection:'1-3 goals'},e),'won');
});

test('double chance settles textual and numeric selections correctly',()=>{
  const e=event(1,1,0,0);
  assert.equal(settlePick({market:'Double Chance',selection:'Home or Draw'},e),'won');
  assert.equal(settlePick({market:'Double Chance',selection:'1X'},e),'won');
  assert.equal(settlePick({market:'Double Chance',selection:'12'},e),'lost');
  assert.equal(settlePick({market:'Double Chance',selection:'Draw or Away'},e),'won');
});

test('first half, second half and half-time/full-time settle separately',()=>{
  const e=event(1,1,1,0);
  assert.equal(settlePick({market:'Half Time Result',selection:'Home',period:'1st Half'},e),'won');
  assert.equal(settlePick({market:'Second Half Result',selection:'Draw',period:'2nd Half'},event(2,1,1,0)),'won');
  assert.equal(settlePick({market:'Half Time/Full Time',selection:'Home/Draw'},e),'won');
  assert.equal(settlePick({market:'Half Time/Full Time',selection:'Draw/Home'},e),'lost');
});

test('pending, void and null scores are not misclassified as 0-0',()=>{
  assert.equal(settlePick({market:'Match Winner',selection:'Home'},event(2,0,0,0,'Not Started')),'pending');
  assert.equal(settlePick({market:'Match Winner',selection:'Home'},event(2,0,0,0,'Match Cancelled')),'void');
  assert.equal(scoreInfo({event_status:'Match Finished',score:{score_home:null,score_away:null}}).home.toString(),'NaN');
  assert.equal(settlePick({market:'Half Time Result',selection:'Draw'},{
    event_status:'Match Finished',score:{score_home:1,score_away:0}
  }),'pending');
});

test('corner, card and red-card markets settle from match statistics',()=>{
  const e={...event(2,1),apiStats:{home:{corners:5,yellowCards:1,redCards:0},away:{corners:4,yellowCards:1,redCards:1}}};
  assert.equal(settlePick({market:'Total Corners',selection:'Over 8.5'},e),'won');
  assert.equal(settlePick({market:'Total Cards',selection:'Under 3.5'},e),'won');
  assert.equal(settlePick({market:'Red Card',selection:'Yes'},e),'won');
  assert.equal(settlePick({market:'Home Corners',selection:'Over 5.5'},e),'lost');
});

test('player goals and shots settle from API-Football player stats',()=>{
  const e={...event(2,1),apiPlayerStats:{haaland:{name:'Erling Haaland',goals:1,assists:0,shots:4,shotsOnTarget:2,yellowCards:0,redCards:0}}};
  assert.equal(settlePick({market:'Player To Score',selection:'Erling Haaland'},e),'won');
  assert.equal(settlePick({market:'Player Shots on Target',selection:'Erling Haaland Over 1.5'},e),'won');
  assert.equal(settlePick({market:'Player Assists',selection:'Erling Haaland Over 0.5'},e),'lost');
});
