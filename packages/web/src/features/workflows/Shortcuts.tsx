import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { Fragment } from "react";
import { Button } from "../../shared/ui/primitives.tsx";

export const isMac = () => /Mac|iPhone|iPad/u.test(navigator.platform);
/** The command key as this platform names it: ⌘ on Apple devices, Ctrl elsewhere. */
export const mod = () => (isMac() ? "⌘" : "Ctrl");

/** Each entry lists alternative key sequences; each sequence is keys pressed together. */
type Shortcut = { action: string; keys: string[][] };

export const shortcutSections = (): { title: string; shortcuts: Shortcut[] }[] => {
  const m = mod();
  return [
    {
      title: "Canvas",
      shortcuts: [
        { action: "Pan", keys: [["Scroll"], ["Space", "drag"], ["Drag empty canvas"]] },
        { action: "Zoom at the pointer", keys: [[m, "scroll"], ["Pinch"]] },
        { action: "Zoom in", keys: [[m, "="]] },
        { action: "Zoom out", keys: [[m, "−"]] },
        { action: "Fit view", keys: [[m, "0"]] },
        { action: "Zoom to 100%", keys: [[m, "1"]] },
        { action: "Select several steps", keys: [["Shift", "drag"], ["Shift", "click"]] },
        { action: "Select all steps", keys: [[m, "A"]] },
      ],
    },
    {
      title: "Steps",
      shortcuts: [
        { action: "Edit the focused step's details", keys: [["Enter"]] },
        { action: "Rename the focused step", keys: [["F2"], ["Double-click the label"]] },
        { action: "Move the selected steps", keys: [["Arrow keys"], ["Shift", "arrow keys"]] },
        { action: "Delete the selection", keys: [["Delete"], ["Backspace"]] },
        { action: "Copy, paste, duplicate", keys: [[m, "C"], [m, "V"], [m, "D"]] },
        { action: "More actions, such as Edit details", keys: [["Right-click"], ["Shift", "F10"]] },
        { action: "Set a connection's condition", keys: [["Click it"], ["Enter"]] },
      ],
    },
    {
      title: "Editor",
      shortcuts: [
        { action: "Command palette", keys: [[m, "K"]] },
        { action: "Undo", keys: [[m, "Z"]] },
        { action: "Redo", keys: isMac() ? [["Shift", m, "Z"]] : [["Ctrl", "Y"], ["Shift", "Ctrl", "Z"]] },
        { action: "Save draft", keys: [[m, "S"]] },
        { action: "Full screen, on and off", keys: [["F"]] },
        { action: "Close the details drawer, clear the selection or leave full screen", keys: [["Escape"]] },
        { action: "Show keyboard shortcuts", keys: [["?"]] },
      ],
    },
  ];
};

const Keys = ({ keys }: { keys: string[][] }) => <>
  {keys.map((combo, i) => <Fragment key={i}>
    {i > 0 && <span className="workflow-shortcut-or"> or </span>}
    {combo.map((key, j) => <Fragment key={j}>{j > 0 && " "}<kbd>{key}</kbd></Fragment>)}
  </Fragment>)}
</>;

/** Every editor shortcut, opened with "?" or from the command palette. */
export const ShortcutSheet = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) =>
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Backdrop className="review-backdrop" />
      <Dialog.Popup className="panel flow review-dialog workflow-shortcuts">
        <div className="workflow-shortcuts-head">
          <Dialog.Title>Keyboard shortcuts</Dialog.Title>
          <Dialog.Close render={<Button type="button" variant="ghost" size="icon" aria-label="Close" />}><X aria-hidden="true" /></Dialog.Close>
        </div>
        {shortcutSections().map((section) => <section key={section.title} aria-label={section.title}>
          <h3>{section.title}</h3>
          <dl className="workflow-shortcut-list">
            {section.shortcuts.map((shortcut) => <div key={shortcut.action}>
              <dt>{shortcut.action}</dt>
              <dd><Keys keys={shortcut.keys} /></dd>
            </div>)}
          </dl>
        </section>)}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
