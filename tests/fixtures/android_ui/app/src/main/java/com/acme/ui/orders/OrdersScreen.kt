package com.acme.ui.orders

@Composable
fun OrdersScreen(onOpen: (String) -> Unit) {
    val context = LocalContext.current
    Scaffold(topBar = { TopAppBar(title = { Text("My orders") }) }) {
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { OrderRow() }
            item { IconButton(onClick = { context.startActivity(Intent(context, SettingsActivity::class.java)) }) { Icon(Icons.Default.Settings, null) } }
        }
    }
}

@Composable
private fun OrderRow() {
    Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.padding(horizontal = 16.dp)) {
        Text(text = "Order", color = Blue500, style = MaterialTheme.typography.titleLarge)
        Text("Late", color = Color(0xFFD32F2F), fontSize = 12.sp)
    }
}

@Composable
fun OrderDetailsScreen() {
    Column { Text("Details", color = MaterialTheme.colorScheme.primary) }
}

@Preview
@Composable
fun OrdersPreviewScreen() {
    OrdersScreen {}
}
