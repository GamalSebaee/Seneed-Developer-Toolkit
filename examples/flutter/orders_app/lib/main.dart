import 'package:flutter/material.dart';

import 'core/network/api_client.dart';
import 'features/orders/presentation/pages/order_list_page.dart';

void main() {
  ApiClient.configure(baseUrl: const String.fromEnvironment('API_BASE_URL'));
  runApp(const OrdersApp());
}

class OrdersApp extends StatelessWidget {
  const OrdersApp({super.key});

  @override
  Widget build(BuildContext context) {
    return const MaterialApp(home: OrderListPage());
  }
}
