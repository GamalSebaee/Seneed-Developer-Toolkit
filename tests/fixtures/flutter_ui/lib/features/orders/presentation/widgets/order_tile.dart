import 'package:flutter/material.dart';

import '../../../../core/theme.dart';

class OrderTile extends StatelessWidget {
  const OrderTile({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      title: Text('Order'),
      tileColor: const Color(0xFF1E88E6),
      textColor: AppColors.error,
      trailing: const Icon(Icons.chevron_right, color: Colors.grey),
      onTap: () => context.go('/orders/$id'),
    );
  }
}
