import 'package:flutter/material.dart';

class AppColors {
  static const Color primary = Color(0xFF1E88E5);
  static const error = Color(0xFFD32F2F);
  static const Color overlay = Color.fromRGBO(0, 0, 0, 0.5);
  static const Color forgotten = Color(0xFF123456);
  // static const Color old = Color(0xFFABCDEF);
  static const MaterialColor brand = MaterialColor(0xFF1E88E5, {
    50: Color(0xFFE3F2FD),
    900: Color(0xFF0D47A1),
  });
}

class AppTextStyles {
  static const TextStyle heading = TextStyle(fontFamily: 'Cairo', fontSize: 24, fontWeight: FontWeight.bold, color: AppColors.primary);
}

class AppSpacing {
  static const double small = 8;
  static const double medium = 16.0;
}

final lightTheme = ThemeData(
  fontFamily: 'Cairo',
  colorScheme: const ColorScheme.light(primary: AppColors.primary, surface: Color(0xFFFFFFFF)),
  textTheme: const TextTheme(bodyMedium: TextStyle(fontSize: 14)),
  appBarTheme: const AppBarTheme(backgroundColor: AppColors.primary),
);

final darkTheme = ThemeData(
  colorScheme: const ColorScheme.dark(primary: Color(0xFF90CAF9)),
);
