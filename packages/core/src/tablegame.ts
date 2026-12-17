export interface TableGame<Config, State, Action, View, PublicView, Result, Legal = Action> {
  init(config: Config): State;
  legal(state: State, seat: string): readonly Legal[];
  act(state: State, seat: string, action: Action): State;
  view(state: State, seat: string): View;
  publicView(state: State): PublicView;
  result(state: State): Result | null;
}
