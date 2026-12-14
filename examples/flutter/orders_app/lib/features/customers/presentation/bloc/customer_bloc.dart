import 'package:flutter_bloc/flutter_bloc.dart';

import '../../domain/entities/customer_entity.dart';
import '../../domain/repositories/customer_repository.dart';

class CustomerBloc extends Cubit<List<CustomerEntity>> {
  CustomerBloc(this._repository) : super(const []);

  final CustomerRepository _repository;

  Future<void> load() async => emit(await _repository.getCustomers());
}
