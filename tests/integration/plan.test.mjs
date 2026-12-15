import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, cli, read, write, cleanup, FLUTTER_EXAMPLE } from '../helpers.mjs';

const PAGE = 'lib/features/orders/presentation/pages/order_details_page.dart';
const user = (...texts) => ({ status: 'answered', items: texts.map((text) => ({ text, source: 'user' })) });
const skip = (reason) => ({ status: 'not_applicable', reason });
const DETAILS = {
  project: { summary: 'A Flutter shop app.', findings: [{ text: 'Orders use a Bloc.', ref: 'lib/features/orders/presentation/bloc/order_bloc.dart' }] },
  topics: {
    goal: user('Customers cancel an order themselves.'),
    users: user('Customers only.'),
    scope: user('Whole orders, not single items.'),
    flow: user('Open the order, press Cancel, confirm.'),
    rules: user('Only before the order ships.', 'A reason is required.'),
    screens: { status: 'answered', items: [{ text: 'The details page gets a Cancel button.', source: 'code', ref: `${PAGE}:3` }] },
    data: user('POST /orders/{id}/cancel'),
    edge_cases: user('Show an error and keep the order.'),
    quality: skip('Project standards are enough.'),
    delivery: skip('Nothing to wait for.'),
    acceptance: user('A shipped order has no Cancel button.'),
  },
};
const TASKS = {
  tasks: [
    { id: 'T2', title: 'Cancel button', description: 'Add the button.', files: [{ path: PAGE, action: 'modify' }], depends_on: ['T1'], covers: ['AC-1'], tests: ['No button when shipped'], done_when: ['The button works'] },
    { id: 'T1', title: 'Cancel use case', description: 'Add the use case.', files: [{ path: 'lib/features/orders/domain/usecases/cancel_order_usecase.dart', action: 'create' }], covers: ['BR-1', 'BR-2'], done_when: ['Tests pass'] },
  ],
};

function project() {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const run = (...args) => cli(dir, ['plan', ...args]);
  const input = (op, data) => {
    write(dir, '.seneed/cache/plans/input.json', JSON.stringify(data));
    return run(op, 'cancel-order', '--input', '.seneed/cache/plans/input.json');
  };
  return { dir, run, input };
}

test('plan: from a request to an approved, executable plan in the chosen folder', () => {
  const { dir, run, input } = project();
  try {
    write(dir, 'docs/requirements.md', 'Cancel before shipping.\n');
    const s = run('new', 'Cancel order', '--file', 'docs/requirements.md', '--output', 'plans/sprint-5');
    assert.equal(s.code, 0, s.stdout);
    assert.equal(s.json.plan, 'cancel-order');
    assert.equal(s.json.open.length, 12);
    assert.equal(s.json.open[0].topic, 'project', 'understanding the project comes first');
    assert.match(s.json.next, /First understand the whole project/);
    assert.ok(s.json.context.endpoints.length && s.json.context.screens.length, 'the API and the screens are read too');
    assert.deepEqual(s.json.context.related_features.map((f) => f.id), ['orders']);
    assert.ok(s.json.context.related_components.some((c) => c.name === 'OrderDetailsPage'));
    assert.equal(s.json.files[0].path, 'docs/requirements.md');

    const u = input('update', { ...DETAILS, questions: [{ topic: 'users', text: 'Can support staff cancel?', options: ['Yes', 'No'] }] });
    assert.deepEqual(u.json.open.map((o) => o.id), ['Q-1']);
    assert.equal(run('review', 'cancel-order').code, 1, 'an open question blocks the review');
    assert.equal(input('update', { answers: [{ id: 'Q-1', answer: 'No' }] }).json.open.length, 0);

    const r = run('review', 'cancel-order');
    assert.equal(r.json.state, 'in_review');
    assert.equal(r.json.review_file, 'plans/sprint-5/cancel-order/details.md');
    assert.equal(input('finalize', TASKS).code, 1, 'no final plan before approval');

    const c = run('changes', 'cancel-order', 'make', 'the', 'reason', 'optional');
    assert.equal(c.json.state, 'draft');
    assert.equal(run('review', 'cancel-order').code, 1, 'a requested change must be applied first');
    assert.equal(run('approve', 'cancel-order', '--by', 'Lead').code, 1);
    const v2 = input('update', { topics: { rules: { status: 'answered', items: [{ text: 'Only before the order ships.', source: 'user' }, { id: 'BR-2', text: 'A reason is optional.', source: 'user' }] } } });
    assert.deepEqual(v2.json.details.rules.items.map((i) => i.id), ['BR-1', 'BR-2'], 'items keep their numbers');
    assert.equal(v2.json.version, 2);
    assert.match(run('review', 'cancel-order').json.text, /A reason is optional\.[\s\S]*make the reason optional/);

    assert.equal(run('approve', 'cancel-order', '--by', 'Lead Dev').json.approved_by, 'Lead Dev');
    const f = input('finalize', TASKS);
    assert.equal(f.code, 0, f.stdout);
    assert.deepEqual(f.json.tasks.map((t) => t.id), ['T1', 'T2'], 'ordered by dependency');
    const plan = read(dir, 'plans/sprint-5/cancel-order/plan.md');
    assert.match(plan, /approved by Lead Dev/);
    assert.match(plan, /The project today[\s\S]*order_bloc\.dart/);
    assert.match(plan, /create `lib\/features\/orders\/domain\/usecases\/cancel_order_usecase\.dart`/);
    assert.equal(run('list').json.plans[0].state, 'ready');
    assert.equal(fs.existsSync(path.join(dir, 'docs/plans')), false);

    assert.equal(input('update', { topics: { users: user('Customers and admins.') } }).json.state, 'draft', 'new details cancel the approval');
    assert.equal(JSON.parse(read(dir, '.seneed/plans/cancel-order/plan.json')).approval, null);
  } finally {
    cleanup(dir);
  }
});

