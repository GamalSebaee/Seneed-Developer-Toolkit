import 'package:flutter/material.dart';

import '../../../../core/theme.dart';
import '../widgets/order_tile.dart';

class OrderListPage extends StatefulWidget {
  const OrderListPage({super.key});

  @override
  State<OrderListPage> createState() => _OrderListPageState();
}

class _OrderListPageState extends State<OrderListPage> {
  @override
  Widget build(BuildContext context) {
    final target = DateTime.now().toString();
    return Scaffold(
      appBar: AppBar(title: const Text('My orders', style: AppTextStyles.heading)),
      backgroundColor: const Color(0xFF1E88E5),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Image.asset('assets/images/logo.png'),
          Image.asset('assets/images/missing.png'),
          const SizedBox(height: 12),
          OrderTile(id: '1'),
          TextField(decoration: InputDecoration(labelText: 'Search orders')),
          IconButton(icon: const Icon(Icons.person), onPressed: () => context.push('/profile')),
          TextButton(onPressed: () => context.push(target), child: const Text('Open')),
        ],
      ),
    );
  }
}
