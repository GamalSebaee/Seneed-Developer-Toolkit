package com.acme.shop

import com.acme.feature.orders.api.OrderDetailsKey
import com.acme.feature.orders.api.OrdersKey

@Composable
fun ShopApp() {
    val backStack = rememberNavBackStack(OrdersKey)
    NavDisplay(
        backStack = backStack,
        onBack = { backStack.removeLastOrNull() },
        entryProvider = entryProvider {
            ordersEntries(backStack)
            entry<CartKey> { CartScreen(onCheckout = { backStack.add(CheckoutKey) }) }
            entry<CheckoutKey>(metadata = DialogSceneStrategy.dialog()) { key -> CheckoutRoute() }
        },
    )
}

@Serializable data object CartKey : NavKey
@Serializable data object CheckoutKey : NavKey
