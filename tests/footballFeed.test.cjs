'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeTeamName,teamSimilarity,matchFixtureToEvent}=require('../src/footballFeed.cjs');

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
