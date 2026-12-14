package com.acme.shop.core.network

object ApiPaths {
    const val V1 = "api/v1"
    const val ORDERS = "$V1/orders"
    const val ORDER_BY_ID = ORDERS + "/{id}"
}
