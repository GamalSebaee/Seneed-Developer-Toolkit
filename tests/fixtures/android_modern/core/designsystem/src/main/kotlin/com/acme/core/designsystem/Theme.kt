package com.acme.core.designsystem

val Brand40 = Color(0xFF6750A4)
val Brand80 = Color(color = 0xFFD0BCFF)
val Danger = Color(red = 0xB3, green = 0x26, blue = 0x1E)

private val LightColors = lightColorScheme(primary = Brand40, error = Danger)
private val DarkColors = darkColorScheme(primary = Brand80)

val ShopTypography = Typography(titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Medium))
val ShopShapes = Shapes(medium = RoundedCornerShape(12.dp))

@Composable
fun ShopTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialExpressiveTheme(colorScheme = if (darkTheme) DarkColors else LightColors, typography = ShopTypography, shapes = ShopShapes, content = content)
}
