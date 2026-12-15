import { displayDate, listDate } from "../text.ts";

/** A date inside a list row: short, on one line, with the full timestamp in the title. */
export const ListDate = ({ iso }: { iso: string }) => <time className="list-date" dateTime={iso} title={displayDate(iso)}>{listDate(iso)}</time>;
