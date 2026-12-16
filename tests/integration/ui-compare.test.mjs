// /seneed:ui compare: design tokens, Figma variables and plain lists against the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { FIXTURES, tempProject, cleanup, cli, write } from '../helpers.mjs';
import { readDesign } from '../../plugins/seneed/modules/ui/compare.mjs';

test('ui compare: same, different, renamed, missing and extra values', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_ui'));
  try {
    write(dir, 'design.json', JSON.stringify({ 'Colors/Danger': '#D32F2F', 'Color/Brand': '#1E88E6', Accent: '#00FF00', 'Font/Heading': 'Font(family: "Cairo", size: 24, weight: 700)', 'Spacing/Huge': 99 }));
    const r = cli(dir, ['ui', 'compare', 'design.json']);
    assert.equal(r.code, 0, r.stdout);
    const by = Object.fromEntries(r.json.results.filter((x) => x.design).map((x) => [x.design, x.status]));
    assert.equal(by['Color/Brand'], 'different');
    assert.equal(by.Accent, 'missing');
    assert.equal(by['Spacing/Huge'], 'missing');
    assert.ok(!('Colors/Danger' in by), 'equal values are only counted');
    assert.match(cli(dir, ['ui', 'compare', 'nothing.json']).json.message, /not found/);
    write(dir, 'empty.json', '{"a": "b"}');
    assert.match(cli(dir, ['ui', 'compare', 'empty.json']).json.message, /no colors/);
    assert.equal(cli(dir, ['ui', 'compare']).code, 1);
  } finally {
    cleanup(dir);
  }
});

test('ui compare: a report written by Seneed matches the same app', () => {
  const dir = tempProject(path.join(FIXTURES, 'flutter_ui'));
  try {
    cli(dir, ['ui', 'report']);
    const s = cli(dir, ['ui', 'compare', 'docs/ui/design-tokens.json']).json.summary;
    assert.ok(s.same > 3, JSON.stringify(s));
    assert.deepEqual([s.different, s.missing], [0, 0], JSON.stringify(s));
  } finally {
    cleanup(dir);
  }
});

test('design formats: tokens with links, Figma variables with modes', () => {
  const tokens = readDesign({ color: { $type: 'color', blue: { $value: '#1e88e5' }, brand: { $value: '{color.blue}' } }, radius: { card: { $type: 'dimension', $value: { value: 12, unit: 'px' } } } });
  assert.deepEqual(tokens.map((t) => [t.kind, t.name, t.value]), [['color', 'color.blue', '#1E88E5'], ['color', 'color.brand', '#1E88E5'], ['radius', 'radius.card', 12]]);
  const figma = readDesign({ meta: { variableCollections: { c: { modes: [{ modeId: '1', name: 'Light' }, { modeId: '2', name: 'Dark' }] } }, variables: { a: { id: 'a', name: 'blue', resolvedType: 'COLOR', valuesByMode: { 1: { r: 0, g: 0, b: 1, a: 1 }, 2: { r: 1, g: 1, b: 1, a: 0.5 } } }, b: { id: 'b', name: 'brand', resolvedType: 'COLOR', valuesByMode: { 1: { type: 'VARIABLE_ALIAS', id: 'a' } } }, s: { id: 's', name: 'spacing/m', resolvedType: 'FLOAT', valuesByMode: { 1: 16 } } } } });
  assert.deepEqual(figma.map((t) => [t.name, t.theme, t.value]), [['blue', null, '#0000FF'], ['blue', 'dark', '#FFFFFF80'], ['brand', null, '#0000FF'], ['spacing/m', null, 16]]);
});
