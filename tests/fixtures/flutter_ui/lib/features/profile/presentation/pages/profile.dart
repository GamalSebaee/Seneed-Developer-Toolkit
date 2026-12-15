import 'package:flutter/material.dart';

import '../../../../core/theme.dart';

class Profile extends StatelessWidget {
  const Profile({super.key});

  @override
  Widget build(BuildContext context) => const Padding(padding: EdgeInsets.all(AppSpacing.medium), child: Text('Profile', style: AppTextStyles.heading));
}
