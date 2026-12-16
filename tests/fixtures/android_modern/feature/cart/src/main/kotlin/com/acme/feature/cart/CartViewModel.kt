package com.acme.feature.cart

@HiltViewModel
class CartViewModel @Inject constructor(private val repository: CartRepository) : ViewModel()
