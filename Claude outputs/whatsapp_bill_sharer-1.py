"""
WhatsApp Bill Share Automation
    ================================================================================
Automates sharing box-bill images from the billing web app to WhatsApp Desktop,
one customer at a time, walking backwards through the day's bills.

WHY TWO AUTOMATION LIBRARIES?
--------------------------------------------------------------------------------
Playwright only controls the browser tab. The moment the workflow hits the
native Windows "Share" dialog (screenshot 4) or the WhatsApp Desktop app
itself, Playwright can no longer see or click anything -- those are separate
OS windows. So this script uses:

    1. Playwright  -> everything inside the billing web app (Chromium).
    2. pywinauto   -> the native Windows Share dialog + WhatsApp Desktop
                      window (search box, contact list, Send button).

This means the script is WINDOWS-ONLY (matches the "Share" sheet / WhatsApp
Desktop UI in your screenshots).

INSTALL
--------------------------------------------------------------------------------
    pip install playwright pywinauto
    playwright install chromium

SELECTORS -- READ THIS
--------------------------------------------------------------------------------
I built every Playwright/pywinauto locator from your four screenshots
(button text, labels, layout). Your app's real markup or your WhatsApp
Desktop version may differ slightly. Every guess is marked "# CONFIRM".
If the script stops at a step, right-click that element -> Inspect (for the
web app) or run pywinauto's `window.print_control_identifiers()` (for
WhatsApp / the Share dialog) to get the exact name, then update that one line.

USAGE
--------------------------------------------------------------------------------
    python whatsapp_bill_sharer.py                     # uses today's date
    python whatsapp_bill_sharer.py --date 20-07-2026   # share an older day's bills
    python whatsapp_bill_sharer.py --url http://localhost:5173

Run once with a small --max-bills (e.g. 2) the first time to sanity check it.
"""

import argparse
import os
import re
import sys
import time
from datetime import datetime

from playwright.sync_api import (
    sync_playwright,
    Page,
    TimeoutError as PWTimeout,
)

try:
    from pywinauto import Desktop
    from pywinauto.keyboard import send_keys
except ImportError:
    print("Missing dependency 'pywinauto'. Install it with:\n    pip install pywinauto")
    sys.exit(1)


# ============================== CONFIG =====================================

APP_URL = "https://studio--studio-9358675444-f337d.us-central1.hosted.app/"      # your billing app's real URL

WAIT_AFTER_SHARE_PDF = 4               # step iv: seconds for the share page to load

# Text of the share button on the box billing page and on its preview page.
SHARE_BUTTON = "Share (Image)"
WAIT_AFTER_SHARE_VIA_WHATSAPP = 4      # step vi: seconds for the OS share sheet
WAIT_FOR_WHATSAPP_LOAD = 6             # step vii: seconds for WhatsApp to come to front
WAIT_FOR_SEARCH_RESULTS = 1           # step viii: seconds for search results to populate

# ============================================================================


def log(msg: str) -> None:
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}")


def fail(msg: str) -> None:
    """Prints the error clearly and exits, per the 'exit on any error' requirement."""
    print("\n" + "=" * 70)
    print("FATAL ERROR - stopping automation")
    print(msg)
    print("=" * 70)
    sys.exit(1)


def print_not_found_banner(customer_name: str) -> None:
    """Bold, readable terminal notice for step x (customer not on WhatsApp)."""
    banner = f"  CUSTOMER NOT FOUND ON WHATSAPP: {customer_name.upper()}  "
    border = "*" * len(banner)
    print("\n" + border)
    print(f"\033[1m{banner}\033[0m")  # bold, if the terminal supports ANSI
    print(border + "\n")


