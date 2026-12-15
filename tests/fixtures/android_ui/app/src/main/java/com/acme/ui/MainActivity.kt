package com.acme.ui

sealed class Screen(val route: String) {
    object Orders : Screen("orders")
    object Details : Screen("orders/{id}")
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { ShopNavHost() }
    }
}

@Composable
fun ShopNavHost(nav: NavHostController = rememberNavController()) {
    NavHost(navController = nav, startDestination = Screen.Orders.route) {
        composable(Screen.Orders.route) {
            OrdersScreen(onOpen = { id -> nav.navigate("orders/$id") })
        }
        composable(route = Screen.Details.route) { OrderDetailsScreen() }
    }
}
