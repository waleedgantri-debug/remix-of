"""Live PIN login checks. Supply codes through ADMIN_PIN and CASHIER_PIN only."""
import os
import unittest
from playwright.sync_api import sync_playwright


class PinLoginTests(unittest.TestCase):
    def setUp(self):
        self.playwright = sync_playwright().start()
        self.browser = self.playwright.chromium.launch(headless=True)
        self.context = self.browser.new_context(viewport={"width": 360, "height": 675})
        self.page = self.context.new_page()
        self.page.goto("http://localhost:8080/login", wait_until="networkidle")

    def tearDown(self):
        self.browser.close()
        self.playwright.stop()

    def enter_pin(self, role, code):
        self.page.get_by_role("button", name=role, exact=True).click()
        for digit in code:
            self.page.get_by_role("button", name=digit, exact=True).click()

    def test_admin_can_access_user_management(self):
        self.enter_pin("مدير", os.environ["ADMIN_PIN"])
        self.page.wait_for_url("http://localhost:8080/", timeout=30000)
        self.page.goto("http://localhost:8080/users", wait_until="networkidle")
        self.page.get_by_role("table").wait_for()
        self.assertEqual(self.page.url, "http://localhost:8080/users")
        self.assertTrue(self.page.get_by_role("cell", name="الكاشير", exact=True).is_visible())
        self.page.screenshot(path="/tmp/browser/pin-setup/admin.png")

    def test_cashier_cannot_access_user_management(self):
        self.enter_pin("كاشير", os.environ["CASHIER_PIN"])
        self.page.wait_for_url("http://localhost:8080/", timeout=30000)
        self.page.reload(wait_until="networkidle")
        self.assertEqual(self.page.url, "http://localhost:8080/")
        self.page.goto("http://localhost:8080/users", wait_until="networkidle")
        self.page.wait_for_url("http://localhost:8080/", timeout=30000)
        self.assertEqual(self.page.url, "http://localhost:8080/")
        self.page.screenshot(path="/tmp/browser/pin-setup/cashier.png")

    def test_cashier_code_is_rejected_for_admin(self):
        self.enter_pin("مدير", os.environ["CASHIER_PIN"])
        self.page.get_by_text("الرمز غير صحيح لهذا الدور", exact=True).wait_for(timeout=30000)
        self.assertEqual(self.page.url, "http://localhost:8080/login")


if __name__ == "__main__":
    unittest.main()