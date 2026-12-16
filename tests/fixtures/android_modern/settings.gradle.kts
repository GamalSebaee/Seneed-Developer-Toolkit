pluginManagement { includeBuild("build-logic") }
rootProject.name = "Shop"
enableFeaturePreview("TYPESAFE_PROJECT_ACCESSORS")
include(":app")
include(":core:network", ":core:designsystem")
include(":core:data")
include(":core:domain")
include(":feature:orders:api")
include(":feature:orders:impl")
include(":feature:cart")
include(":shared")
