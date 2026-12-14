import 'package:dio/dio.dart';

/// Shared HTTP client. Base URL comes from --dart-define=API_BASE_URL.
class ApiClient {
  ApiClient._();

  static final Dio dio = Dio(BaseOptions(baseUrl: const String.fromEnvironment('API_BASE_URL')));

  static void configure({required String baseUrl}) {
    dio.options.baseUrl = baseUrl;
  }
}
