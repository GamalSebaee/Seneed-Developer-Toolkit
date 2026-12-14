package com.acme.shop.feature.orders.data.remote

import com.acme.shop.core.network.ApiPaths
import com.acme.shop.feature.orders.data.dto.CreateOrderRequest
import com.acme.shop.feature.orders.data.dto.OrderDto
import retrofit2.Response
import retrofit2.http.*

interface OrderApi {
    // @GET("api/v1/legacy-orders") is commented out and must not be extracted.
    @GET(ApiPaths.ORDERS)
    suspend fun getOrders(
        @Query("page") page: Int,
        @Query("status") status: String? = null,
    ): List<OrderDto>

    @GET(ApiPaths.ORDER_BY_ID)
    suspend fun getOrder(@Path("id") id: String): Response<OrderDto>

    @POST(ApiPaths.ORDERS)
    suspend fun createOrder(@Body body: CreateOrderRequest): OrderDto

    @POST("api/v1/orders/{id}/cancel")
    suspend fun cancelOrder(@Path("id") id: String): Response<Unit>

    @FormUrlEncoded
    @POST("api/v1/orders/{id}/notes")
    suspend fun addNote(@Path("id") id: String, @Field("text") text: String, @Field("pinned") pinned: Boolean?): Response<Unit>

    @HTTP(method = "DELETE", path = "api/v1/orders/{id}", hasBody = true)
    suspend fun deleteOrder(@Path("id") id: String, @Body reason: DeleteReason): Response<Unit>
}

data class DeleteReason(val reason: String)
