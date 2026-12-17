// Node.js backends: what they offer, how the app fits them, their own rules, and GraphQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempProject, cleanup, cli, write, read, commitAll } from '../helpers.mjs';
import { extractNodeApi, tsTypeToSchema } from '../../plugins/seneed/packs/backend/node/extractors/node-api.mjs';
import { scanJs } from '../../plugins/seneed/packs/backend/node/adapter/source.mjs';
import { parseGraphql } from '../../plugins/seneed/modules/api/graphql.mjs';

const NEST = {
  'package.json': '{"name":"shop-api","dependencies":{"@nestjs/core":"11","@prisma/client":"6"},"devDependencies":{"jest":"30","typescript":"5"},"scripts":{"start:dev":"nest start --watch","test":"jest"}}',
  'src/main.ts': "async function bootstrap() { const app = await NestFactory.create(AppModule); app.setGlobalPrefix('api'); app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' }); }\n",
  'src/orders/dto/create-order.dto.ts': `export enum OrderStatus { Open = 'open', Closed = 'closed', Lost = 'lost' }
export class CreateOrderDto {
  @IsString() sku: string;
  @IsInt()
  @Min(1)
  quantity: number;
  @IsOptional()
  @IsString()
  note?: string;
}
export class UpdateOrderDto extends PartialType(CreateOrderDto) {}
export class OrderDto {
  id: string;
  @Expose({ name: 'total_amount' }) total: number;
  status: OrderStatus;
  notes: string | null;
  lines: LineDto[];
}
export class LineDto { sku: string; }
`,
  'src/orders/orders.controller.ts': `import { OrdersService } from './orders.service';
@UseGuards(JwtAuthGuard)
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOkResponse({ type: [OrderDto] })
  async list(@Query('page', ParseIntPipe) page: number, @Query('status') status?: OrderStatus): Promise<OrderDto[]> {
    return this.orders.list(page);
  }

  // @Get('old') old() {}
  @Get(':id')
  findOne(@Param('id') id: string): Promise<OrderDto> { return this.orders.one(id); }

  @Post()
  @HttpCode(201)
  create(@Body() dto: CreateOrderDto): Promise<OrderDto> { return this.orders.create(dto); }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateOrderDto): Promise<OrderDto> { return this.orders.update(id, dto); }

  @Public()
  @Delete(':id')
  remove(@Param('id') id: string): Promise<void> {}
}
`,
  'src/orders/orders.service.ts': 'export class OrdersService { list(page: number) {} one(id: string) {} }\n',
};
const load = (files) => Object.entries(files).filter(([p]) => /\.(ts|js)$/.test(p)).map(([path, text]) => ({ path, text, feature: null }));
const put = (dir, files, root = '') => Object.entries(files).forEach(([p, t]) => write(dir, `${root}${p}`, t));
const ep = (r, id) => r.endpoints.find((e) => e.id === id);

test('node: NestJS controllers, prefixes, versions, DTOs and guards', () => {
  const r = extractNodeApi(load(NEST));
  assert.deepEqual(r.endpoints.map((e) => e.id).sort(), ['DELETE:/api/v1/orders/{id}', 'GET:/api/v1/orders', 'GET:/api/v1/orders/{id}', 'PATCH:/api/v1/orders/{id}', 'POST:/api/v1/orders']);
  const list = ep(r, 'GET:/api/v1/orders');
  assert.equal(list.response_model, 'List<OrderDto>');
  assert.deepEqual(list.parameters.map((p) => [p.name, p.required, p.type]), [['page', true, 'number'], ['status', false, 'string']]);
  assert.deepEqual([list.authentication, ep(r, 'DELETE:/api/v1/orders/{id}').authentication], ['bearer', null], '@Public wins over the guard');
  assert.deepEqual(r.models.CreateOrderDto.fields.map((f) => [f.json_name, f.type, f.required]), [['sku', 'string', true], ['quantity', 'number', true], ['note', 'string', false]]);
  assert.ok(r.models.UpdateOrderDto.fields.every((f) => !f.required), 'PartialType');
  const order = Object.fromEntries(r.models.OrderDto.fields.map((f) => [f.json_name, f]));
  assert.equal(order.total_amount.type, 'number');
  assert.deepEqual(order.status.enum, ['open', 'closed', 'lost']);
  assert.equal(order.notes.nullable, true);
  assert.equal(order.lines.ref, 'LineDto');
});

