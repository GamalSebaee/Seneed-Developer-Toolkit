class AndroidFeatureConventionPlugin : Plugin<Project> {
    override fun apply(target: Project) = target.run { pluginManager.apply("com.android.library") }
}
