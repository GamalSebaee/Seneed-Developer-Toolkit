package com.acme.shop.core.network

import okhttp3.Interceptor
import okhttp3.Response

class AuthInterceptor(private val tokens: () -> String?) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val token = tokens() ?: return chain.proceed(chain.request())
        // Never log the token.
        val request = chain.request().newBuilder().addHeader("Authorization", "Bearer $token").build()
        return chain.proceed(request)
    }
}
