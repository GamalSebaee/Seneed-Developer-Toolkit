package com.acme.feature.orders.impl

fun EntryProviderScope<NavKey>.ordersEntries(backStack: NavBackStack<NavKey>) {
    entry<OrdersKey> {
        OrdersRoute(onOpen = { id -> backStack.add(OrderDetailsKey(id)) }, onCart = { backStack += CartKey })
    }
    entry<OrderDetailsKey> { key -> OrderDetailsScreen(key.id) }
}
