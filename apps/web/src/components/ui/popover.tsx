"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

/** The least room, in px, a popover keeps from the screen's edge. */
export const POPOVER_GUTTER = 8

/**
 * The height of the phone bar fixed at the foot of the screen, home-indicator
 * inset included — 0 where it is not shown (from `md` up it is `display:none`)
 * or not on the page. Read when a panel is placed, which happens as it opens.
 */
function phoneBarHeight(): number {
  if (typeof document === "undefined") return 0
  const bar = document.querySelector<HTMLElement>('[data-testid="phone-bar"]')
  return bar ? Math.ceil(bar.getBoundingClientRect().height) : 0
}

/**
 * The default gutter, and on a phone the bar at the foot of the screen as well:
 * the panel sits above the bar (z-[90] over z-30), so at 430 in Arabic the end
 * date's calendar opened down over it (UI re-check M8). A panel with no room
 * below it then flips above its trigger, as it does at the screen's edge.
 */
function defaultCollisionPadding() {
  const bar = phoneBarHeight()
  return bar > 0
    ? { top: POPOVER_GUTTER, right: POPOVER_GUTTER, left: POPOVER_GUTTER, bottom: POPOVER_GUTTER + bar }
    : POPOVER_GUTTER
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  collisionPadding,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  /**
   * z-[90], not shadcn's default z-50.
   *
   * The panel portals to <body>, so it is a sibling of whatever modal owns the
   * trigger rather than a child of it — and at z-50 it tied with a page modal
   * (won on DOM order) and *lost outright* to the quick-create modal at z-60.
   * Every picker inside a quick-create form was therefore dead: the panel
   * opened, behind the dialog, invisible and unclickable. Picking a category
   * for a product created from a purchase line was impossible.
   *
   * A dropdown always belongs to the topmost surface, so it sits above all of
   * them, and below the toasts at z-100 which have to stay readable.
   *
   * `collisionPadding`: a panel that would reach the screen's edge is pushed
   * back to leave a gutter. Without it the notifications panel and, in Arabic,
   * a date picker's calendar opened flush with the edge of a phone (UI audit M8).
   */
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding ?? defaultCollisionPadding()}
        className={cn(
          "z-[90] w-72 origin-(--radix-popover-content-transform-origin) rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-xl outline-hidden data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-1 text-sm", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <div
      data-slot="popover-title"
      className={cn("font-medium", className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="popover-description"
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverAnchor,
  PopoverHeader,
  PopoverTitle,
  PopoverDescription,
}
