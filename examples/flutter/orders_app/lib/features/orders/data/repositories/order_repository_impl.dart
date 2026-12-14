import '../../domain/entities/order_entity.dart';
import '../../domain/repositories/order_repository.dart';
import '../datasources/order_remote_data_source.dart';

class OrderRepositoryImpl implements OrderRepository {
  const OrderRepositoryImpl(this._remote);

  final OrderRemoteDataSource _remote;

  @override
  Future<List<OrderEntity>> getOrders() => _remote.fetchOrders();

  @override
  Future<void> cancelOrder(String id) => _remote.cancelOrder(id);
}
