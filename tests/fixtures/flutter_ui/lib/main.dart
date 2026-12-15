import 'package:flutter/material.dart';

import 'core/router.dart';
import 'core/theme.dart';

void main() => runApp(const ShopApp());

class ShopApp extends StatelessWidget {
  const ShopApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp.router(theme: lightTheme, darkTheme: darkTheme, routerConfig: router);
}
