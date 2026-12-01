// Where the Commonplace is, for links to it from elsewhere (the work page's "Open in Commonplace").
// Its own small module, so a page that links here doesn't pull in the whole Commonplace screen.

/** navigate() options for the map with one note open on it (/commonplace?view=map&note=<id>): a card's "2 related". */
export const commonplaceMapFor = (noteId: string) => ({ to: "/commonplace" as const, search: { view: "map", note: noteId } });

/** navigate() options for the wall: kept to one work (/commonplace?work=<id>), or every note. */
export const commonplaceFor = (workId: string | null) =>
	workId ? { to: "/commonplace" as const, search: { work: workId } } : { to: "/commonplace" as const, search: {} };
