package com.acme.core.network

private const val ORDERS = "orders"

class OrdersClient @Inject constructor(private val client: HttpClient) {
    suspend fun getOrders(page: Int, status: String? = null): List<OrderResponse> =
        client.get(ORDERS) {
            parameter("page", page)
            parameter("status", status)
        }.body()

    suspend fun getOrder(id: String): OrderResponse = client.get("$ORDERS/$id").body<OrderResponse>()

    suspend fun createOrder(request: CreateOrderRequest): OrderResponse {
        val response = client.post("orders") {
            contentType(ContentType.Application.Json)
            setBody(request)
        }
        return response.body()
    }

    suspend fun cancel(id: String) {
        client.delete { url("orders/$id") }
    }

    suspend fun track(id: String): TrackingResponse = client.get(Orders.Track(id)).body()

    fun label(map: Map<String, String>) = map.get("not an endpoint")
}

@Serializable
data class OrderResponse(
    val id: String,
    @SerialName("total_amount") val total: Double,
    val status: OrderStatus,
    val lines: List<OrderLine> = emptyList(),
)

@Serializable
data class OrderLine(val sku: String, val quantity: Int)

@Serializable
data class CreateOrderRequest(val sku: String, val note: String? = null)

@Serializable
data class TrackingResponse(val state: String)

@Serializable
enum class OrderStatus { @SerialName("open") Open, @SerialName("closed") Closed }

@Resource("/orders")
class Orders {
    @Resource("{id}/tracking")
    class Track(val id: String, val parent: Orders = Orders())
}
