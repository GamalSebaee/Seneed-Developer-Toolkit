import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../features/orders/presentation/pages/order_details_page.dart';
import '../features/orders/presentation/pages/order_list_page.dart';
import '../features/profile/presentation/pages/profile.dart';

class AppRoutes {
  static const orders = '/orders';
  static const profile = '/profile';
}

final router = GoRouter(
  initialLocation: AppRoutes.orders,
  routes: [
    GoRoute(
      path: AppRoutes.orders,
      name: 'orders',
      builder: (context, state) => const BlocProvider(child: OrderListPage()),
      routes: [
        GoRoute(path: ':id', builder: (context, state) => OrderDetailsPage(id: state.pathParameters['id']!)),
      ],
    ),
    GoRoute(path: AppRoutes.profile, builder: (context, state) => const Profile()),
  ],
);
