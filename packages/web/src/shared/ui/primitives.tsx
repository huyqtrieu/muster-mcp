import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { Dialog } from "@base-ui/react/dialog";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Check, ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { twMerge } from "tailwind-merge";

export const cn = (...values: ClassValue[]) => {
  return twMerge(clsx(values));
};

// Adapted from the shadcn/ui Base Vega registry. See SHADCN-LICENSE.
export const buttonVariants = cva(
  "inline-flex max-w-full shrink-0 items-center justify-center gap-2 rounded-(--radius-control) border border-solid px-3 text-sm font-semibold no-underline transition-[background-color,border-color,color,box-shadow] duration-(--motion-fast) motion-reduce:transition-none disabled:pointer-events-none disabled:border-border disabled:bg-disabled disabled:text-disabled-foreground disabled:shadow-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground shadow-control hover:bg-primary-hover hover:text-primary-foreground active:bg-primary-pressed active:shadow-none",
        outline: "border-input bg-surface text-foreground shadow-none hover:bg-muted hover:text-foreground active:bg-pressed active:shadow-recessed",
        ghost: "border-transparent bg-transparent text-foreground shadow-none hover:bg-muted hover:text-foreground active:bg-pressed active:shadow-recessed",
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
type ChoiceMenuProps<Value> = {
  id?: string;
  label: string;
  descriptionId?: string;
  options: readonly ChoiceOption<Value>[];
  placeholder?: string;
};

const ChoiceMenu = <Value extends string,>({ id, label, descriptionId, options, placeholder }: ChoiceMenuProps<Value>) => <>
  <SelectPrimitive.Trigger id={id} aria-label={label} aria-describedby={descriptionId} className="choice-trigger">
    <SelectPrimitive.Value className="choice-value" placeholder={placeholder} />
    <ChevronDown size={15} aria-hidden="true" />
  </SelectPrimitive.Trigger>
  <SelectPrimitive.Portal>
    <SelectPrimitive.Positioner className="choice-positioner" positionMethod="fixed"
      align="start" side="bottom" sideOffset={6} collisionPadding={8} alignItemWithTrigger={false}>
      <SelectPrimitive.Popup className="choice-popup">
        {options.map((option) => <SelectPrimitive.Item key={option.value} value={option.value}
          disabled={option.disabled} className="choice-option">
          <SelectPrimitive.ItemIndicator className="choice-indicator"><Check size={14} aria-hidden="true" /></SelectPrimitive.ItemIndicator>
          {option.icon}
          <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
        </SelectPrimitive.Item>)}
      </SelectPrimitive.Popup>
    </SelectPrimitive.Positioner>
  </SelectPrimitive.Portal>
</>;

export const ChoiceSelect = <Value extends string,>({ value, onValueChange, disabled, required, ...menu }: ChoiceMenuProps<Value> & {
  value: Value;
  onValueChange: (value: Value) => void;
  disabled?: boolean;
  required?: boolean;
}) => (
  <SelectPrimitive.Root<Value> items={menu.options} value={value}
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
  <SelectPrimitive.Root<string, true> multiple items={menu.options} value={value}
    onValueChange={onValueChange} disabled={disabled} modal={false}>
    <ChoiceMenu {...menu} />
  </SelectPrimitive.Root>
);

const badgeVariants = cva(
  "inline-flex w-fit max-w-full items-center gap-1 rounded-(--radius-control) border border-solid border-transparent px-2 py-0.5 text-xs leading-tight font-semibold",
  { variants: {
    variant: {
      secondary: "bg-muted text-secondary-foreground",
      outline: "border-border bg-surface text-secondary-foreground",
      approved: "border-success-border bg-success-surface text-success",
      draft: "border-warning-border bg-warning-surface text-warning",
      rejected: "border-destructive-border bg-destructive-surface text-destructive",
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
      className="fixed inset-0 z-30 bg-veil transition-opacity duration-(--motion-fast) motion-reduce:transition-none data-starting-style:opacity-0 data-ending-style:opacity-0" />
    <Dialog.Popup data-slot="sheet-content" {...props} className={cn(
      "fixed inset-y-0 left-0 z-40 flex w-[min(88vw,19rem)] min-w-0 flex-col overflow-hidden border-0 border-r border-solid border-border bg-popover bg-clip-padding text-foreground shadow-overlay transition-[translate] duration-(--motion-panel) ease-(--motion-ease) motion-reduce:transition-none data-starting-style:-translate-x-full data-ending-style:-translate-x-full",
      className,
    )} />
  </Dialog.Portal>;
};

export const Tabs = ({ className, ...props }: TabsPrimitive.Root.Props) => {
  return <TabsPrimitive.Root data-slot="tabs" {...props} className={cn("flex min-w-0 flex-col", className)} />;
};

export const TabsPanel = ({ className, ...props }: TabsPrimitive.Panel.Props) => {
  return <TabsPrimitive.Panel data-slot="tabs-content" {...props} className={cn("min-w-0", className)} />;
};

export const TabsList = ({ className, children, ...props }: TabsPrimitive.List.Props) => {
  return <TabsPrimitive.List data-slot="tabs-list" {...props} className={cn(
    "relative isolate inline-flex w-fit max-w-full items-center rounded-(--radius-control) border border-solid border-border bg-muted p-1 text-muted-foreground",
    className,
  )}>
    {children}
    <TabsPrimitive.Indicator aria-hidden="true" className="editor-tab-indicator" />
  </TabsPrimitive.List>;
};

export const TabsTrigger = ({ className, ...props }: TabsPrimitive.Tab.Props) => {
  return <TabsPrimitive.Tab data-slot="tabs-trigger" {...props} className={cn(
    "relative inline-flex min-h-(--control-height) min-w-[5.5rem] flex-1 items-center justify-center gap-2 rounded-(--radius-control) border-0 bg-transparent px-3 py-1 text-sm font-semibold whitespace-nowrap text-muted-foreground shadow-none transition-[background-color,color,box-shadow] duration-(--motion-fast) motion-reduce:transition-none hover:bg-pressed hover:text-foreground active:bg-pressed disabled:bg-disabled disabled:text-disabled-foreground data-active:bg-surface data-active:text-foreground data-active:shadow-control [&_svg]:size-4",
    className,
  )} />;
};