test('plan: assumptions, invented sources and skipped topics are not accepted', () => {
  const { dir, run, input } = project();
  try {
    run('new', 'cancel order');
    const guess = structuredClone(DETAILS);
    guess.topics.rules.items[1].source = 'assumption';
    assert.deepEqual(input('update', guess).json.open.map((o) => o.question), ['Please confirm or correct: A reason is required.']);
    const item = (i) => ({ topics: { rules: { status: 'answered', items: [{ text: 'x', ...i }] } } });
    const refused = {
      'file not attached': item({ source: 'file', ref: 'spec.pdf' }),
      'code that does not exist': item({ source: 'code', ref: 'lib/nope.dart:1' }),
      'code outside the project': item({ source: 'code', ref: '../x.dart' }),
      'source without a reference': item({ source: 'code' }),
      'unknown source': item({ source: 'guess' }),
      'answered with nothing': { topics: { rules: { status: 'answered', items: [] } } },
      'no reason': { topics: { rules: { status: 'not_applicable' } } },
      'required topic skipped': { topics: { acceptance: skip('no') } },
      'unknown question': { answers: [{ id: 'Q-9', answer: 'x' }] },
    };
    for (const [name, bad] of Object.entries(refused)) assert.equal(input('update', bad).json.status, 'refused', name);
    assert.equal(run('resume', 'cancel-order').json.details.rules.items.length, 2, 'a refused update changes nothing');
  } finally {
    cleanup(dir);
  }
});

test('plan: only the reviewed text can be approved, and hand edits are never lost', () => {
  const { dir, run, input } = project();
  try {
    run('new', 'cancel order');
    input('update', DETAILS);
    run('review', 'cancel-order');
    const file = 'docs/plans/cancel-order/details.md';
    write(dir, file, `${read(dir, file)}\nAlso refund the customer.\n`);
    assert.equal(run('approve', 'cancel-order', '--by', 'Lead').json.code, 'E_EDITED');
    run('changes', 'cancel-order', 'refund');
    input('update', { topics: { edge_cases: user('Refund the customer.') } });
    assert.equal(run('review', 'cancel-order').json.code, 'E_EDITED');
    assert.match(read(dir, file), /Also refund/);
    assert.equal(run('review', 'cancel-order', '--overwrite').code, 0);
    write(dir, file, read(dir, file).replace(/\n/g, '\r\n'));
    assert.equal(run('approve', 'cancel-order', '--by', 'Lead').code, 0, 'Windows line endings are not an edit');
  } finally {
    cleanup(dir);
  }
});

