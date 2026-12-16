package com.acme.feature.orders.impl

import com.acme.core.domain.GetOrdersUseCase

@HiltViewModel
class OrdersViewModel @Inject constructor(
    private val getOrders: GetOrdersUseCase,
) : ViewModel() {
    val uiState: StateFlow<OrdersUiState> = getOrders()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), OrdersUiState())
}

data class OrdersUiState(val orders: List<Order> = emptyList())