test('node: Express mounts, controllers in other files, zod and req.body', () => {
  const r = extractNodeApi(load({
    'src/app.ts': "import express from 'express';\nimport ordersRouter from './routes/orders';\nconst { usersRouter } = require('./routes/users');\nconst app = express();\napp.use(express.json());\napp.get('/health', (req, res) => res.send('ok'));\nconst v1 = express.Router();\napp.use('/api/v1', v1);\nv1.use('/orders', requireAuth, ordersRouter);\nv1.use('/users', usersRouter);\nconst x = app.get('env');\n",
    'src/routes/orders.ts': "import { Router } from 'express';\nimport * as orders from '../controllers/orders';\nimport { CreateOrder } from '../schemas';\nconst router = Router();\nrouter.get('/', orders.list);\nrouter.route('/:orderId').get(orders.one).delete(orders.remove);\nrouter.post('/', validate(CreateOrder), orders.create);\n// router.put('/never', x)\nrouter.get(`/${name}`, orders.list);\nexport default router;\n",
    'src/controllers/orders.ts': 'export const list = async (req: Request, res: Response) => { const page = req.query.page; res.json([]); };\nexport async function one(req, res) { res.json({}); }\nexport async function remove(req, res) {}\nexport async function create(req, res) { res.json({}); }\n',
    'src/schemas.ts': "export const CreateOrder = z.object({ sku: z.string().min(1), quantity: z.number().int(), kind: z.enum(['a', 'b']).optional() });\n",
    'src/routes/users.js': "const express = require('express');\nconst usersRouter = express.Router();\nusersRouter.post('/', async (req, res) => { const { email, name: full } = req.body; res.json({ id: req.body.id }); });\nmodule.exports = { usersRouter };\n",
  }));
  assert.deepEqual(r.endpoints.map((e) => e.id).sort(), ['DELETE:/api/v1/orders/{orderId}', 'GET:/api/v1/orders', 'GET:/api/v1/orders/{orderId}', 'GET:/health', 'POST:/api/v1/orders', 'POST:/api/v1/users']);
  assert.deepEqual(ep(r, 'GET:/api/v1/orders').parameters.map((p) => p.name), ['page'], 'the handler is in another file');
  assert.equal(ep(r, 'GET:/api/v1/orders').authentication, 'bearer');
  assert.equal(ep(r, 'POST:/api/v1/users').authentication, null);
  assert.deepEqual(r.models.CreateOrder.fields.map((f) => [f.name, f.type, f.required]), [['sku', 'string', true], ['quantity', 'number', true], ['kind', 'string', false]]);
  assert.deepEqual(r.models[ep(r, 'POST:/api/v1/users').request_model].fields.map((f) => f.name).sort(), ['email', 'id', 'name']);
  assert.ok(r.notes.some((n) => /run time/.test(n)));
});

test('node: Fastify prefixes, types and the source reader', () => {
  const r = extractNodeApi(load({ 'src/server.ts': "import Fastify from 'fastify';\nimport orders from './orders';\nconst fastify = Fastify();\nfastify.register(orders, { prefix: '/api/orders' });\n", 'src/orders.ts': "import { FastifyInstance } from 'fastify';\nexport default async function (fastify: FastifyInstance) { fastify.get('/:id', async (request) => ({ q: request.query.full })); }\n" }));
  assert.deepEqual(r.endpoints.map((e) => e.id), ['GET:/api/orders/{id}']);
  assert.deepEqual(tsTypeToSchema("'a' | 'b' | null"), { type: 'string', enum: ['a', 'b'], nullable: true });
  assert.equal(tsTypeToSchema('Array<OrderDto>').ref, 'OrderDto');
  const src = "const a = /['\"]/g; // it's\nconst b = `x ${c('}')} y`; const d = 4 / 2; /* ` */ const e = 'f';\n";
  const { code, strings } = scanJs(src);
  assert.equal(code.length, src.length);
  assert.match(code, /const d = 4 \/ 2;\s+const e = ' ';/);
  assert.match(strings, /const e = 'f'/);
});

