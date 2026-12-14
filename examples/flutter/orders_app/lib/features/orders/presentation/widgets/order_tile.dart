import 'package:flutter/material.dart';

class OrderTile extends StatelessWidget {
  const OrderTile({super.key, required this.title});

  final String title;

  @override
  Widget build(BuildContext context) => ListTile(title: Text(title));
}
