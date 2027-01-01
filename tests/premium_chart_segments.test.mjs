import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPremiumLink } from '../src/components/analytics/premiumChartSegments.ts';
import { _computeSegments } from 'chart.js/helpers';

test('both sides of a missing point connect with a dashed link within the same basket', () => {
  const rows = [{segment: 1, ce_change: 20}, null, {segment: 1, ce_change: 30}];
  assert.deepEqual(classifyPremiumLink(rows, 'ce_change', 0, 1), {gap: true, basketChange: false});
  assert.deepEqual(classifyPremiumLink(rows, 'ce_change', 1, 2), {gap: true, basketChange: false});
});

test('a missing quote is classified for the selected series without inventing values', () => {
  const rows = [{segment: 1, ce_change: 20}, {segment: 1, ce_change: null}, {segment: 1, ce_change: 30}];
  assert.deepEqual(classifyPremiumLink(rows, 'ce_change', 0, 1), {gap: true, basketChange: false});
});

test('basket changes remain distinct and ordinary adjacent points are solid', () => {
  const rows = [{segment: 1, ce_change: 20}, {segment: 1, ce_change: 30}, null, {segment: 2, ce_change: 0}];
  assert.deepEqual(classifyPremiumLink(rows, 'ce_change', 0, 1), {gap: false, basketChange: false});
  assert.deepEqual(classifyPremiumLink(rows, 'ce_change', 1, 2), {gap: true, basketChange: true});
  assert.deepEqual(classifyPremiumLink(rows, 'ce_change', 2, 3), {gap: true, basketChange: true});
});

test('Chart.js draws the connector across an actual skipped point', () => {
  const rows = [{segment: 1, ce_change: 20}, null, {segment: 1, ce_change: 30}];
  const line = {_datasetIndex: 0, _chart: {getContext: () => ({})}, points: [{skip:false}, {skip:true}, {skip:false}], options: {spanGaps:true, borderColor:'blue', borderDash:[]}};
  const segmentOptions = {setContext: ctx => {
    const link = classifyPremiumLink(rows, 'ce_change', ctx.p0DataIndex, ctx.p1DataIndex);
    return {...line.options, borderColor:link.basketChange ? 'transparent' : 'blue', borderDash:link.gap ? [5,5] : []};
  }};
  const segments = _computeSegments(line, segmentOptions);
  assert.ok(segments.some(segment => segment.start === 0 && segment.end === 2 && segment.style.borderColor === 'blue' && segment.style.borderDash.length === 2));
});
