package com.acme.feature.cart

@Composable
fun CartScreen(onCheckout: () -> Unit) { Button(onClick = onCheckout) { Text("Checkout") } }

@Composable
fun CheckoutRoute() { Text("Pay now") }