const CLIENT = `import 'package:dio/dio.dart';
class OrderApi {
  OrderApi(this.dio);
  final Dio dio;
  Future<List<OrderModel>> list() async { final r = await dio.get('/orders'); return (r.data as List).map((e) => OrderModel.fromJson(e)).toList(); }
  Future<void> create(CreateOrderRequest request) async { await dio.post('/orders', data: request.toJson()); }
  Future<void> archive(String id) async { await dio.post('/orders/$id/archive'); }
  Future<void> replace(String id) async { await dio.put('/orders/$id'); }
}
class OrderModel {
  OrderModel({required this.id, required this.total, required this.notes, required this.customer});
  final String id; final double total; final String notes; final String customer;
  factory OrderModel.fromJson(Map<String, dynamic> json) => OrderModel(id: json['id'] as String, total: (json['total_amount'] as num).toDouble(), notes: json['notes'] as String, customer: json['customer'] as String);
}
class CreateOrderRequest {
  CreateOrderRequest({required this.sku});
  final String sku;
  Map<String, dynamic> toJson() => {'sku': sku};
}
`;

test('api backend: finds calls, fields and values that do not fit the backend', () => {
  const dir = tempProject(null);
  const server = tempProject(null);
  try {
    write(dir, 'pubspec.yaml', 'name: shop\ndependencies:\n  flutter:\n    sdk: flutter\n  dio: ^5.0.0\n');
    write(dir, 'lib/main.dart', 'void main() {}\n');
    write(dir, 'lib/features/orders/order_api.dart', CLIENT);
    assert.match(cli(dir, ['api', 'backend']).json.message, /no backend that Seneed can read/);
    put(dir, NEST, 'backend/');
    const r = cli(dir, ['api', 'backend']);
    assert.equal(r.code, 0, r.stdout);
    const text = r.json.problems.filter((p) => p.severity === 'problem').map((p) => `${p.endpoint} ${p.message}`).join('\n');
    assert.equal(r.json.assumed_prefix, '/api/v1');
    assert.match(text, /POST:\/orders\/\{id\}\/archive The backend has no such endpoint/);
    assert.match(text, /PUT:\/orders\/\{id\} The backend has this path only with .*PATCH/);
    assert.match(text, /GET:\/orders The backend needs the query parameter "page"/);
    assert.match(text, /GET:\/orders The app reads "\[\]\.customer"/);
    assert.match(text, /POST:\/orders The backend needs "quantity"/);
    assert.doesNotMatch(text, /total_amount|"sku"/, 'what fits is not reported');
    assert.match(read(dir, r.json.reports.markdown), /Not used by the app/);
    assert.deepEqual(cli(dir, ['api', 'scan']).json.endpoints.map((e) => e.source.split(':')[0]).filter((s) => s.startsWith('backend')), [], 'the two sides are not mixed');

    put(server, NEST);
    assert.equal(cli(dir, ['api', 'backend', server]).json.summary.backend_endpoints, 5, 'another folder');
    assert.match(cli(server, ['api', 'backend', dir]).json.message, /This project is the backend/);
    const own = cli(server, ['api', 'openapi']);
    assert.equal(own.json.paths, 2, 'a backend project documents its own API');
    assert.match(cli(dir, ['api', 'diff', 'backend', 'docs/none.json']).json.message, /Unknown API source/);
  } finally {
    cleanup(dir);
    cleanup(server);
  }
});