def print_run_summary(sent: int, not_sent: int, stopped_early: bool) -> None:
    """Final bold box: total bills, sent, not sent."""
    os.system("")  # turns on bold/colour (ANSI) in the Windows console
    BOLD, GREEN, RED, RESET = "\033[1m", "\033[1;32m", "\033[1;31m", "\033[0m"
    total = sent + not_sent
    width = 46
    rows = [
        ("TOTAL BILLS PROCESSED", total, BOLD),
        ("BILLS SENT", sent, GREEN),
        ("BILLS NOT SENT", not_sent, RED),
    ]
    print("\n" + BOLD + "+" + "=" * width + "+" + RESET)
    print(BOLD + "|" + "WHATSAPP SHARE SUMMARY".center(width) + "|" + RESET)
    print(BOLD + "+" + "=" * width + "+" + RESET)
    for label, value, colour in rows:
        text = f"  {label:<30}: {value:>6}"
        print(BOLD + "|" + RESET + colour + text.ljust(width) + RESET + BOLD + "|" + RESET)
    print(BOLD + "+" + "=" * width + "+" + RESET)
    if stopped_early:
        print(BOLD + "  (Stopped before the last bill finished - that bill is not counted)" + RESET)
    print()


def print_not_sent_list(customers: list) -> None:
    """Separate bold box listing every customer whose bill was not sent."""
    os.system("")  # turns on bold/colour (ANSI) in the Windows console
    BOLD, RED, RESET = "\033[1m", "\033[1;31m", "\033[0m"
    lines = [f"  {n:>2}. {name.upper()}" for n, name in enumerate(customers, 1)]
    width = max([46] + [len(l) + 2 for l in lines])
    print("\n" + BOLD + "+" + "=" * width + "+" + RESET)
    print(BOLD + "|" + "BILLS NOT SENT - CUSTOMER NOT ON WHATSAPP".center(width) + "|" + RESET)
    print(BOLD + "+" + "=" * width + "+" + RESET)
    for line in lines:
        print(BOLD + "|" + RESET + RED + line.ljust(width) + RESET + BOLD + "|" + RESET)
    print(BOLD + "+" + "=" * width + "+" + RESET + "\n")


def extract_english_name(raw_name: str) -> str:
    """'SELVI (செல்வி)' -> 'SELVI'. Also copes with names that have no bracket."""
    return raw_name.split("(")[0].strip()


def valid_date_format(value: str) -> str:
    if not re.fullmatch(r"\d{2}-\d{2}-\d{4}", value):
        raise argparse.ArgumentTypeError("Date must be in DD-MM-YYYY format, e.g. 20-07-2026")
    return value


# ============================== BROWSER SIDE ===============================

