// STUB: the Home view (Continue shelf, Waiting on new releases, Lately diary, Recently finished, Up next).
import type { HomeView } from "../shared/rpc";
import type { Db } from "./db/database";

export function getHome(_db: Db): HomeView {
	return { continue: [], waiting: [], lately: [], finished: [], upNext: [] };
}
