/**
 * Account menu, adapted from Kokonut UI's Profile Dropdown (MIT): https://kokonutui.com/docs/navigation/profile-dropdown
 * Kept: the menu grows out of the trigger's own rectangle (a clip that springs open from the avatar and folds back into
 * it), the body fading in once the panel has room, the identity header, and the theme row as a segmented choice whose
 * indicator slides between options. Adapted: built on Base UI's Menu for roles, focus and keyboard; no account switching,
 * status, profile links or face images (the console has none of these); sign-out stays a plain item because ending a
 * demo session is not destructive; console tokens and classes in style.css.
 */
import { Menu } from "@base-ui/react/menu";
import { LayoutGroup, m } from "motion/react";
import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { useId, useRef } from "react";
import { visibleText } from "../../text.ts";
import { slide } from "../motion.tsx";
import { buttonVariants, cn } from "../primitives.tsx";

type ThemePreference = "light" | "dark" | "system";
const themes = [
  { value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export const AccountMenu = ({ email, role, demo, ending, onSignOut, preference, onPreference }: {
  email: string;
  role: string;
  /** A local demo session: the menu says so and offers to end it. */
  demo: boolean;
  ending: boolean;
  onSignOut: () => void;
  preference: ThemePreference;
  onPreference: (preference: ThemePreference) => void;
}) => {
  // Ending the session may ask to confirm; that dialog opens once the menu has closed and returned focus.
  const signOutRequested = useRef(false);
  const group = useId();
  const shown = visibleText(email);
  const initial = email.slice(0, 1).toUpperCase();
  return <Menu.Root modal={false} onOpenChangeComplete={(open) => {
    if (open || !signOutRequested.current) return;
    signOutRequested.current = false;
    onSignOut();
  }}>
    <Menu.Trigger className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "account-trigger")} aria-label="Account">
      <span className="workspace-avatar" aria-hidden="true">{initial}</span>
    </Menu.Trigger>
    <Menu.Portal>
      {/* The panel sits over its trigger, so it can grow out of it; the shadow follows the clip from the positioner. */}
      <Menu.Positioner className="choice-positioner account-positioner" positionMethod="fixed" align="end" side="bottom"
        sideOffset={({ anchor }) => -anchor.height} collisionPadding={8}>
        <Menu.Popup className="account-menu">
          <div className="account-identity">
            <div className="account-identity-text">
              <strong title={shown}>{shown}</strong>
              <small><span className="account-role">{role}</span>{demo && " · Local demo"}</small>
            </div>
            <span className="workspace-avatar" aria-hidden="true">{initial}</span>
          </div>
          <Menu.Separator className="menu-separator" />
          <Menu.Group className="account-theme">
            <Menu.GroupLabel className="account-theme-label">Theme</Menu.GroupLabel>
            <Menu.RadioGroup className="account-theme-options" value={preference}
              onValueChange={(value: ThemePreference) => onPreference(value)}>
              <LayoutGroup id={group}>
                {themes.map(({ value, label, icon: Icon }) => <Menu.RadioItem key={value} value={value}
                  className="account-theme-option" closeOnClick={false}>
                  {preference === value && <m.span layoutId="account-theme" className="account-theme-indicator"
                    aria-hidden="true" transition={slide()} />}
                  <Icon size={14} aria-hidden="true" />
                  <span>{label}</span>
                </Menu.RadioItem>)}
              </LayoutGroup>
            </Menu.RadioGroup>
          </Menu.Group>
          {demo && <>
            <Menu.Separator className="menu-separator" />
            <Menu.Item className="choice-option account-sign-out" disabled={ending} onClick={() => { signOutRequested.current = true; }}>
              <LogOut size={16} aria-hidden="true" className="menu-icon" />End demo session
            </Menu.Item>
          </>}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
};
