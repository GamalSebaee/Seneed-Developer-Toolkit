plugins { id("com.android.application"); kotlin("android") }
android { namespace = "com.acme.shop" }
dependencies { implementation("com.squareup.retrofit2:retrofit:2.11.0"); implementation("com.google.dagger:hilt-android:2.51") }
