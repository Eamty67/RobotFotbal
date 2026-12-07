'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ALLOWED_GOAL_RANGES,
  isForbiddenMarket,
  isAllowedGoalInterval,
  isHighOverUnder,
  isEligibleMarket,
  isCoreFallbackMarket
} = require('../src/marketRules.cjs');

test('goal interval allow-list is exactly the requested set', () => {
  assert.deepEqual([...ALLOWED_GOAL_RANGES], [
    '1-3','1-4','1-5','2-4','2-5','2-6','3-5','3-6'
  ]);
  for (const range of ALLOWED_GOAL_RANGES) {
    assert.equal(isAllowedGoalInterval(range, '', 'Total Goals Range'), true, range);
  }
});

test('unsupported goal intervals are rejected', () => {
  for (const range of ['0-1','1-2','1-6','2-7','3-7','4-6']) {
    assert.equal(isAllowedGoalInterval(range, '', 'Goal Range'), false, range);
  }
});

test('ordinary goal totals are not mistaken for interval markets', () => {
  assert.equal(isAllowedGoalInterval('Over 1.5', '1.5', 'Total Goals'), true);
  assert.equal(isAllowedGoalInterval('Under 4.5', '4.5', 'Total Goals'), true);
});

test('all handicap and spread variants are blocked, including market ID 2', () => {
  assert.equal(isForbiddenMarket('Asian Handicap'), true);
  assert.equal(isForbiddenMarket('European Handicap'), true);
  assert.equal(isForbiddenMarket('Point Spread'), true);
  assert.equal(isForbiddenMarket('Market 2', '', 2), true);
  assert.equal(isForbiddenMarket('Match Winner'), false);
  assert.equal(isEligibleMarket('Match Winner', 1), true);
  assert.equal(isEligibleMarket('Asian Handicap', 99), false);
});

test('absurd goal totals are hidden but normal totals remain available', () => {
  assert.equal(isHighOverUnder('Under 20', '20', 'Total Goals'), true);
  assert.equal(isHighOverUnder('Under 30', '30', 'Total Goals'), true);
  assert.equal(isHighOverUnder('Over 6.5', '6.5', 'Total Goals'), false);
  assert.equal(isHighOverUnder('Under 9.5', '9.5', 'Total Goals'), false);
});

test('bounded fallback includes requested football market families but never handicap',()=>{
  assert.equal(isCoreFallbackMarket('Match Winner',1),true);
  assert.equal(isCoreFallbackMarket('Both Teams To Score',3),true);
  assert.equal(isCoreFallbackMarket('Second Half Total Goals',41),true);
  assert.equal(isCoreFallbackMarket('Player Shots on Target',99),true);
  assert.equal(isCoreFallbackMarket('Asian Handicap',99),false);
  assert.equal(isCoreFallbackMarket('Correct Score',99),false);
});
