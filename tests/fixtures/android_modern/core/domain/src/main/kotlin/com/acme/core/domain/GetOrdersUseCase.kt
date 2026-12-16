package com.acme.core.domain

class GetOrdersUseCase @Inject constructor(private val repository: OrdersRepository) {
    operator fun invoke() = repository.orders()
}

interface OrdersRepository { fun orders(): Flow<List<Order>> }
