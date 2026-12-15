import 'package:flutter/material.dart';

class OrderDetailsPage extends StatelessWidget {
  const OrderDetailsPage({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Column(children: [
        Text('Order $id', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
        ElevatedButton(
          onPressed: () => showDialog<void>(context: context, builder: (_) => const CancelOrderDialog()),
          child: const Text('Cancel order'),
        ),
      ]),
    );
  }
}

class CancelOrderDialog extends StatelessWidget {
  const CancelOrderDialog({super.key});

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Cancel this order?'),
        backgroundColor: Theme.of(context).colorScheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      );
}
