import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanDart, parseDirectives, classifyDart } from '../../plugins/seneed/packs/mobile/flutter/adapter/dart-source.mjs';
import flutter from '../../plugins/seneed/packs/mobile/flutter/adapter/index.mjs';
import android from '../../plugins/seneed/packs/mobile/android/adapter/index.mjs';
import ios from '../../plugins/seneed/packs/mobile/ios/adapter/index.mjs';

test('dart scanner ignores commented and quoted code', () => {
  const src = [
    "import 'package:app/a.dart';",
    "// import 'package:app/commented.dart';",
    '/* outer /* nested */ class Hidden {} */',
    "const s = 'class NotAClass extends Bloc<A, B> {}';",
    "const t = '''",
    "import 'package:app/in_string.dart';",
    "''';",
    'class OrderBloc extends Bloc<OrderEvent, OrderState> {}',
  ].join('\n');
  const { code, noComments } = scanDart(src);
  const dirs = parseDirectives(noComments).map((d) => d.uri);
  assert.ok(dirs.includes('package:app/a.dart'));
  assert.ok(!dirs.includes('package:app/commented.dart'));
  const cls = classifyDart(src, 'lib/order_bloc.dart');
  assert.deepEqual(cls.declarations.map((d) => d.name), ['OrderBloc']);
  assert.equal(cls.primary_role, 'bloc');
  assert.equal(cls.declarations[0].line, 8);
  assert.equal(code.split('\n').length, src.split('\n').length, 'line count preserved');
});

test('dart roles', () => {
  const role = (s, f = 'lib/x.dart') => classifyDart(s, f).primary_role;
  assert.equal(role('class CustomerListScreen extends StatelessWidget {}'), 'screen');
  assert.equal(role('class OrderTile extends StatelessWidget {}'), 'widget');
  assert.equal(role('class CustomerRepo implements CustomerRepository {}'), 'repository');
  assert.equal(role('class OrderRepositoryImpl implements OrderRepository {}'), 'repository');
  assert.equal(role('class CounterCubit extends Cubit<int> {}'), 'cubit');
  assert.equal(role('class _HomeState extends State<Home> {}'), null);
  assert.equal(role('sealed class OrderState {}'), 'state');
  assert.equal(role('class GetOrdersUseCase {}'), 'usecase');
  assert.equal(role('class CustomerManager {}'), null);
});

test('flutter import resolution', () => {
  const ctx = { component: { name: 'orders_app', root: '.' } };
  const imps = flutter.extractImports("import 'package:orders_app/features/a/data/x.dart';\nimport '../data/y.dart';\nimport 'package:flutter/material.dart';\n", 'lib/features/a/presentation/p.dart', ctx);
  assert.deepEqual(imps.map((i) => [i.target, i.external, i.line]), [
    ['lib/features/a/data/x.dart', false, 1],
    ['lib/features/a/data/y.dart', false, 2],
    ['package:flutter/material.dart', true, 3],
  ]);
});

test('android and ios classification and imports', () => {
  const kt = 'package com.acme.orders.ui\n\nimport com.acme.orders.data.remote.OrderApi\n// class Commented\nclass OrdersViewModel : ViewModel() {}\n';
  assert.equal(android.classifyFile(kt, 'app/src/main/java/com/acme/orders/ui/OrdersViewModel.kt').primary_role, 'viewmodel');
  assert.deepEqual(android.extractImports(kt).map((i) => i.target), ['com/acme/orders/data/remote/OrderApi']);
  const sw = 'import SwiftUI\n\nstruct OrdersScreen: View { var body: some View { Text("class Fake") } }\nextension String {}\n';
  const c = ios.classifyFile(sw, 'App/OrdersScreen.swift');
  assert.equal(c.primary_role, 'screen');
  assert.deepEqual(c.declarations.map((d) => d.name), ['OrdersScreen', 'String']);
});
