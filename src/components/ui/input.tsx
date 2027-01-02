import * as React from "react"

import { cn } from "@/lib/utils"

// A mouse wheel / touchpad scroll over a focused number box changes its value in the
// browser (e.g. Qty 10 -> 7 while scrolling the page). Once, for the whole app: when a
// scroll starts over the focused number box, take the focus off it, so the page scrolls
// and the number stays exactly as typed. Covers every <input type="number">.
if (typeof window !== "undefined" && !(window as any).__noWheelOnNumberInputs) {
  (window as any).__noWheelOnNumberInputs = true
  document.addEventListener(
    "wheel",
    (e) => {
      const el = document.activeElement
      if (el instanceof HTMLInputElement && el.type === "number" && e.target === el) el.blur()
    },
    { capture: true, passive: true }
  )
  // The keyboard ↓ key still steps a number box down, but never below 0.
  document.addEventListener(
    "keydown",
    (e) => {
      const el = e.target
      if (e.key !== "ArrowDown" || !(el instanceof HTMLInputElement) || el.type !== "number") return
      const step = parseFloat(el.step) || 1
      const value = parseFloat(el.value)
      if (isNaN(value) || value - step < 0) e.preventDefault()
    },
    { capture: true }
  )
}

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm",
          className
        )}
        ref={ref}
        suppressHydrationWarning={true}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
