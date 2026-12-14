import '../../domain/entities/order_entity.dart';

class OrderModel extends OrderEntity {
  const OrderModel({required super.id, required super.status, required super.total});

  factory OrderModel.fromJson(Map<String, dynamic> json) => OrderModel(
        id: json['id'] as String,
        status: json['status'] as String,
        total: (json['total_amount'] as num).toDouble(),
      );
}