test('node: init, rules, tests and docs of a backend project', () => {
  const dir = tempProject(null);
  try {
    put(dir, NEST);
    put(dir, { 'src/users/users.controller.ts': "@Controller('users')\nexport class UsersController {}\n", 'src/users/users.service.ts': 'export class UsersService { find(id: string) {} }\n' });
    commitAll(dir);
    const init = cli(dir, ['init']);
    assert.deepEqual(init.json.project.technologies, ['node']);
    assert.deepEqual(init.json.facts.detected['node.features'].sort(), ['orders', 'users']);
    assert.equal(init.json.proposed_standards.naming.suffixes.service, '.service.ts');
    assert.equal(cli(dir, ['config', 'approve', '--by', 'Test Lead']).code, 0);
    commitAll(dir);
    write(dir, 'src/orders/bad.service.ts', "export class BadService {\n  a(id) { return db.query(`SELECT * FROM o WHERE id = ${id}`); }\n  b = process.env.JWT_SECRET || 'secret-1';\n  c() { console.log('x'); }\n}\n");
    write(dir, 'src/orders/good.service.ts', "// eval(x)\nexport class GoodService {\n  a(id) { return db.query('SELECT * FROM o WHERE id = $1', [id]); }\n  b = process.env.JWT_SECRET;\n  c() { logger.log(`console.log(${this.b.length})`); }\n}\n");
    write(dir, 'src/orders/helper.ts', 'export class HelperService {}\n');
    const found = cli(dir, ['review', '--deterministic-only']).json.findings;
    const rules = (f) => found.filter((x) => x.location.includes(f)).map((x) => x.rule).sort();
    assert.deepEqual(rules('bad.service.ts'), ['NODE-LOG-001', 'NODE-SEC-001', 'NODE-SEC-002']);
    assert.deepEqual(rules('good.service.ts'), []);
    assert.deepEqual(rules('helper.ts'), ['NODE-NAMING-002']);
    assert.equal(cli(dir, ['test']).json.without_tests.find((c) => c.name === 'OrdersService').suggested_file, 'src/orders/orders.service.spec.ts');
    assert.equal(cli(dir, ['docs', 'dev']).code, 0);
    assert.match(read(dir, 'docs/developer/setup.md'), /npm run start:dev/);
  } finally {
    cleanup(dir);
  }
});

test('api graphql: operations in files and in code, checked against the schema', () => {
  const dir = tempProject(null);
  try {
    write(dir, 'pubspec.yaml', 'name: shop\ndependencies:\n  flutter:\n    sdk: flutter\n');
    write(dir, 'lib/main.dart', 'void main() {}\n');
    write(dir, 'lib/queries.dart', "const orders = r'''\n  query Orders($page: Int!) {\n    orders(page: $page) { ...OrderParts customer { name } }\n  }\n''';\nconst bad = '''\n  mutation Cancel {\n    cancelOrder { id oldTotal missing }\n  }\n''';\nconst text = '''not graphql { at all }''';\n");
    write(dir, 'graphql/parts.graphql', 'fragment OrderParts on Order { id lines { sku } }\n');
    assert.ok(cli(dir, ['api', 'graphql']).json.notes.some((n) => /No schema/.test(n)));
    write(dir, 'graphql/schema.graphql', '"""Shop"""\ntype Query { orders(page: Int!, size: Int = 10): [Order!]! }\ntype Mutation { cancelOrder(id: ID!): Order }\ntype Order { id: ID! lines: [Line!]! customer: Customer oldTotal: Float @deprecated(reason: "Use total") }\ntype Line { sku: String! }\ntype Customer { name: String }\nenum S { A B }\nunion U = Order | Line\nscalar Date\n');
    const r = cli(dir, ['api', 'graphql']).json;
    assert.deepEqual(r.operations.map((o) => [o.type, o.name, o.fields[0], o.source]), [['query', 'Orders', 'orders', 'lib/queries.dart:2'], ['mutation', 'Cancel', 'cancelOrder', 'lib/queries.dart:7']]);
    assert.deepEqual(r.problems.map((p) => [p.severity, p.message, p.source]), [
      ['problem', 'Mutation.cancelOrder needs the argument "id".', 'lib/queries.dart:8'],
      ['problem', 'Order has no field "missing".', 'lib/queries.dart:8'],
      ['warning', 'Order.oldTotal is deprecated: Use total', 'lib/queries.dart:8'],
    ]);
  } finally {
    cleanup(dir);
  }
  assert.throws(() => parseGraphql('query { a('), /expected/);
});
