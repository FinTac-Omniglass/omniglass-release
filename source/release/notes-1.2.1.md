# OmniGlass OS 1.2.1

## Fixed
- **Window flickering, no typing, close button not working (1.1.0 and 1.2.0).** With the OmniOps web view open, on some PCs the app window and the embedded page kept handing the keyboard to each other in a loop: the window flickered, typing went nowhere and the window's buttons did not respond. The app no longer moves the keyboard when the window gains focus, and the remaining hand-offs (when the page is shown, after it loads, when the pointer moves onto it) happen at most once a second, so they can no longer chase each other. Everything from 1.2.0 (contract and reputation screenshot reader) is included.

If 1.2.0 is stuck flickering: right-click OmniGlass in the system tray and choose Quit (or end "OmniGlass OS" in Task Manager), then start it again and install the update, or download 1.2.1 from omniglass.org.
