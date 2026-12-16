plugins { alias(libs.plugins.shop.android.application) }
android {
    namespace = "com.acme.shop"
    compileSdk = libs.versions.compileSdk.get().toInt()
    defaultConfig {
        minSdk = libs.versions.minSdk.get().toInt()
        targetSdk = libs.versions.targetSdk.get().toInt()
    }
}
dependencies {
    implementation(projects.feature.orders.impl)
    implementation(projects.feature.cart)
}
