package com.acme.shop.feature.orders.data.dto

import com.google.gson.annotations.SerializedName

data class OrderDto(
    @SerializedName("id") val id: String,
    @SerializedName("status") val status: OrderStatus,
    @SerializedName("total_amount") val total: Double,
    @SerializedName("created_at") val createdAt: String,
    @SerializedName("items") val items: List<OrderItemDto>? = null,
)

data class OrderItemDto(
    @SerializedName("product_id") val productId: String,
    val quantity: Int,
)

enum class OrderStatus {
    @SerializedName("pending") PENDING,
    @SerializedName("confirmed") CONFIRMED,
    @SerializedName("shipped") SHIPPED,
}

data class CreateOrderRequest(
    @SerializedName("customer_id") val customerId: String,
    val items: List<OrderItemDto>,
    val note: String? = null,
)
