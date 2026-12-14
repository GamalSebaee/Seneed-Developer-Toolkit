part of 'order_bloc.dart';

sealed class OrderState {
  const OrderState();
}

final class OrderInitial extends OrderState {
  const OrderInitial();
}

final class OrderLoaded extends OrderState {
  const OrderLoaded(this.orders);
  final List<OrderEntity> orders;
}
