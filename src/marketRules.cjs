'use strict';

const ALLOWED_GOAL_RANGES = Object.freeze([
  '1-3','1-4','1-5','2-4','2-5','2-6','3-5','3-6'
]);
const FORBIDDEN_MARKET_TERMS = Object.freeze([
  'handicap','spread','correct score','correct-score','exact score',
  'futures','outright','winning margin','alternate spread'
]);
const RANGE_PATTERN = /(?:^|[^0-9])(\d{1,2})\s*(?:[-–]|to|p[aă]n[aă]\s+la)\s*(\d{1,2})(?:[^0-9]|$)/i;

function isForbiddenMarket(market, outcome = '', marketId) {
  const value = (String(market || '') + ' ' + String(outcome || '')).toLowerCase();
  if (String(marketId ?? '') === '2') return true;
  return FORBIDDEN_MARKET_TERMS.some(term => value.includes(term)) ||
    /\b(asian|european)\s+(line|spread)\b/i.test(value);
}

function isIntervalMarket(market, outcome = '', line = '') {
  const name = String(market || '');
  const text = String(outcome || '') + ' ' + String(line ?? '');
  return /(goal.?range|goal.?interval|goals.?range|goals.?interval|goal.?band|total.?goals.?range|total.?goal.?range|goals.?scored.?range|exact.?goals.?range)/i.test(name) ||
    RANGE_PATTERN.test(text);
}

function isAllowedGoalInterval(outcome, line, market) {
  const text = String(outcome || '') + ' ' + String(line ?? '') + ' ' + String(market || '');
  const match = text.match(RANGE_PATTERN);
  if (!match) return !isIntervalMarket(market, outcome, line);
  const low = Number(match[1]);
  const high = Number(match[2]);
  return ALLOWED_GOAL_RANGES.includes(low + '-' + high);
}

function isHighOverUnder(outcome, line, market) {
  const combined = (String(market || '') + ' ' + String(outcome || '')).toLowerCase();
  if (!/(total|over|under|goals|team total)/.test(combined)) return false;
  const fromOutcome = (String(outcome || '').match(/(?:over|under|peste|sub)\s*(\d+(?:[.,]\d+)?)/i) || [])[1];
  const raw = String(line ?? '') || fromOutcome || '';
  const value = Number(String(raw).replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
  return Number.isFinite(value) && value >= 10.5;
}

const CORE_FALLBACK_TERMS=[
  'moneyline','winner','1x2','match result','double chance','draw no bet',
  'total goals','goal total','goals over','over/under','goal range','goal interval',
  'goal band','both teams','btts','team total','team goals','first half','second half',
  'half time','halftime','half-time','corner','card','booking','offside','save',
  'player to score','player goalscorer','player shots','shots on target','player assist'
];
function isCoreFallbackMarket(name,marketId){
  if(isForbiddenMarket(name,'',marketId))return false;
  const value=String(name||'').toLowerCase();
  return CORE_FALLBACK_TERMS.some(term=>value.includes(term));
}

function isEligibleMarket(market, marketId) {
  const name = String(market || '').trim();
  return !!name && !isForbiddenMarket(name, '', marketId);
}

module.exports = {
  ALLOWED_GOAL_RANGES,
  FORBIDDEN_MARKET_TERMS,
  isForbiddenMarket,
  isIntervalMarket,
  isAllowedGoalInterval,
  isHighOverUnder,
  isEligibleMarket,
  isCoreFallbackMarket
};
