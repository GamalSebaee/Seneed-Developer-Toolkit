import 'package:dio/dio.dart';

import '../../../../core/network/api_paths.dart';
import '../models/create_order_request_model.dart';
import '../models/order_model.dart';

class OrderRemoteDataSource {
  const OrderRemoteDataSource(this._dio);

  final Dio _dio;

  Future<List<OrderModel>> fetchOrders({int page = 1, String? status}) async {
    final response = await _dio.get<List<dynamic>>(
      ApiPaths.orders,
      queryParameters: {'page': page, if (status != null) 'status': status},
    );
    return (response.data ?? []).map((e) => OrderModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<OrderModel> fetchOrder(String id) async {
    final response = await _dio.get<Map<String, dynamic>>('${ApiPaths.orders}/$id');
    return OrderModel.fromJson(response.data!);
  }

  Future<OrderModel> createOrder(CreateOrderRequestModel request) async {
    final response = await _dio.post<Map<String, dynamic>>(ApiPaths.orders, data: request.toJson());
    return OrderModel.fromJson(response.data!);
  }

  Future<void> cancelOrder(String id) => _dio.post<void>('${ApiPaths.orders}/$id/cancel');
}
