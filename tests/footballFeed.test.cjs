'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeTeamName,teamSimilarity,matchFixtureToEvent,getModelProbability,getApiFootballProbability}=require('../src/footballFeed.cjs');

const model={
  oneXTwo:{home:0.50,draw:0.25,away:0.25},
  doubleChance:{'1X':0.75,'12':0.75,'X2':0.50},
  btts:{yes:0.55,no:0.45},
  totalGoals:{'1.5':{over:0.70,under:0.30},'2.5':{over:0.48,under:0.52}},
  goalIntervals:{'1-3':0.62,'1-4':0.78,'1-5':0.87,'2-4':0.51,'2-5':0.66,'2-6':0.74,'3-5':0.39,'3-6':0.48},
  homeGoals:{'0':0.15,'1':0.35,'2':0.30,'3':0.15,'4':0.05},
  awayGoals:{'0':0.30,'1':0.40,'2':0.20,'3':0.08,'4':0.02},
  halfTime:{oneXTwo:{home:0.35,draw:0.45,away:0.20},btts:{yes:0.20,no:0.80},totalGoals:{'0.5':{over:0.35,under:0.65},'1.5':{over:0.12,under:0.88}},homeGoals:{'0':0.4,'1':0.5,'2':0.1},awayGoals:{'0':0.6,'1':0.3,'2':0.1},goalIntervals:{'1-3':0.6}},
  secondHalf:{oneXTwo:{home:0.40,draw:0.30,away:0.30},btts:{yes:0.35,no:0.65},totalGoals:{'0.5':{over:0.45,under:0.55},'1.5':{over:0.2,under:0.8}},homeGoals:{'0':0.3,'1':0.5,'2':0.2},awayGoals:{'0':0.4,'1':0.4,'2':0.2},goalIntervals:{'1-3':0.7}},
  halfFullTime:{'1/1':0.25,'1/X':0.05,'1/2':0.02,'X/1':0.15,'X/X':0.20,'X/2':0.08,'2/1':0.05,'2/X':0.05,'2/2':0.15}
};

test('team names are normalized and common abbreviations matched',()=>{
  assert.equal(normalizeTeamName('Manchester United FC'),'manchester united');
  assert.equal(normalizeTeamName('Man Utd'),'manchester united');
  assert.ok(teamSimilarity('Tottenham Hotspur','Spurs')>0.95);
});

test('TheRundown event joins the correct historical/API fixture',()=>{
  const event={event_date:'2026-12-07T18:00:00Z',teams:[{name:'Man Utd',is_home:true},{name:'Tottenham Hotspur',is_away:true}]};
  const fixtures=[{date:'2026-12-07',home:'Manchester United',away:'Spurs',fixtureId:123}];
  const found=matchFixtureToEvent(event,fixtures);
  assert.equal(found.fixture.fixtureId,123);
  assert.ok(found.homeSimilarity>0.9&&found.awaySimilarity>0.9);
});

test('model maps winner, double chance, BTTS and goal intervals',()=>{
  assert.equal(getModelProbability({market:'Match Winner',selection:'Home',model,home:'Home FC',away:'Away FC'}),0.50);
  assert.equal(getModelProbability({market:'Double Chance',selection:'Home or Draw',model,home:'Home FC',away:'Away FC'}),0.75);
  assert.equal(getModelProbability({market:'Both Teams To Score',selection:'Yes',model}),0.55);
  assert.equal(getModelProbability({market:'Goal Range',selection:'2-6 goals',model}),0.74);
});

test('model maps total goals, team goals and half-time markets',()=>{
  assert.equal(getModelProbability({market:'Total Goals',selection:'Over',line:'2.5',model}),0.48);
  assert.ok(Math.abs(getModelProbability({market:'Home Team Total Goals',selection:'Over',line:'1.5',model})-0.50)<1e-8);
  assert.equal(getModelProbability({market:'Half Time Result',selection:'Draw',model}),0.45);
  assert.equal(getModelProbability({market:'Half Time/Full Time',selection:'Home/Draw',model}),0.05);
});

test('model maps second-half result, totals and goal intervals',()=>{
  assert.equal(getModelProbability({market:'Match Winner',selection:'Home',period:'2nd Half',model,home:'Home FC',away:'Away FC'}),0.40);
  assert.equal(getModelProbability({market:'Total Goals',selection:'Over',line:'0.5',period:'2nd Half',model}),0.45);
  assert.equal(getModelProbability({market:'Goal Range',selection:'1-3 goals',period:'2nd Half',model}),0.70);
});

test('API-Football percentages are mapped separately from market odds',()=>{
  const apiFootballPrediction={predictions:{percent:{home:'50%',draw:'25%',away:'25%'}}};
  assert.equal(getApiFootballProbability({market:'Match Winner',selection:'Home',apiFootballPrediction,home:'Home FC',away:'Away FC'}),0.50);
  assert.equal(getApiFootballProbability({market:'1X2',selection:'Draw',apiFootballPrediction,home:'Home FC',away:'Away FC'}),0.25);
  assert.equal(getApiFootballProbability({market:'Double Chance',selection:'1X',apiFootballPrediction}),0.75);
  assert.equal(getApiFootballProbability({market:'Total Goals',selection:'Over',apiFootballPrediction}),null);
});
