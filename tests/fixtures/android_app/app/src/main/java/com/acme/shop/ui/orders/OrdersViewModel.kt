package com.acme.shop.ui.orders

import androidx.lifecycle.ViewModel
import com.acme.shop.domain.orders.GetOrdersUseCase

class OrdersViewModel(private val getOrders: GetOrdersUseCase) : ViewModel()