class BillSharer:
    """Everything that happens inside the billing web app."""

    def __init__(self, main_page: Page, target_date: str | None):
        self.main_page = main_page
        self.preview_page = main_page  # may become a popup tab, see click_share_pdf
        self.target_date = target_date

        # If no target date was specified, try to detect the date currently visible on the page
        if not self.target_date:
            try:
                date_btn = self.main_page.locator(
                    "button", has_text=re.compile(r"\d{2}-\d{2}-\d{4}")
                ).first
                if date_btn.is_visible():
                    self.target_date = date_btn.inner_text().strip()
                    log(f"No date specified. Detected target date from screen: '{self.target_date}'")
            except Exception:
                pass

    # ---- step i: check / set the date, every single loop iteration --------
    def ensure_date(self) -> None:
        wanted = self.target_date or datetime.now().strftime("%d-%m-%Y")

        # CONFIRM: the date trigger sits right above "New Bill", showing text
        # like "24-07-2026" next to a calendar icon.
        date_btn = self.main_page.locator(
            "button", has_text=re.compile(r"\d{2}-\d{2}-\d{4}")
        ).first
        date_btn.wait_for(state="visible", timeout=10000)
        current_text = date_btn.inner_text().strip()

        log(f"Date box shows '{current_text}' (target: '{wanted}')")

        if current_text == wanted:
            log("Date is already correct.")
            return

        log("Date does not match target - opening the date picker to fix it.")
        date_btn.click()
        self.main_page.wait_for_timeout(300)

        # CONFIRM: many date pickers accept typed input directly; if yours
        # is a click-only calendar grid, replace this with clicks on the
        # correct day/month/year cell instead.
        self.main_page.keyboard.press("Control+A")
        self.main_page.keyboard.type(wanted)
        self.main_page.keyboard.press("Enter")
        self.main_page.wait_for_timeout(500)

        # re-verify
        date_btn = self.main_page.locator(
            "button", has_text=re.compile(r"\d{2}-\d{2}-\d{4}")
        ).first
        new_text = date_btn.inner_text().strip()
        if new_text != wanted:
            fail(f"Tried to set date to '{wanted}' but box now shows '{new_text}'. "
                 f"Update the date-setting logic in ensure_date().")

    # ---- read the customer name shown on the current bill ------------------
    def get_current_customer(self) -> str:
        # CONFIRM: grabs the text block sitting under the "Customer" label
        # and returns the first meaningful line, e.g. "SELVI (செல்வி)".
        label = self.main_page.get_by_text("Customer", exact=True).first
        container = label.locator("xpath=..")
        text = container.inner_text()
        lines = [l.strip() for l in text.split("\n") if l.strip()]
        for line in lines:
            if line.lower() == "customer":
                continue
            if "opening balance" in line.lower():
                continue
            return extract_english_name(line)
        fail("Could not read the customer name under the 'Customer' label. "
             "Adjust get_current_customer().")

    # ---- step iii/iv: click Share (Image) -----------------------------------
    def click_share_pdf(self) -> None:
        context = self.main_page.context
        try:
            # Increase the timeout to 15000ms because a Next.js/React compilation on dev servers can take some time
            with context.expect_page(timeout=15000) as new_page_info:
                # The green "Share (Image)" button right below Prev Balance
                self.main_page.get_by_role("button", name=SHARE_BUTTON).first.click()
            new_page = new_page_info.value
            new_page.wait_for_load_state()
            self.preview_page = new_page
            log(f"{SHARE_BUTTON} opened a new tab for the preview.")
        except PWTimeout:
            # If expect_page timed out, check if a new page was actually opened in the context
            if len(context.pages) > 1:
                self.preview_page = context.pages[-1]
                self.preview_page.wait_for_load_state()
                log(f"{SHARE_BUTTON} preview detected in a different tab.")
            else:
                self.preview_page = self.main_page
                log(f"{SHARE_BUTTON} preview loaded in the same tab.")

        self.preview_page.wait_for_timeout(WAIT_AFTER_SHARE_PDF * 1000)

    # ---- step v/vi: click "Share via WhatsApp" on the preview screen --------
    def click_share_pdf_on_preview(self) -> None:
        # Locate the "Share (Image)" button in the print/preview page.
        # Since it is next to "Print", it is located in the toolbar.
        # Using .last handles the case where it might be in an in-page modal alongside the main page.
        btn = self.preview_page.get_by_role(
            "button", name=SHARE_BUTTON
        ).last
        try:
            btn.wait_for(state="visible", timeout=30000)
        except PWTimeout:
            fail(f"The '{SHARE_BUTTON}' button never appeared on the preview page.")
        btn.click()
        self.preview_page.wait_for_timeout(WAIT_AFTER_SHARE_VIA_WHATSAPP * 1000)

    # ---- step xii: close preview, click "<" to move to previous bill -------
    def close_preview_and_go_prev(self) -> None:
        close_btn = self.preview_page.get_by_role(
            "button", name=re.compile("^Close$", re.I)
        ).first
        close_btn.click()

        if self.preview_page != self.main_page:
            try:
                self.preview_page.wait_for_event("close", timeout=3000)
            except PWTimeout:
                pass
            self.preview_page = self.main_page

        self.main_page.wait_for_timeout(800)
        self.main_page.bring_to_front()

        # CONFIRM: exact "<" button (not "<<") in the bill navigation row
        log("Looking for the '<' (Previous Bill) navigation button...")
        try:
            prev_btn = self.main_page.get_by_role("button", name="<", exact=True)
            prev_btn.wait_for(state="visible", timeout=5000)
        except Exception:
            # Fallback to locator if ARIA role is not matching
            prev_btn = self.main_page.locator("button", has_text="<").first
            prev_btn.wait_for(state="visible", timeout=5000)

        prev_btn.click()
        log("Clicked the '<' navigation button. Waiting for the previous bill to load...")
        self.main_page.wait_for_timeout(3000) # Increased delay to allow the bill to fully load


