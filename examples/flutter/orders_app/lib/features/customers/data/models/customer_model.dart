import '../../domain/entities/customer_entity.dart';

class CustomerModel extends CustomerEntity {
  const CustomerModel({required super.id, required super.fullName});

  factory CustomerModel.fromJson(Map<String, dynamic> json) =>
      CustomerModel(id: json['id'] as String, fullName: json['full_name'] as String);
}
