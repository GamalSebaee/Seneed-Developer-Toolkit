package com.acme.ui.theme

val Blue500 = Color(0xFF1E88E5)

object Spacing {
    val paddingLarge = 24.dp
}

private val LightColors = lightColorScheme(primary = Blue500, surface = Color(0xFFFFFFFF))
private val DarkColors = darkColorScheme(primary = Color(0xFF90CAF9))

val AppTypography = Typography(titleLarge = TextStyle(fontFamily = Cairo, fontSize = 22.sp, fontWeight = FontWeight.Bold))
