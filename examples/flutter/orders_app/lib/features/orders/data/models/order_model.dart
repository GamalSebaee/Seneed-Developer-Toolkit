import '../../domain/entities/order_entity.dart';
import 'create_order_request_model.dart';

class OrderModel extends OrderEntity {
  const OrderModel({required super.id, required super.status, required super.total, this.items = const []});

  factory OrderModel.fromJson(Map<String, dynamic> json) => OrderModel(
        id: json['id'] as String,
        status: json['status'] as String,
        total: (json['total_amount'] as num).toDouble(),
        items: (json['items'] as List<dynamic>? ?? [])
            .map((e) => OrderItemModel.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  final List<OrderItemModel> items;
}
