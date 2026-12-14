class CreateOrderRequestModel {
  const CreateOrderRequestModel({required this.customerId, required this.items, this.note});

  final String customerId;
  final List<OrderItemModel> items;
  final String? note;

  Map<String, dynamic> toJson() => {
        'customer_id': customerId,
        'items': items.map((e) => e.toJson()).toList(),
        if (note != null) 'note': note,
      };
}

class OrderItemModel {
  const OrderItemModel({required this.productId, required this.quantity});

  factory OrderItemModel.fromJson(Map<String, dynamic> json) => OrderItemModel(
        productId: json['product_id'] as String,
        quantity: json['quantity'] as int,
      );

  final String productId;
  final int quantity;

  Map<String, dynamic> toJson() => {'product_id': productId, 'quantity': quantity};
}
