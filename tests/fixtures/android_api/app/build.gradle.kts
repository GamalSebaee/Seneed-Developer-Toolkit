plugins { id("com.android.application"); kotlin("android"); kotlin("plugin.serialization") }

android {
    namespace = "com.acme.shop"
    compileSdk = 35
    buildFeatures { buildConfig = true }
    buildTypes {
        getByName("debug") {
            buildConfigField("String", "API_BASE_URL", "\"https://staging.api.acme.test\"")
        }
        getByName("release") {
            buildConfigField("String", "API_BASE_URL", "\"https://api.acme.test\"")
        }
    }
}

dependencies {
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-gson:2.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
