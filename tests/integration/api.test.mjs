import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, cli, read, write, cleanup, FLUTTER_EXAMPLE, FIXTURES } from '../helpers.mjs';

const exists = (dir, rel) => fs.existsSync(path.join(dir, rel));

/** A backend contract matching the Flutter example (v1) and a changed one (v2). */
function contracts(dir) {
  const v1 = {
    openapi: '3.0.3',
    info: { title: 'Orders backend', version: '1.4.0' },
    servers: [{ url: 'https://staging.api.example.test' }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      schemas: {
        Customer: { type: 'object', required: ['id', 'full_name'], properties: { id: { type: 'string' }, full_name: { type: 'string' }, email: { type: 'string', nullable: true } } },
        OrderItem: { type: 'object', required: ['product_id', 'quantity'], properties: { product_id: { type: 'string' }, quantity: { type: 'integer' } } },
        Order: { type: 'object', required: ['id', 'status', 'total_amount'], properties: { id: { type: 'string' }, status: { type: 'string', enum: ['pending', 'confirmed', 'shipped'] }, total_amount: { type: 'number' }, items: { type: 'array', items: { $ref: '#/components/schemas/OrderItem' } } } },
        CreateOrder: { type: 'object', required: ['customer_id', 'items'], properties: { customer_id: { type: 'string' }, items: { type: 'array', items: { $ref: '#/components/schemas/OrderItem' } }, note: { type: 'string' } } },
      },
    },
    security: [{ bearer: [] }],
    paths: {
      '/api/v1/customers': { get: { tags: ['customers'], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Customer' } } } } } } } },
      '/api/v1/orders': {
        get: { tags: ['orders'], parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }, { name: 'status', in: 'query', schema: { type: 'string' } }], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Order' } } } } } } },
        post: { tags: ['orders'], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateOrder' } } } }, responses: { 201: { description: 'created', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } } } },
      },
      '/api/v1/orders/{orderId}': { get: { tags: ['orders'], parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } } } } },
      '/api/v1/orders/{orderId}/cancel': { post: { tags: ['orders'], parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 204: { description: 'cancelled' } } } },
    },
  };
  const v2 = structuredClone(v1);
  v2.info.version = '2.0.0';
  const c = v2.components.schemas;
  c.Customer = { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string', nullable: true } } };
  c.Order.properties.total_amount = { type: 'string' };
  c.Order.properties.status.enum.push('returned');
  c.CreateOrder.required.push('channel');
  c.CreateOrder.properties.channel = { type: 'string' };
  delete v2.paths['/api/v1/orders/{orderId}/cancel'];
  v2.paths['/api/v1/orders/{orderId}/invoice'] = { get: { tags: ['orders'], parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'ok' } } } };
  write(dir, 'backend/v1.json', JSON.stringify(v1));
  write(dir, 'backend/v2.json', JSON.stringify(v2));
}

test('api: scan, openapi, swagger, postman and validate on the Flutter example', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const scan = cli(dir, ['api', 'scan']);
    assert.equal(scan.code, 0, scan.stdout + scan.stderr);
    assert.deepEqual(scan.json.endpoints.map((e) => e.id).sort(), ['GET:/api/v1/customers', 'GET:/api/v1/orders', 'GET:/api/v1/orders/{id}', 'POST:/api/v1/orders', 'POST:/api/v1/orders/{id}/cancel']);
    assert.equal(scan.json.authentication.scheme, 'bearer');
    assert.ok(exists(dir, '.seneed/index/api.json'));
    assert.ok(fs.readdirSync(path.join(dir, '.seneed/api/snapshots')).length >= 1, 'a snapshot is kept for later comparisons');

    const sw = cli(dir, ['api', 'swagger']);
    assert.equal(sw.code, 0, sw.stdout);
    for (const f of ['docs/api/openapi.json', 'docs/api/index.html', 'docs/api/environments.json', 'docs/api/README.md', 'docs/api/assets/swagger-ui-bundle.js', 'docs/api/assets/LICENSE']) assert.ok(exists(dir, f), f);
    assert.doesNotMatch(read(dir, 'docs/api/index.html'), /https?:\/\/(unpkg|cdn)/, 'the explorer works offline (no CDN)');

    assert.equal(cli(dir, ['api', 'postman']).code, 0);
    const col = read(dir, 'docs/api/postman_collection.json');
    assert.match(col, /\{\{token\}\}/);
    assert.doesNotMatch(col, /Bearer [A-Za-z0-9]{12,}/, 'no real credentials');

    const v = cli(dir, ['api', 'validate']);
    assert.equal(v.code, 0, v.stdout);
    assert.equal(v.json.status, 'valid');
    assert.ok(v.json.results.length >= 4);

    // What Seneed generates must re-import without differences.
    assert.equal(cli(dir, ['api', 'diff', 'source', 'docs/api/openapi.json']).json.changes.length, 0, 'OpenAPI round trip');
    assert.equal(cli(dir, ['api', 'import', 'docs/api/postman_collection.json', '--as', 'reference', '--name', 'pm']).code, 0);
    assert.equal(cli(dir, ['api', 'diff', 'source', 'pm']).json.changes.length, 0, 'Postman round trip');
  } finally {
    cleanup(dir);
  }
});

