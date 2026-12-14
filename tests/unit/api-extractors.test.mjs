import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FIXTURES, FLUTTER_EXAMPLE } from '../helpers.mjs';
import { extractKotlinApi, evalKotlinString, kotlinTypeToSchema } from '../../plugins/seneed/packs/mobile/android/extractors/kotlin-api.mjs';
import { extractSwiftApi, evalSwiftString, swiftTypeToSchema } from '../../plugins/seneed/packs/mobile/ios/extractors/swift-api.mjs';
import { extractDartApi } from '../../plugins/seneed/packs/mobile/flutter/extractors/dart-api.mjs';
import { diffIndexes, migrationFor } from '../../plugins/seneed/modules/api/diff.mjs';
import { fromOpenApi } from '../../plugins/seneed/modules/api/importers.mjs';
import { toOpenApi } from '../../plugins/seneed/modules/api/generate.mjs';

function load(root, re) {
  const out = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (re.test(p)) out.push({ path: path.relative(root, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8'), feature: p.match(/[\\/](?:feature|Features|features)[\\/](\w+)/)?.[1]?.toLowerCase() ?? null });
    }
  };
  walk(root);
  return out;
}

const ids = (r) => r.endpoints.map((e) => e.id).sort();
const ep = (r, id) => r.endpoints.find((e) => e.id === id);

test('kotlin: Retrofit (Kotlin and Java), constants, enums, Gson names, forms, @HTTP, build types', () => {
  const root = path.join(FIXTURES, 'android_api');
  const r = extractKotlinApi(load(root, /\.(kt|java)$/), { gradle: load(root, /build\.gradle\.kts$/) });
  assert.deepEqual(ids(r), ['DELETE:/api/v1/orders/{id}', 'GET:/api/v1/customers', 'GET:/api/v1/orders', 'GET:/api/v1/orders/{id}', 'POST:/api/v1/orders', 'POST:/api/v1/orders/{id}/cancel', 'POST:/api/v1/orders/{id}/notes']);
  assert.ok(!r.endpoints.some((e) => e.path.includes('legacy')), 'commented-out endpoints are ignored');
  const list = ep(r, 'GET:/api/v1/orders');
  assert.equal(list.response_model, 'List<OrderDto>');
  assert.deepEqual(list.parameters.map((p) => [p.name, p.required, p.type]), [['page', true, 'integer'], ['status', false, 'string']]);
  assert.deepEqual(list.pagination, { style: 'page', parameters: ['page'] });
  assert.equal(ep(r, 'POST:/api/v1/orders').request_model, 'CreateOrderRequest');
  assert.equal(ep(r, 'POST:/api/v1/orders/{id}/cancel').response_model, null, 'Response<Unit> has no body');
  assert.equal(ep(r, 'DELETE:/api/v1/orders/{id}').request_model, 'DeleteReason', '@HTTP with a body');
  assert.equal(ep(r, 'POST:/api/v1/orders/{id}/notes').request_content_type, 'application/x-www-form-urlencoded');
  assert.deepEqual(r.models.AddNoteForm.fields.map((f) => [f.json_name, f.required]), [['text', true], ['pinned', false]]);
  const order = Object.fromEntries(r.models.OrderDto.fields.map((f) => [f.json_name, f]));
  assert.equal(order.total_amount.type, 'number');
  assert.deepEqual(order.status.enum, ['pending', 'confirmed', 'shipped']);
  assert.equal(order.items.ref, 'OrderItemDto');
  assert.equal(order.items.required, false);
  assert.deepEqual(r.models.CustomerDto.fields.map((f) => f.json_name), ['id', 'full_name', 'email'], 'Java POJO fields, static constants skipped');
  assert.equal(ep(r, 'GET:/api/v1/customers').authentication, 'bearer');
  assert.equal(r.authentication.scheme, 'bearer');
  assert.deepEqual(r.base_urls.map((b) => [b.environment, b.value]), [['debug', 'https://staging.api.acme.test'], ['release', 'https://api.acme.test']]);
});

test('kotlin helpers: string templates, constants and types', () => {
  const lookup = (n) => ({ V1: 'api/v1', 'Paths.V1': 'api/v1' })[n] ?? null;
  assert.equal(evalKotlinString('"$V1/orders/${id}"', lookup).value, 'api/v1/orders/{id}');
  assert.equal(evalKotlinString('Paths.V1 + "/x"', lookup).value, 'api/v1/x');
  assert.deepEqual(evalKotlinString('base() + "/x"', lookup).unresolved, ['base()']);
  assert.deepEqual(kotlinTypeToSchema('List<Long>?'), { type: 'array', items: 'integer', nullable: true });
  assert.equal(kotlinTypeToSchema('Instant').format, 'date-time');
});

test('swift: URLSession, Alamofire, Moya targets, Codable with CodingKeys and snake_case', () => {
  const r = extractSwiftApi(load(path.join(FIXTURES, 'ios_api'), /\.swift$/));
  assert.deepEqual(ids(r), ['GET:/api/v1/customers', 'GET:/api/v1/orders', 'GET:/api/v1/orders/{id}', 'GET:/api/v1/products', 'GET:/api/v1/products/{id}', 'POST:/api/v1/customers/{id}/deactivate', 'POST:/api/v1/orders', 'PUT:/api/v1/products/{id}/stock']);
  assert.ok(!r.endpoints.some((e) => e.path.includes('v0')), 'commented-out code is ignored');
  assert.equal(ep(r, 'GET:/api/v1/orders').response_model, 'List<OrderDTO>');
  assert.deepEqual(ep(r, 'GET:/api/v1/orders').parameters, [{ name: 'page', in: 'query', required: true, type: 'integer' }]);
  assert.equal(ep(r, 'POST:/api/v1/orders').request_model, 'CreateOrderRequest');
  assert.equal(ep(r, 'GET:/api/v1/orders/{id}').response_model, 'OrderDTO', 'interpolated base URL is not a path parameter');
  assert.equal(ep(r, 'GET:/api/v1/customers').client, 'alamofire');
  assert.deepEqual(ep(r, 'GET:/api/v1/customers').parameters.map((p) => p.name), ['search'], 'GET dictionary parameters become query parameters');
  assert.equal(ep(r, 'PUT:/api/v1/products/{id}/stock').client, 'moya');
  assert.ok(ep(r, 'GET:/api/v1/products').unresolved.length > 0, 'enum cases are honest about unknown models');
  const order = Object.fromEntries(r.models.OrderDTO.fields.map((f) => [f.name, f]));
  assert.equal(order.totalAmount.json_name, 'total_amount', 'convertFromSnakeCase');
  assert.deepEqual(order.status.enum, ['pending', 'confirmed', 'SHIPPED']);
  assert.equal(order.createdAt.format, 'date-time');
  assert.ok(!('isLocal' in order), 'computed properties are not fields');
  assert.deepEqual(r.models.OrderItemDTO.fields.map((f) => f.json_name), ['product_id', 'qty'], 'CodingKeys win');
  assert.equal(r.authentication.scheme, 'bearer');
  assert.ok(r.base_urls.some((b) => b.value === 'https://catalog.acme.test'));
});

test('swift helpers: interpolation and types', () => {
  const v = evalSwiftString('"/orders/\\(order.id)/items"', () => null);
  assert.equal(v.value, '/orders/{id}/items');
  assert.deepEqual(swiftTypeToSchema('[String: Int]?'), { type: 'object', nullable: true });
  assert.deepEqual(swiftTypeToSchema('[UUID]'), { type: 'array', items: 'string', nullable: false });
});

test('dart: the Flutter example extracts 5 endpoints with models', () => {
  const r = extractDartApi(load(path.join(FLUTTER_EXAMPLE, 'lib'), /\.dart$/));
  assert.deepEqual(ids(r), ['GET:/api/v1/customers', 'GET:/api/v1/orders', 'GET:/api/v1/orders/{id}', 'POST:/api/v1/orders', 'POST:/api/v1/orders/{id}/cancel']);
  assert.equal(ep(r, 'GET:/api/v1/orders').response_model, 'List<OrderModel>');
});

test('diff: classifications and migrations; generated OpenAPI re-imports without changes', () => {
  const r = extractDartApi(load(path.join(FLUTTER_EXAMPLE, 'lib'), /\.dart$/));
  const source = { schema_version: 1, source: 'source_code', endpoints: r.endpoints, models: r.models, base_urls: r.base_urls, metadata: {} };
  const spec = toOpenApi(source, { title: 't', version: '1' });
  const back = { ...fromOpenApi(spec, { file: 'openapi.json' }), schema_version: 1 };
  assert.deepEqual(diffIndexes(source, back).changes, [], 'lossless round trip');

  const v2 = structuredClone(spec);
  delete v2.paths['/api/v1/orders/{id}/cancel'];
  v2.components.schemas.OrderModel.properties.total_amount = { type: 'string' };
  const d = diffIndexes(back, { ...fromOpenApi(v2), schema_version: 1 });
  const kinds = d.changes.map((c) => `${c.kind}:${c.classification}`);
  assert.ok(kinds.includes('endpoint_removed:breaking'), kinds.join());
  assert.ok(kinds.includes('type_changed:breaking'), kinds.join());
  assert.match(migrationFor({ kind: 'enum_changed', side: 'response', before: 'a, b', after: 'a, b, c' }), /`c`/);
  assert.doesNotMatch(migrationFor({ kind: 'enum_changed', side: 'response', before: 'a, b', after: 'a, b, c' }), /stop sending/);
});
