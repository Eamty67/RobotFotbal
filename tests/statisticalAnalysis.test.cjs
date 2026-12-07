'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyzeMatch,estimateSelectionProbability}=require('../src/statisticalAnalysis.cjs');
const results=[
 {date:'2026-11-20',home:'Gazde FC',away:'A',homeGoals:2,awayGoals:0},
 {date:'2026-11-12',home:'Gazde FC',away:'B',homeGoals:1,awayGoals:1},
 {date:'2026-11-04',home:'Gazde FC',away:'C',homeGoals:3,awayGoals:1},
 {date:'2026-10-25',home:'Gazde FC',away:'D',homeGoals:0,awayGoals:1},
 {date:'2026-10-18',home:'Gazde FC',away:'E',homeGoals:2,awayGoals:2},
 {date:'2026-11-19',home:'F',away:'Oaspeti FC',homeGoals:0,awayGoals:1},
 {date:'2026-11-11',home:'G',away:'Oaspeti FC',homeGoals:2,awayGoals:2},
 {date:'2026-11-03',home:'H',away:'Oaspeti FC',homeGoals:1,awayGoals:3},
 {date:'2026-10-24',home:'I',away:'Oaspeti FC',homeGoals:2,awayGoals:0},
 {date:'2026-10-17',home:'J',away:'Oaspeti FC',homeGoals:1,awayGoals:1}
];
test('keeps home and away form separate and takes last five in each venue',()=>{
 const a=analyzeMatch({home:'Gazde FC',away:'Oaspeti FC',results});
 assert.equal(a.homeForm.played,5);
 assert.equal(a.awayForm.played,5);
 assert.equal(a.homeForm.wins,2);
 assert.equal(a.awayForm.wins,2);
 assert.equal(a.dataCoverage.complete,true);
});
test('does not invent probability when fewer than five venue-specific results exist',()=>{
 const a=analyzeMatch({home:'Gazde FC',away:'Oaspeti FC',results:results.slice(0,7)});
 assert.equal(a.model,null);
 assert.equal(estimateSelectionProbability(a,'1X2','Gazde FC'),null);
});
test('calculates independent statistical estimates without odds input',()=>{
 const a=analyzeMatch({home:'Gazde FC',away:'Oaspeti FC',results});
 const p=estimateSelectionProbability(a,'Both Teams To Score','Yes');
 assert.ok(p>0&&p<1);
 assert.equal(estimateSelectionProbability(a,'Total Goals','2-4'),a.model.goalIntervals['2-4']);
 assert.equal(estimateSelectionProbability(a,'Handicap','Home'),null);
});