test('plan: tasks must match the project and cover the approved details', () => {
  const { dir, run, input } = project();
  try {
    run('new', 'cancel order');
    input('update', DETAILS);
    run('review', 'cancel-order');
    run('approve', 'cancel-order', '--by', 'Lead');
    const broken = (fn) => {
      const t = structuredClone(TASKS);
      fn(t.tasks);
      return input('finalize', t);
    };
    const cases = [
      [(t) => (t[1].depends_on = ['T2']), /circle/],
      [(t) => (t[0].depends_on = ['T9']), /T9, which does not exist/],
      [(t) => (t[0].files[0].path = 'lib/nope.dart'), /does not exist/],
      [(t) => (t[0].files[0].action = 'create'), /already exists/],
      [(t) => (t[0].files[0].path = '../x.dart'), /escapes the project/],
      [(t) => (t[0].covers = []), /No task covers AC-1/],
      [(t) => (t[1].covers = ['BR-1']), /No task covers the business rule BR-2/],
      [(t) => (t[0].covers = ['AC-1', 'AC-7']), /AC-7, which is not/],
      [(t) => (t[0].done_when = []), /done_when/],
    ];
    for (const [fn, message] of cases) {
      const r = broken(fn);
      assert.equal(r.code, 1, String(message));
      assert.match(r.json.message, message);
    }
    assert.equal(fs.existsSync(path.join(dir, 'docs/plans/cancel-order/plan.md')), false);
    const untested = broken((t) => delete t[0].tests);
    assert.equal(untested.code, 0, untested.stdout);
    assert.match(untested.json.warnings[0], /No test is planned for AC-1/);
  } finally {
    cleanup(dir);
  }
});

test('plan: one plan for a mobile app and a backend Seneed cannot analyse', () => {
  const dir = tempProject(null);
  const run = (...args) => cli(dir, ['plan', ...args]);
  const record = (project) => {
    write(dir, '.seneed/cache/plans/input.json', JSON.stringify({ project }));
    return run('update', 'cancel-order', '--input', '.seneed/cache/plans/input.json').json;
  };
  try {
    fs.cpSync(FLUTTER_EXAMPLE, path.join(dir, 'mobile'), { recursive: true });
    write(dir, 'backend/package.json', '{"name":"api"}');
    write(dir, 'backend/src/orders/routes.js', 'app.get("/orders", list);\n');
    write(dir, 'backend/node_modules/x/package.json', '{}');
    write(dir, 'scripts/seed.py', 'pass\n');
    const { context } = run('new', 'cancel order').json;
    assert.ok(context.analysed.some((a) => a.technology === 'flutter' && a.root === 'mobile'));
    assert.deepEqual(context.read_yourself.map((r) => [r.root, r.technology, r.source_files]), [['backend', 'Node.js', 1], ['scripts', null, 1]]);

    assert.equal(record({ summary: 'A shop.' }).status, 'refused', 'a summary must name the files that were read');
    assert.equal(record({ summary: 'A shop.', findings: [{ text: 'x', ref: 'backend/nope.js' }] }).status, 'refused');
    const ok = record({ summary: 'A shop.', findings: [{ text: 'Express routes', ref: 'backend/src/orders/routes.js:1' }] });
    assert.ok(!ok.open.some((o) => o.topic === 'project'));
  } finally {
    cleanup(dir);
  }
});

test('plan: an empty project has nothing to read', () => {
  const dir = tempProject(null);
  try {
    cli(dir, ['plan', 'new', 'first feature']);
    write(dir, 'i.json', JSON.stringify({ project: { summary: 'A new, empty project.' } }));
    assert.equal(cli(dir, ['plan', 'update', 'first-feature', '--input', 'i.json']).json.status, 'completed');
  } finally {
    cleanup(dir);
  }
});

test('plan: names, files and locations', () => {
  const { dir, run } = project();
  const other = tempProject(null, { gitInit: false });
  try {
    assert.equal(run('new', 'إلغاء الطلب').json.plan, 'إلغاء-الطلب', 'names in any language');
    assert.equal(run('new', '../../evil').json.plan, 'evil', 'a name cannot leave the plans folder');
    assert.equal(run('new', '!!!').code, 1);
    assert.equal(run('new', 'evil').code, 1, 'a plan is never replaced');
    assert.equal(run('new', 'x1', '--file', 'missing.pdf').code, 1);
    assert.equal(fs.existsSync(path.join(dir, '.seneed/plans/x1')), false);
    const named = run('new', 'refund', '--output', 'plans/refund.md');
    assert.equal(named.code, 0, named.stdout);
    assert.deepEqual(JSON.parse(read(dir, '.seneed/plans/refund/plan.json')).output.files, { details: 'refund-details.md', plan: 'refund.md' });
    write(other, 'spec.md', 'x');
    const out = run('new', 'with file', '--file', path.join(other, 'spec.md'));
    assert.deepEqual(out.json.files.map((f) => [f.name, f.path]), [['spec.md', null]], 'the path of an outside file is not stored');
    assert.match(run('resume', 'refnd').json.message, /Did you mean "refund"/);
  } finally {
    cleanup(dir);
    cleanup(other);
  }
});