# ============================== WINDOWS / WHATSAPP SIDE =====================

def handle_windows_share_dialog() -> None:
    """Clicks the 'WhatsApp' tile in the native Windows Share sheet (Image 4)."""
    log("Waiting for the Windows Share dialog (can take up to 45s for image prep)...")
    desktop = Desktop(backend="uia")

    deadline = time.time() + 45
    while time.time() < deadline:
        try:
            # Global desktop searches take too long. We instantly narrow down to UWP frames.
            windows = desktop.windows(class_name="ApplicationFrameWindow")
            for w in windows:
                app_frame = desktop.window(handle=w.handle)
                # Search only inside this specific window container
                whatsapp_tile = app_frame.child_window(title="WhatsApp", control_type="ListItem")
                if whatsapp_tile.exists(timeout=0.5):
                    whatsapp_tile.click_input()
                    log("Clicked WhatsApp in the Share dialog.")
                    return
        except Exception:
            pass
        time.sleep(1)

    fail("Could not find or click the WhatsApp tile in the Share dialog within 45 seconds.")


def get_whatsapp_window(desktop: Desktop, timeout: int = WAIT_FOR_WHATSAPP_LOAD):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            win = desktop.window(title_re=".*WhatsApp.*")
            if win.exists() and win.is_visible():
                return win
        except Exception:
            pass
        time.sleep(0.5)
    return None


def share_to_contact(customer_name: str) -> bool:
    """
    Searches for customer_name in WhatsApp Desktop and clicks Send.
    Uses keyboard simulation to bypass the massive, slow UI Automation tree.
    """
    desktop = Desktop(backend="uia")
    wa_win = get_whatsapp_window(desktop)
    if wa_win is None:
        fail("WhatsApp Desktop window never appeared after clicking the tile.")

    wa_win.set_focus()
    time.sleep(1)

    try:
        # Clear any potential focused text first just in case
        send_keys("^a{BACKSPACE}")
        time.sleep(0.5)

        # i) Type the entire name
        formatted_name = customer_name.replace(" ", "{SPACE}")
        send_keys(f"{formatted_name}")
        time.sleep(WAIT_FOR_SEARCH_RESULTS)
        # --- NEW VERIFICATION STEP ---
        # ii) Select the contact (if found, this highlights it)
        send_keys("{DOWN}")
        time.sleep(0.5)

        # iii) Press ENTER to check the box (does nothing if missing)
        send_keys("{ENTER}")
        time.sleep(0.5)

        # iv) Press 6 tabs to reach the Send button
        send_keys("{TAB 6}")
        time.sleep(0.5)

        # --- NEW VERIFICATION STEP: The Context Menu Trick ---
        # We press Shift+F10 to open a right-click menu.
        # If we are in the Search Box (missing contact), a text context menu pops up!
        # If we are on the Send button (found contact), buttons don't have context menus, so nothing pops up!
        import pywinauto
        desktop_win32 = pywinauto.Desktop(backend="win32")

        # Count visible top-level windows on the desktop
        windows_before = len(desktop_win32.windows(visible_only=True))

        # Send Shift+F10
        send_keys("+{F10}")
        time.sleep(0.5)

        windows_after = len(desktop_win32.windows(visible_only=True))

        log(f"DEBUG: Windows before: {windows_before}, after: {windows_after}")

        if windows_after > windows_before:
            log(f"Verification failed: Contact '{customer_name}' not found. Focus returned to search box.")
            # Press Escape to close the context menu
            send_keys("{ESC}")
            time.sleep(0.2)
            # Press Escape twice to close WhatsApp Share dialog
            send_keys("{ESC}")
            time.sleep(0.5)
            send_keys("{ESC}")
            time.sleep(0.5)
            return False

        # v) Press enter to hit send (we are on the Send button)
        send_keys("{ENTER}")

        log(f"Sent to {customer_name} via keyboard simulation.")
    except Exception as e:
        fail(f"Could not send via keyboard simulation: {e}")

    # We assume success since we are blind to the UI now
    return True


