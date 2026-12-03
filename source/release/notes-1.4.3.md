# OmniGlass OS 1.4.3

The OmniOps web view no longer leaves the app stuck when it cannot start.

## OmniOps web
- If the web view inside the window fails to start, OmniGlass now tries once more before opening the separate website window, and
  removes any half-made view so it can no longer sit over the window and take every click (the app looked frozen).
- Resizing the window with OmniOps web open no longer opens the separate website window if a redraw fails.
- Settings › Report a problem now says why the web view could not start, so it can be fixed.
