package com.acme.core.network

object HttpClientFactory {
    fun create(tokens: TokenStore) = HttpClient(OkHttp) {
        install(ContentNegotiation) { json() }
        install(Auth) { bearer { loadTokens { tokens.load() } } }
        defaultRequest { url("https://api.acme.test/v2/") }
    }
}
