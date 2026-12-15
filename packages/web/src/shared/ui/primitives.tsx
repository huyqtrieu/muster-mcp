import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { Dialog } from "@base-ui/react/dialog";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Tooltip } from "@base-ui/react/tooltip";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Check, ChevronDown } from "lucide-react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { twMerge } from "tailwind-merge";

export const cn = (...values: ClassValue[]) => {
  return twMerge(clsx(values));
};

// Adapted from the shadcn/ui Base Vega registry. See SHADCN-LICENSE.
export const buttonVariants = cva(
  "inline-flex max-w-full shrink-0 items-center justify-center gap-2 rounded-(--radius-control) border border-solid px-4 text-sm font-semibold no-underline transition-[background-color,border-color,color,box-shadow,translate] [transition-duration:var(--motion-fast),var(--motion-fast),var(--motion-fast),var(--motion-fast),var(--motion-lift)] [transition-timing-function:var(--motion-ease-out),var(--motion-ease-out),var(--motion-ease-out),var(--motion-ease-out),var(--motion-ease)] motion-reduce:transition-none disabled:pointer-events-none disabled:border-border disabled:bg-disabled disabled:text-disabled-foreground disabled:shadow-none data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-disabled data-disabled:text-disabled-foreground data-disabled:shadow-none aria-disabled:cursor-not-allowed aria-disabled:border-border aria-disabled:bg-disabled aria-disabled:text-disabled-foreground aria-disabled:shadow-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground shadow-(--shadow-primary) hover:-translate-y-px hover:bg-primary-hover hover:text-primary-foreground active:translate-y-0 active:bg-primary-pressed active:shadow-none motion-reduce:hover:translate-y-0",
        outline: "border-(--field-line) bg-surface text-foreground shadow-control hover:bg-(--surface-2) hover:text-foreground active:bg-pressed active:shadow-recessed",
        ghost: "border-transparent bg-transparent text-foreground shadow-none hover:bg-(--surface-3) hover:text-foreground active:bg-pressed active:shadow-recessed",
        danger: "border-destructive-border bg-surface text-destructive shadow-none hover:bg-destructive-surface hover:text-destructive active:border-destructive active:shadow-recessed",
      },
      size: {
        default: "min-h-(--control-height)",
        icon: "size-(--control-height) p-0",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export const Button = ({ className, variant, size, ...props }:
  ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) => {
  return <ButtonPrimitive data-slot="button" {...props} className={cn(buttonVariants({ variant, size }), className)} />;
};

export const Input = ({ className, ...props }: ComponentProps<"input">) => {
  return <InputPrimitive data-slot="input" {...props} className={cn(
    "w-full min-w-0 transition-[border-color,background-color] duration-(--motion-fast) motion-reduce:transition-none focus-visible:border-ring",
    className,
  )} />;
};

type ChoiceOption<Value> = { value: Value; label: string; icon?: ReactNode; disabled?: boolean };
/** A labelled run of options inside one menu. */
type ChoiceGroup<Value> = { group: string; options: readonly ChoiceOption<Value>[] };
type ChoiceMenuProps<Value> = {
  id?: string;
  label: string;
  descriptionId?: string;
  options: readonly (ChoiceOption<Value> | ChoiceGroup<Value>)[];
  placeholder?: string;
};

const flatOptions = <Value,>(options: ChoiceMenuProps<Value>["options"]) =>
  options.flatMap((entry) => ("group" in entry ? entry.options : [entry]));

const ChoiceItem = <Value extends string,>({ option }: { option: ChoiceOption<Value> }) => (
  <SelectPrimitive.Item value={option.value} disabled={option.disabled} className="choice-option">
    <SelectPrimitive.ItemIndicator className="choice-indicator"><Check size={14} aria-hidden="true" /></SelectPrimitive.ItemIndicator>
    {option.icon}
    <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
);

const ChoiceMenu = <Value extends string,>({ id, label, descriptionId, options, placeholder, selection }: ChoiceMenuProps<Value> & {
  selection?: string;
}) => <>
  <SelectPrimitive.Trigger id={id} aria-label={label} aria-describedby={descriptionId} className="choice-trigger">
    <SelectPrimitive.Value className="choice-value" placeholder={placeholder}>{selection}</SelectPrimitive.Value>
    <ChevronDown size={15} aria-hidden="true" />
  </SelectPrimitive.Trigger>
  <SelectPrimitive.Portal>
    <SelectPrimitive.Positioner className="choice-positioner" positionMethod="fixed"
      align="start" side="bottom" sideOffset={6} collisionPadding={8} alignItemWithTrigger={false}>
      <SelectPrimitive.Popup className="choice-popup">
        {options.map((entry) => "group" in entry
          ? <SelectPrimitive.Group key={`group:${entry.group}`} className="choice-group">
            <SelectPrimitive.GroupLabel className="choice-group-label">{entry.group}</SelectPrimitive.GroupLabel>
            {entry.options.map((option) => <ChoiceItem key={option.value} option={option} />)}
          </SelectPrimitive.Group>
          : <ChoiceItem key={entry.value} option={entry} />)}
      </SelectPrimitive.Popup>
    </SelectPrimitive.Positioner>
  </SelectPrimitive.Portal>
</>;

export const ChoiceSelect = <Value extends string,>({ value, onValueChange, disabled, required, ...menu }: ChoiceMenuProps<Value> & {
  /** null shows the placeholder: nothing in this menu is chosen. */
  value: Value | null;
  onValueChange: (value: Value) => void;
  disabled?: boolean;
  required?: boolean;
}) => (
  <SelectPrimitive.Root<Value> items={flatOptions(menu.options)} value={value}
    onValueChange={(next) => { if (next !== null) onValueChange(next); }}
    disabled={disabled} required={required} modal={false}>
    <ChoiceMenu {...menu} />
  </SelectPrimitive.Root>
);

export const ChoiceMultiSelect = ({ value, onValueChange, disabled, ...menu }: ChoiceMenuProps<string> & {
  value: string[];
  onValueChange: (value: string[]) => void;
  disabled?: boolean;
}) => (
  <SelectPrimitive.Root<string, true> multiple items={flatOptions(menu.options)} value={value}
    onValueChange={onValueChange} disabled={disabled} modal={false}>
    <ChoiceMenu {...menu} selection={value.length > 1 ? `${value.length} selected` : undefined} />
  </SelectPrimitive.Root>
);

const badgeVariants = cva(
  "inline-flex w-fit max-w-full items-center gap-1 rounded-(--radius-pill) border border-solid border-transparent px-2 py-0.5 text-xs leading-tight font-semibold tabular-nums",
  { variants: {
    variant: {
      secondary: "bg-muted text-secondary-foreground",
      outline: "border-border bg-surface text-secondary-foreground",
      success: "bg-success-surface text-success",
      warning: "bg-warning-surface text-warning",
      review: "bg-warning-surface text-warning",
      danger: "bg-destructive-surface text-destructive",
    },
  }, defaultVariants: { variant: "secondary" } },
);

export const Badge = ({ className, variant = "secondary", ...props }:
  ComponentProps<"span"> & VariantProps<typeof badgeVariants>) => {
  return <span data-slot="badge" {...props} className={cn(badgeVariants({ variant }), className)} />;
};

export const Skeleton = ({ className, ...props }: ComponentProps<"div">) => {
  return <div data-slot="skeleton" className={cn("rounded-(--radius-control) bg-muted motion-safe:animate-pulse", className)} {...props} />;
};

export const TipProvider = ({ children }: { children: ReactNode }) => <Tooltip.Provider delay={350}>{children}</Tooltip.Provider>;

/** A short visual label for an icon-only control. The control keeps its own accessible name. */
export const Tip = ({ label, side = "bottom", disabled = false, children }: {
  label: string; side?: "top" | "bottom" | "left" | "right"; disabled?: boolean; children: ReactElement;
}) => (
  <Tooltip.Root disabled={disabled}>
    <Tooltip.Trigger render={children} />
    <Tooltip.Portal>
      <Tooltip.Positioner className="tip-positioner" side={side} sideOffset={8} collisionPadding={8}>
        <Tooltip.Popup className="tip">{label}</Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>
);

export const Sheet = (props: Dialog.Root.Props) => {
  return <Dialog.Root {...props} />;
};
export const SheetTrigger = (props: Dialog.Trigger.Props) => {
  return <Dialog.Trigger data-slot="sheet-trigger" {...props} />;
};
export const SheetClose = (props: Dialog.Close.Props) => {
  return <Dialog.Close data-slot="sheet-close" {...props} />;
};
export const SheetTitle = (props: Dialog.Title.Props) => {
  return <Dialog.Title data-slot="sheet-title" {...props} />;
};
export const SheetDescription = (props: Dialog.Description.Props) => {
  return <Dialog.Description data-slot="sheet-description" {...props} />;
};

export const SheetContent = ({ className, ...props }: Dialog.Popup.Props) => {
  return <Dialog.Portal>
    <Dialog.Backdrop data-slot="sheet-overlay"
      className="fixed inset-0 z-30 bg-veil transition-opacity duration-(--motion-fast) motion-reduce:transition-none data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--motion-exit)" />
    <Dialog.Popup data-slot="sheet-content" {...props} className={cn(
      "fixed inset-y-0 left-0 z-40 flex w-[min(88vw,19rem)] min-w-0 flex-col overflow-hidden border-0 border-r border-solid border-border bg-popover bg-clip-padding text-foreground shadow-overlay transition-[translate] duration-(--motion-panel) ease-(--motion-ease) motion-reduce:transition-none data-starting-style:-translate-x-full data-ending-style:-translate-x-full data-ending-style:duration-(--motion-fast) data-ending-style:ease-(--motion-ease-exit)",
      className,
    )} />
  </Dialog.Portal>;
};