test('api: contract import, breaking changes, impact and changelog', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    contracts(dir);
    const noClass = cli(dir, ['api', 'import', 'backend/v1.json']);
    assert.notEqual(noClass.code, 0, 'import requires --as');
    assert.match(noClass.stdout + noClass.stderr, /--as/);

    assert.equal(cli(dir, ['api', 'import', 'backend/v1.json', '--as', 'baseline']).code, 0);
    assert.equal(cli(dir, ['api', 'import', 'backend/v2.json', '--as', 'new_version']).code, 0);
    const again = cli(dir, ['api', 'import', 'backend/v2.json', '--as', 'baseline']);
    assert.notEqual(again.code, 0, 'an approved baseline is never replaced silently');

    const b = cli(dir, ['api', 'breaking']);
    assert.equal(b.code, 0, b.stdout);
    const got = b.json.breaking.map((c) => `${c.endpoint}|${c.kind}|${c.field ?? ''}|${c.classification}`);
    for (const want of [
      'POST /api/v1/orders/{orderId}/cancel|endpoint_removed||breaking',
      'GET /api/v1/customers|field_removed|[].full_name|breaking',
      'GET /api/v1/orders|type_changed|[].total_amount|breaking',
      'GET /api/v1/orders|enum_changed|[].status|potentially_breaking',
      'POST /api/v1/orders|field_added|channel|breaking',
    ]) assert.ok(got.includes(want), `${want}\n${got.join('\n')}`);
    assert.ok(b.json.rename_hints.some((h) => h.endpoint === 'GET /api/v1/customers'), 'full_name -> name is offered as a possible rename, not assumed');
    assert.ok(b.json.breaking.every((c) => c.migration), 'every change has a required action');

    const im = cli(dir, ['api', 'impact']);
    assert.equal(im.code, 0, im.stdout);
    const orders = im.json.impact.find((r) => r.endpoint === 'GET /api/v1/orders');
    assert.ok(orders.client_usage);
    assert.ok(orders.confirmed.some((x) => x.file === 'lib/features/orders/data/datasources/order_remote_data_source.dart'));
    assert.ok(orders.confirmed.some((x) => x.file === 'lib/features/orders/data/models/order_model.dart'));
    assert.deepEqual(orders.features, ['orders']);

    const cl = cli(dir, ['api', 'changelog']);
    assert.equal(cl.code, 0, cl.stdout);
    const md = read(dir, cl.json.files[0]);
    for (const h of ['## Added endpoints', '## Removed endpoints', '## Breaking and potentially breaking changes', '## Required developer actions', '## Unresolved contract questions']) assert.ok(md.includes(h), h);
    assert.match(md, /GET \/api\/v1\/orders\/\{orderId\}\/invoice/);

    const forced = cli(dir, ['api', 'import', 'backend/v2.json', '--as', 'baseline', '--force']);
    assert.equal(forced.code, 0);
    const reg = JSON.parse(read(dir, '.seneed/api/contracts/registry.json'));
    const archived = reg.contracts.filter((c) => c.classification === 'archived_baseline');
    assert.equal(archived.length, 1);
    assert.notEqual(archived[0].name, 'baseline', 'archived baselines get their own name');
    assert.ok(exists(dir, archived[0].file));
  } finally {
    cleanup(dir);
  }
});

test('api: imported Postman credentials are redacted and environment values dropped', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    write(dir, 'pm/collection.json', JSON.stringify({
      info: { name: 'Shop', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      auth: { type: 'bearer', bearer: [{ key: 'token', value: 'live-secret-token-1234567890', type: 'string' }] },
      item: [{ name: 'Orders', request: { method: 'GET', header: [{ key: 'X-Api-Key', value: 'k-9876543210abcdef' }], url: { raw: '{{baseUrl}}/api/v1/orders?page=1', host: ['{{baseUrl}}'], path: ['api', 'v1', 'orders'], query: [{ key: 'page', value: '1' }] } } }],
    }));
    write(dir, 'pm/env.json', JSON.stringify({ name: 'Staging', values: [{ key: 'baseUrl', value: 'https://staging.example.test', enabled: true }, { key: 'token', value: 'secret-env-token', enabled: true }] }));
    assert.equal(cli(dir, ['api', 'import', 'pm/collection.json', '--as', 'reference']).code, 0);
    const env = cli(dir, ['api', 'import', 'pm/env.json', '--as', 'reference']);
    assert.equal(env.code, 0, env.stdout);
    const stored = fs.readdirSync(path.join(dir, '.seneed/api/imports')).map((f) => read(dir, `.seneed/api/imports/${f}`)).join('\n') + read(dir, env.json.file);
    for (const secret of ['live-secret-token-1234567890', 'k-9876543210abcdef', 'secret-env-token']) assert.ok(!stored.includes(secret), `${secret} must not be stored`);
  } finally {
    cleanup(dir);
  }
});

test('api: compares against a git revision of the source', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const model = 'lib/features/customers/data/models/customer_model.dart';
    write(dir, model, read(dir, model).replace(/'full_name'/g, "'display_name'"));
    const d = cli(dir, ['api', 'diff', 'rev:HEAD', 'source']);
    assert.equal(d.code, 0, d.stdout);
    assert.ok(d.json.changes.some((c) => c.endpoint === 'GET /api/v1/customers' && c.field === '[].full_name' && c.kind === 'field_removed'), JSON.stringify(d.json.changes));
  } finally {
    cleanup(dir);
  }
});

test('api: Android and iOS projects extract endpoints (partial support)', () => {
  for (const [fixture, count] of [['android_api', 7], ['ios_api', 8]]) {
    const dir = tempProject(path.join(FIXTURES, fixture));
    try {
      cli(dir, ['init']);
      const scan = cli(dir, ['api', 'scan']);
      assert.equal(scan.code, 0, scan.stdout + scan.stderr);
      assert.equal(scan.json.endpoints.length, count, `${fixture}: ${JSON.stringify(scan.json.endpoints.map((e) => e.id))}`);
      assert.equal(cli(dir, ['api', 'openapi']).code, 0);
      assert.equal(cli(dir, ['api', 'diff', 'source', 'docs/api/openapi.json']).json.changes.length, 0, `${fixture} round trip`);
    } finally {
      cleanup(dir);
    }
  }
});
