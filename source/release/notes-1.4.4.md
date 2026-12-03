# OmniGlass OS 1.4.4

OmniOps web works again, and the window opens at a size where its buttons show.

## OmniOps web
- Fixed the cause of OmniOps web opening in a separate window and then freezing the app. Since 1.4.1 the app window, overlay and website window all ran WebView2 with the same startup settings, but the in-window web view did not, and WebView2 refuses a view whose settings differ. It now uses the same settings.

## Window
- OmniGlass opens centred at a wider size (1100 × 740) and cannot be made narrower than 860 pixels, so the whole top bar and the minimise, maximise and close buttons are always on screen. On a narrow window the title and shard chip give way first.
