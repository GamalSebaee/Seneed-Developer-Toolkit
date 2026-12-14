part of 'order_bloc.dart';

sealed class OrderEvent {
  const OrderEvent();
}

final class OrdersRequested extends OrderEvent {
  const OrdersRequested();
}
