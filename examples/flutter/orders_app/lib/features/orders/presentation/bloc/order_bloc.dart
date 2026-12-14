import 'package:flutter_bloc/flutter_bloc.dart';

import '../../domain/entities/order_entity.dart';
import '../../domain/usecases/get_orders_usecase.dart';

part 'order_event.dart';
part 'order_state.dart';

class OrderBloc extends Bloc<OrderEvent, OrderState> {
  OrderBloc(this._getOrders) : super(const OrderInitial()) {
    on<OrdersRequested>((event, emit) async {
      emit(OrderLoaded(await _getOrders()));
    });
  }

  final GetOrdersUseCase _getOrders;
}
