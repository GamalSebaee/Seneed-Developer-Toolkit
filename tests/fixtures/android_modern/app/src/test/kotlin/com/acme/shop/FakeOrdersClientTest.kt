package com.acme.shop

class FakeOrdersClientTest {
    suspend fun fake(client: HttpClient) = client.get("test/only")
}
