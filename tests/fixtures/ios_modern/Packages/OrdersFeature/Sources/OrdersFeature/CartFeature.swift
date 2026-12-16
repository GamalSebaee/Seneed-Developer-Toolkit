import ComposableArchitecture

@Reducer
struct CartFeature {
    @ObservableState
    struct State: Equatable { var items: [String] = [] }
    enum Action { case checkout }
    var body: some ReducerOf<Self> { Reduce { state, action in .none } }
}
