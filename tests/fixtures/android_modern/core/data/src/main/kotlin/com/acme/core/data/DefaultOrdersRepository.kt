package com.acme.core.data

import com.acme.core.domain.OrdersRepository
import com.acme.core.network.OrdersClient

internal class DefaultOrdersRepository @Inject constructor(
    private val client: OrdersClient,
) : OrdersRepository {
    override fun orders() = flow { emit(client.getOrders(page = 1)) }
}
