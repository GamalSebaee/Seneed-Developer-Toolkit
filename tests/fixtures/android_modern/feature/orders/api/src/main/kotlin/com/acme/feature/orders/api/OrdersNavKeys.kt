package com.acme.feature.orders.api

@Serializable
data object OrdersKey : NavKey

@Serializable
data class OrderDetailsKey(val id: String) : NavKey
