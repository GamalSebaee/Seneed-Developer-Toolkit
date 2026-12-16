package com.acme.feature.orders.impl

import com.acme.core.domain.GetOrdersUseCase

@Composable
internal fun OrdersRoute(
    onOpen: (String) -> Unit,
    onCart: () -> Unit,
    viewModel: OrdersViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    OrdersScreen(state, onOpen)
}

@Composable
internal fun OrdersScreen(state: OrdersUiState, onOpen: (String) -> Unit) {
    Scaffold(topBar = { MediumFlexibleTopAppBar(title = { Text(stringResource(R.string.orders_title)) }) }) { padding ->
        LazyColumn(contentPadding = padding) { items(state.orders) { OrderRow(it, onOpen) } }
    }
}

@Composable
private fun OrderRow(order: Order, onOpen: (String) -> Unit) {
    Card(onClick = { onOpen(order.id) }, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
        Text(order.title, style = MaterialTheme.typography.titleMediumEmphasized, color = MaterialTheme.colorScheme.primary)
    }
}

@PreviewLightDark
@Composable
private fun OrdersScreenPreview() { OrdersScreen(OrdersUiState(), {}) }
