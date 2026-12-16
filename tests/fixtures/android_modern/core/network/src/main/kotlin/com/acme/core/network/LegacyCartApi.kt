package com.acme.core.network

class LegacyCartApi(private val http: OkHttpClient) {
    fun clear(cartId: String) {
        val request = Request.Builder()
            .url("https://legacy.acme.test/cart/$cartId/items")
            .header("Authorization", "Bearer token")
            .delete()
            .build()
        http.newCall(request).execute()
    }

    fun load(): Response {
        val request = Request.Builder().url("$BASE_URL/cart").build()
        return http.newCall(request).execute()
    }

    fun save(body: RequestBody) = http.newCall(Request.Builder().url("$BASE_URL/cart").put(body).build())

    companion object { const val BASE_URL = "https://legacy.acme.test" }
}
