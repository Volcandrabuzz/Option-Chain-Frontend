// Render the real table without a running browser or market-data connection.
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
try {
  const { default: Table } = await vite.ssrLoadModule('/src/components/OptionStrikeSignalTable.tsx');
  const strikeChain = [25100, 25200, 25400].map(strike => ({ strike, pe: {open_interest: 140174}, ce: {open_interest: 64070} }));
  const html = renderToStaticMarkup(React.createElement(Table, {
    strikeChain, selectedIndex: 'NIFTY', underlying: 25228.2,
    r1: 25400, r2: 25500, s1: 25200, s2: 25100,
  }));
  const text = html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  assert.match(text, /R1 CE: 25400/);
  assert.match(text, /R2 CE: 25500/);
  assert.match(text, /S1 PE: 25200/);
  assert.match(text, /S2 PE: 25100/);
  assert.doesNotMatch(text, /R2 CE: 25400/);
  assert.match(text, /1,40,174/);
  assert.match(text, /64,070/);
  console.log('PASS: nearest/farther labels preserved; an off-table R2 is not replaced by a visible strike.');
} finally {
  await vite.close();
}
