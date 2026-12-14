import 'package:dio/dio.dart';

import '../models/order_model.dart';

class OrderRemoteDataSource {
  const OrderRemoteDataSource(this._dio);

  final Dio _dio;

  Future<List<OrderModel>> fetchOrders() async {
    final response = await _dio.get<List<dynamic>>('/api/v1/orders');
    return (response.data ?? []).map((e) => OrderModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<void> cancelOrder(String id) => _dio.post<void>('/api/v1/orders/$id/cancel');
}