def minimize_whatsapp() -> None:
    desktop = Desktop(backend="uia")
    wa_win = get_whatsapp_window(desktop, timeout=3)
    if wa_win:
        try:
            wa_win.minimize()
        except Exception:
            pass


# ==================================== MAIN ===================================

def main() -> None:
    parser = argparse.ArgumentParser(description="Automate sharing box bills via WhatsApp Desktop")
    parser.add_argument("--date", type=valid_date_format, default=None,
                         help="Bill date as DD-MM-YYYY (default: today's date)")
    parser.add_argument("--url", default=APP_URL, help="Billing app URL")
    parser.add_argument("--max-bills", type=int, default=50,
                         help="Safety cap on how many bills to walk back through")
    parser.add_argument("--headless", action="store_true",
                         help="Run Chromium headless (NOT recommended: the Windows "
                              "Share dialog needs a real, visible browser window)")
    args = parser.parse_args()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=args.headless)
        page = browser.new_page()

        try:
            page.goto(args.url, wait_until="load", timeout=30000)
        except PWTimeout:
            fail(f"Could not load the app at {args.url}. Check --url and that the app is running.")

        print("\n" + "=" * 80)
        print("ACTION REQUIRED:")
        print("1. Log in to the billing app in the opened browser window.")
        print("2. Navigate to the box billing page.")
        print("3. Open the first bill you want to share.")
        print("\nOnce you are ready, press [Enter] in this terminal to start the automation...")
        print("=" * 80 + "\n")
        input()

        sharer = BillSharer(page, args.date)
        failed_customers = []
        sent_count = 0
        bill_in_progress = False  # True while a bill is shared but not yet counted

        try:
            for i in range(args.max_bills):
                log(f"--- Processing bill #{i + 1} ---")
                bill_in_progress = True
                try:
                    sharer.ensure_date()
                    customer = sharer.get_current_customer()
                    log(f"Customer on this bill: {customer}")

                    sharer.click_share_pdf()
                    sharer.click_share_pdf_on_preview()
                    handle_windows_share_dialog()

                    found = share_to_contact(customer)
                    if found:
                        sent_count += 1
                        log("Waiting 6 seconds for WhatsApp to process and send the image...")
                        time.sleep(6)
                    else:
                        print_not_found_banner(customer)
                        failed_customers.append(customer)
                    bill_in_progress = False  # counted above

                    minimize_whatsapp()
                    sharer.close_preview_and_go_prev()

                except SystemExit:
                    raise
                except Exception as e:
                    fail(f"Unexpected error while processing bill #{i + 1}: {e}")
        except KeyboardInterrupt:
            log("\n[!] Automation stopped manually by user (Ctrl+C).")
        finally:
            log("Done processing bills.")

            if failed_customers:
                print_not_sent_list(failed_customers)
            elif sent_count:
                print("\nAll processed bills shared successfully!\n")

            print_run_summary(sent_count, len(failed_customers), stopped_early=bill_in_progress)

            try:
                browser.close()
            except BaseException:
                pass


if __name__ == "__main__":
    main()
