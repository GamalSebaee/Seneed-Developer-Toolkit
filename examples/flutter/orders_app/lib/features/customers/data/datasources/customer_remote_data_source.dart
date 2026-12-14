import 'package:dio/dio.dart';

import '../../../../core/network/api_paths.dart';
import '../models/customer_model.dart';

class CustomerRemoteDataSource {
  const CustomerRemoteDataSource(this._dio);

  final Dio _dio;

  Future<List<CustomerModel>> fetchCustomers() async {
    final response = await _dio.get<List<dynamic>>(ApiPaths.customers);
    return (response.data ?? []).map((e) => CustomerModel.fromJson(e as Map<String, dynamic>)).toList();
  }
}
