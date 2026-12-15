// Mounts the shared state components into the running console so cases can look at them in isolation.
import { createRoot, type Root } from "react-dom/client";
import { StateStrip, VersionState } from "/src/shared/standards/version-state.tsx";

let root: Root | undefined;
export const mount = (kind: "badges" | "strip", props: Record<string, unknown>) => {
  document.getElementById("state-harness")?.remove();
  const host = document.createElement("div");
  host.id = "state-harness";
  document.querySelector("main")!.prepend(host);
  root = createRoot(host);
  const { preview, ...rest } = props;
  const actions = preview ? <a className="detail-link" href="#/preview">Preview where this applies</a> : undefined;
  root.render(kind === "badges" ? <VersionState {...props} /> : <StateStrip {...rest} actions={actions} />);
};
export const unmount = () => { root?.unmount(); document.getElementById("state-harness")?.remove(); };
