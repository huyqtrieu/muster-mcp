import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { routePath } from "./routes.ts";
import { startViewTransition } from "./view-transition.ts";

type Departure = { kind: "navigate"; hash: string } | { kind: "sign-out" };
type DepartureDecision = { leave: () => void; stay: () => void };
type DepartureGuard = {
  blocks: (destination: Departure) => boolean;
  confirm: (decision: DepartureDecision) => void;
};
export type RegisterDepartureGuard = (guard: DepartureGuard) => () => void;

export const useWorkspaceNavigation = () => {
  const [hash, setHash] = useState(window.location.hash);
  const shownHash = useRef(hash);
  const guard = useRef<DepartureGuard>(null);

  const registerDepartureGuard = useCallback<RegisterDepartureGuard>((registered) => {
    guard.current = registered;
    return () => { if (guard.current === registered) guard.current = null; };
  }, []);

  const confirmDeparture = useCallback((destination: Departure, leave: () => void, stay?: () => void) => {
    const active = guard.current;
    if (!active?.blocks(destination)) return false;
    let decided = false;
    const decide = (action: () => void) => {
      if (decided || guard.current !== active) return;
      decided = true;
      action();
    };
    active.confirm({
      leave: () => decide(() => {
        guard.current = null;
        leave();
      }),
      stay: () => decide(() => stay?.()),
    });
    return true;
  }, []);

  useLayoutEffect(() => {
    const navigation = window.navigation;
    let shownKey = navigation?.currentEntry?.key;
    const historyPosition = (): number | undefined => history.state?.musterPosition;
    let browserPosition = historyPosition() ?? 0;
    let shownPosition = browserPosition;
    const recordPosition = (fallback: number) => {
      const position = historyPosition();
      if (position === undefined) history.replaceState({ ...history.state, musterPosition: fallback }, "");
      browserPosition = position ?? fallback;
    };
    if (!navigation) recordPosition(browserPosition);

    const show = (next: string) => {
      shownKey = navigation?.currentEntry?.key;
      shownPosition = browserPosition;
      const previous = shownHash.current;
      shownHash.current = next;
      // A new page cross-fades; a filter or query change on the same page updates in place.
      if (routePath(previous) !== routePath(next)) startViewTransition(() => setHash(shownHash.current), "route");
      else setHash(next);
    };
    const restoreUrl = () => {
      if (window.location.hash === shownHash.current) return;
      const restoreHash = () => {
        history.replaceState(history.state, "", shownHash.current || location.pathname + location.search);
        show(shownHash.current);
      };
      if (!navigation) {
        const offset = shownPosition - browserPosition;
        if (offset) history.go(offset);
        else restoreHash();
      } else if (shownKey && navigation.entries().some((entry) => entry.key === shownKey)) {
        void navigation.traverseTo(shownKey).finished?.catch(restoreHash);
      } else restoreHash();
    };

    const change = () => {
      const next = window.location.hash;
      // Some traversals cannot be canceled before changing the URL. Keep the rendered route until the decision.
      if (!navigation) recordPosition(browserPosition + 1);
      if (next !== shownHash.current && confirmDeparture({ kind: "navigate", hash: next },
        () => show(window.location.hash), restoreUrl)) return;
      show(next);
    };
    const navigate = (event: NavigateEvent) => {
      if (!event.hashChange || !event.cancelable) return;
      const { key, url } = event.destination;
      if (confirmDeparture({ kind: "navigate", hash: new URL(url).hash }, () => {
        if (event.navigationType === "traverse" && navigation && key) {
          void navigation.traverseTo(key).finished?.catch(() => window.location.assign(url));
        } else if (event.navigationType === "replace") window.location.replace(url);
        else window.location.assign(url);
      }, restoreUrl)) event.preventDefault();
    };
    navigation?.addEventListener("navigate", navigate);
    window.addEventListener("hashchange", change);
    return () => {
      navigation?.removeEventListener("navigate", navigate);
      window.removeEventListener("hashchange", change);
    };
  }, [confirmDeparture]);

  return { hash, registerDepartureGuard, confirmDeparture };
};
