import { expect, test, type Page } from "@playwright/test";
import { e2e, hasSupabase, SKIP_REASON } from "./env";
import { clearJourneyData, signInToToday } from "./helpers";

// Every row these tests create has a name or note that starts with "E2E ", so clearJourneyData removes it on the
// next run. Amounts are whole rupees, so the checks can be exact. These tests need migrations 0003 and 0004 on the
// test project (see docs/SETUP.md).

expect.configure({ timeout: 15_000 });

const ONE_BY_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** The box that holds a stat and its label, such as "Spent this month" and its amount. */
function statBox(page: Page, label: string) {
  return page.getByText(label, { exact: true }).first().locator("xpath=..");
}

/** Reads a rupee amount as shown on screen, such as "₹1,25,000" or "₹250.50", into paise. */
function paiseOnScreen(text: string): number {
  const match = text.match(/₹([\d,]+(?:\.\d{1,2})?)/);
  if (!match?.[1]) throw new Error(`No rupee amount in: ${text}`);
  return Math.round(Number(match[1].replace(/,/g, "")) * 100);
}

async function addAccount(page: Page, account: { name: string; kind: string; balance: string; last4?: string }) {
  await page.goto("/life/money/accounts");
  await page.getByRole("button", { name: "Add account", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add account" });
  await sheet.getByLabel("Name", { exact: true }).fill(account.name);
  await sheet.getByLabel("Kind", { exact: true }).selectOption(account.kind);
  if (account.last4) await sheet.getByLabel("Last 4 digits (optional)").fill(account.last4);
  await sheet.getByLabel("Opening balance (₹)").fill(account.balance);
  await sheet.getByRole("button", { name: "Save account", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Account added" })).toBeVisible();
}

async function addExpense(page: Page, expense: { amount: string; category: string; note: string; account?: string }) {
  await page.goto("/life/money");
  await page.getByRole("button", { name: "+ Expense", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Add expense" });
  await sheet.getByLabel("Amount (₹)").fill(expense.amount);
  if (expense.account) await sheet.getByLabel("From account").selectOption({ label: expense.account });
  await sheet.getByLabel("Category", { exact: true }).selectOption(expense.category);
  await sheet.getByLabel("Note", { exact: true }).fill(expense.note);
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Expense saved" })).toBeVisible();
}

test.describe("money: accounts, transfers, budgets, bills, import and receipts", () => {
  test.skip(!hasSupabase, SKIP_REASON);
  test.setTimeout(180_000);

  test.beforeEach(async ({ page }) => {
    await clearJourneyData(e2e.userA.email, e2e.userA.password);
    await signInToToday(page, e2e.userA.email, e2e.userA.password);
  });

  test("an account balance follows the money that goes out of it", async ({ page }) => {
    await addAccount(page, { name: "E2E Wallet", kind: "Wallet", balance: "5000", last4: "1234" });
    await page.goto("/life/money/accounts");
    await expect(page.getByRole("listitem").filter({ hasText: "E2E Wallet" })).toContainText("₹5,000");

    await addExpense(page, { amount: "250", category: "Food", note: "E2E lunch", account: "E2E Wallet ••1234" });

    await page.goto("/life/money/accounts");
    const wallet = page.getByRole("listitem").filter({ hasText: "E2E Wallet" });
    await expect(wallet).toContainText("₹4,750");
    await expect(wallet).not.toContainText("₹5,000");
  });

  test("a transfer changes neither income nor spending, and the balances still add up", async ({ page }) => {
    await addAccount(page, { name: "E2E Bank", kind: "Bank account", balance: "10000" });

    await page.goto("/life/money/savings");
    await page.getByRole("button", { name: /^(New goal|Start a savings goal)$/ }).first().click();
    const goal = page.getByRole("dialog", { name: "New savings goal" });
    await goal.getByLabel("Goal", { exact: true }).fill("E2E Holiday");
    await goal.getByLabel("Target (₹)").fill("20000");
    await goal.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Goal saved" })).toBeVisible();

    await page.goto("/life/money");
    await expect(statBox(page, "Spent this month")).toBeVisible();
    const spentBefore = await statBox(page, "Spent this month").innerText();
    const incomeBefore = await statBox(page, "Income this month").innerText();

    await page.goto("/life/money/accounts");
    await page.getByRole("button", { name: "Move money", exact: true }).first().click();
    const move = page.getByRole("dialog", { name: "Move money" });
    await move.getByLabel("From", { exact: true }).selectOption({ label: "E2E Bank" });
    await move.getByLabel("To", { exact: true }).selectOption({ label: "E2E Holiday" });
    await move.getByLabel("Amount (₹)").fill("1000");
    await move.getByLabel("Note", { exact: true }).fill("E2E move to holiday");
    await move.getByRole("button", { name: "Move money", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Transfer saved" })).toBeVisible();

    await page.goto("/life/money/savings");
    await expect(page.getByText("Saved ₹1,000 of ₹20,000", { exact: true })).toBeVisible();

    await page.goto("/life/money");
    await expect(statBox(page, "Spent this month")).toBeVisible();
    expect(await statBox(page, "Spent this month").innerText()).toBe(spentBefore);
    expect(await statBox(page, "Income this month").innerText()).toBe(incomeBefore);
    await expect(page.getByText("Balances do not add up")).toHaveCount(0);
  });

  test("a budget warns at 80% and again at 100%, and Enter saves the limit", async ({ page }) => {
    await page.goto("/life/money/budgets");
    const food = page.getByRole("heading", { name: "Food", exact: true }).locator("xpath=..");
    await expect(food).toContainText("spent");
    const spentSoFar = paiseOnScreen(await food.innerText());
    // The steps below reach exactly 80% and then exactly 100% of ₹10,000, so spending must start under ₹8,000.
    expect(spentSoFar).toBeLessThan(800_000);

    const limit = page.getByLabel("Monthly limit for Food (₹)");
    await limit.fill("10000");
    await limit.press("Enter");
    await expect(food).toContainText("of ₹10,000");

    await addExpense(page, { amount: ((800_000 - spentSoFar) / 100).toFixed(2), category: "Food", note: "E2E food to 80" });
    await page.goto("/life/money/budgets");
    await expect(page.getByRole("progressbar", { name: "Food spending this month" })).toHaveAttribute(
      "aria-valuetext",
      "80% used. You are close to the limit.",
    );
    await expect(page.getByText("80% used. You are close to the limit.", { exact: true })).toBeVisible();

    await addExpense(page, { amount: "2000", category: "Food", note: "E2E food to 100" });
    await page.goto("/life/money/budgets");
    await expect(page.getByRole("progressbar", { name: "Food spending this month" })).toHaveAttribute(
      "aria-valuetext",
      "100% used. You have reached the limit.",
    );
    await expect(page.getByText("100% used. You have reached the limit.", { exact: true })).toBeVisible();
  });

  test("a bill paid in the app counts once in spending and leaves the bills total alone", async ({ page }) => {
    await page.goto("/life/money/bills");
    await page.getByRole("button", { name: "Add a bill, EMI or subscription", exact: true }).first().click();
    const bill = page.getByRole("dialog", { name: "Add a bill, EMI or subscription" });
    await bill.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Bill", exact: true }).click();
    await bill.getByLabel("Name", { exact: true }).fill("E2E Rent");
    await bill.getByLabel("Amount each time (₹)").fill("600");
    await bill.getByLabel("Due day").fill("1");
    await bill.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Bill saved" })).toBeVisible();

    await page.goto("/life/money");
    await expect(statBox(page, "Spent this month")).toBeVisible();
    const spentBefore = paiseOnScreen(await statBox(page, "Spent this month").innerText());

    // The first entry on the bills page is this month's list; the list of all bills comes after it.
    await page.goto("/life/money/bills");
    await expect(statBox(page, "Bills this month")).toBeVisible();
    const billsBefore = await statBox(page, "Bills this month").innerText();
    await page.getByRole("listitem").filter({ hasText: "E2E Rent" }).first().getByRole("button", { name: "Mark paid", exact: true }).click();
    const pay = page.getByRole("dialog", { name: "Add expense" });
    await expect(pay.getByLabel("Amount (₹)")).toHaveValue("600");
    await pay.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Expense saved" })).toBeVisible();

    await page.goto("/life/money/bills");
    const paid = page.getByRole("listitem").filter({ hasText: "E2E Rent" }).first();
    await expect(paid).toContainText("Paid ₹600 of ₹600");
    await expect(paid.getByRole("button", { name: "Mark paid", exact: true })).toHaveCount(0);
    expect(await statBox(page, "Bills this month").innerText()).toBe(billsBefore);

    await page.goto("/life/money");
    await expect(statBox(page, "Spent this month")).toBeVisible();
    expect(paiseOnScreen(await statBox(page, "Spent this month").innerText()) - spentBefore).toBe(60_000);
  });

  test("importing the same statement twice adds each row once", async ({ page }) => {
    await addAccount(page, { name: "E2E Statement account", kind: "Bank account", balance: "0" });

    // Every row is dated the 1st of this month, so the rows count in this month's totals.
    const now = new Date();
    const firstOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    const csv = [
      "Date,Description,Debit,Credit,Balance",
      `${firstOfMonth},E2E SWIGGY ORDER,420.00,,12580.00`,
      `${firstOfMonth},E2E SALARY CREDIT,,125000.00,137580.00`,
      `${firstOfMonth},E2E ATM CASH,2000.00,,135580.00`,
    ].join("\n");

    const chooseAndCheck = async () => {
      await page.goto("/life/money/import");
      await page.getByLabel("Account this statement is for").selectOption({ label: "E2E Statement account" });
      await page
        .locator('input[type="file"]')
        .setInputFiles({ name: "E2E statement.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
      await expect(page.getByRole("heading", { name: "Match the columns" })).toBeVisible();
      await page.getByRole("button", { name: "Check the rows", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Check the rows from E2E statement.csv" })).toBeVisible();
    };

    await page.goto("/life/money");
    await expect(statBox(page, "Spent this month")).toBeVisible();
    const spentBefore = paiseOnScreen(await statBox(page, "Spent this month").innerText());
    const incomeBefore = paiseOnScreen(await statBox(page, "Income this month").innerText());

    await chooseAndCheck();
    await page.getByRole("button", { name: "Import 3 rows", exact: true }).click();
    await expect(page.getByRole("heading", { name: "3 rows imported" })).toBeVisible();

    await chooseAndCheck();
    await expect(page.getByText("Already imported", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Import 0 rows", exact: true })).toBeDisabled();

    await page.goto("/life/money");
    await expect(statBox(page, "Spent this month")).toBeVisible();
    // Debits 420 + 2,000 and one credit of 1,25,000, counted once each.
    expect(paiseOnScreen(await statBox(page, "Spent this month").innerText()) - spentBefore).toBe(242_000);
    expect(paiseOnScreen(await statBox(page, "Income this month").innerText()) - incomeBefore).toBe(12_500_000);
  });

  test("a receipt photo is saved with its entry and shows when the entry is opened again", async ({ page }) => {
    await addExpense(page, { amount: "100", category: "Food", note: "E2E receipt" });

    await page.goto("/life/money");
    await page.getByRole("button", { name: "Edit E2E receipt", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Edit entry" });
    await sheet
      .getByLabel("Receipt photo file")
      .setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: ONE_BY_ONE_PNG });
    await expect(sheet.getByText("New photo: receipt.png")).toBeVisible();
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Entry updated" })).toBeVisible();

    await page.goto("/life/money");
    await expect(page.getByRole("listitem").filter({ hasText: "E2E receipt" }).first()).toContainText("Receipt");

    await page.getByRole("button", { name: "Edit E2E receipt", exact: true }).click();
    const reopened = page.getByRole("dialog", { name: "Edit entry" });
    await expect(reopened.getByRole("img", { name: "Saved receipt photo" })).toBeVisible();
  });
});
