import { expect, test, type Page } from "@playwright/test";
import { identitySessionMock } from "./identity-session-mock";

const phone = "13624682341";
const loginPassword = "Test-password-2468";
const newPassword = "Updated-password-2468";

async function mockPasswordAuth(page: Page) {
  let loggedIn = false;
  let passwordEnabled = false;
  let smsRequests = 0;
  let settingsRequests = 0;
  let recoveryRequests = 0;
  let passwordRequests = 0;
  let lastSmsTarget = "";
  const session = identitySessionMock("password-fixture", "password-fixture");
  const profile = {
    id: session.user.id,
    username: session.user.username,
    display_name: "密码测试用户",
    created_at: 1767225600, last_login_date: 1767225600,
    avatar: { type: "custom", gravatar: "", custom: "" },
    cover_url: "", mobile: "", bio: "", bio_html: "", website: "", location: "", about_html: "",
    language: "zh-CN", color_scheme: "light", access_token: "",
    role_id: 1, role_name: "member", rank: 0, status: "available",
    have_password: false, visit_token: "", suspended_until: 0,
  };
  await page.addInitScript(() => {
    localStorage.setItem("rinspace-language-preference-v1", JSON.stringify({ preference: "zh-CN" }));
  });
  await page.route(/^https:\/\/[^/]+\.api\.tcloudbasegateway\.com\/auth\/v1\/verification(?:\/verify)?\?/, async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/verify")) {
      await route.fulfill({ json: { verification_token: "fixture-sms-proof" } });
      return;
    }
    smsRequests++;
    lastSmsTarget = route.request().postDataJSON()?.target;
    await route.fulfill({ json: { verification_id: "fixture-sms", is_user: true, expires_in: 600 } });
  });
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname.replace(/^\/rinspace(?=\/)/, "");
    switch (pathname) {
      case "/api/identity/v1/session":
        await route.fulfill({ json: { ...(loggedIn ? session : { status: "anonymous", csrfToken: "playwright-csrf" }), passwordLoginEnabled: true } });
        return;
      case "/api/identity/v1/password/login":
        passwordRequests++;
        if (route.request().postDataJSON()?.password !== loginPassword) {
          await route.fulfill({ status: 401, json: { code: "password.invalid", sessionAction: "preserve" } });
        } else {
          loggedIn = true;
          await route.fulfill({ json: session });
        }
        return;
      case "/api/identity/v1/password/recovery/exchange":
        recoveryRequests++;
        loggedIn = true;
        await route.fulfill({ json: session });
        return;
      case "/api/user/info":
        await route.fulfill(loggedIn ? { json: profile } : { status: 401, json: {} });
        return;
      case "/api/identity/v1/password":
        await route.fulfill({ json: { enabled: passwordEnabled, phone: "136****2341" } });
        return;
      case "/api/identity/v1/password/challenges":
        settingsRequests++;
        await route.fulfill({ json: { id: "fixture-password-challenge", expiresAt: new Date(Date.now() + 600_000).toISOString(), retryAfter: 60 } });
        return;
      case "/api/identity/v1/password/challenges/fixture-password-challenge/confirm":
        if (route.request().postDataJSON()?.code !== "123456") {
          await route.fulfill({ status: 400, json: { code: "password.code_invalid", sessionAction: "preserve" } });
        } else {
          passwordEnabled = true;
          await route.fulfill({ json: { enabled: true, change: "completed" } });
        }
        return;
      default:
        await route.fulfill({ json: { items: [], list: [], count: 0 } });
    }
  });
  return () => ({ smsRequests, settingsRequests, recoveryRequests, passwordRequests, lastSmsTarget });
}

test("login switches modes without losing the phone or existing SMS challenge", async ({ page }) => {
  const counts = await mockPasswordAuth(page);
  await page.goto("./");
  await page.getByRole("button", { name: "登录 / 注册", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "登录 / 注册" });
  const sms = dialog.getByRole("button", { name: "验证码登录", exact: true });
  const password = dialog.getByRole("button", { name: "密码登录", exact: true });
  await expect(sms).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("手机号", { exact: true }).fill(phone);
  await dialog.getByRole("button", { name: "发送验证码", exact: true }).click();
  await expect(dialog.getByLabel("验证码", { exact: true })).toBeVisible();
  await password.click();
  await expect(dialog.getByLabel("手机号", { exact: true })).toHaveValue(phone);
  const field = dialog.getByLabel("密码", { exact: true });
  await expect(field).toHaveAttribute("autocomplete", "current-password");
  await field.fill("Wrong-example-2468");
  await field.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("手机号或密码有误");
  await sms.click();
  await expect(dialog.getByLabel("验证码", { exact: true })).toBeVisible();
  expect(counts().smsRequests).toBe(1);
  await password.click();
  await expect(field).toHaveValue("");
  await field.fill(loginPassword);
  await field.press("Enter");
  await expect(dialog).not.toBeVisible();
  expect(counts().passwordRequests).toBe(2);
});

test("forgot-password opens the settings form and preserves a new password after a wrong code", async ({ page }) => {
  const counts = await mockPasswordAuth(page);
  await page.goto("./");
  await page.getByRole("button", { name: "登录 / 注册", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "登录 / 注册" });
  await dialog.getByRole("button", { name: "密码登录", exact: true }).click();
  await dialog.getByLabel("手机号", { exact: true }).fill(phone);
  await dialog.getByRole("button", { name: "忘记密码？", exact: true }).click();
  await expect(dialog.getByLabel("手机号", { exact: true })).toHaveValue(phone);
  expect(counts().smsRequests).toBe(0);
  await dialog.getByRole("button", { name: "发送验证码", exact: true }).click();
  await dialog.getByLabel("验证码", { exact: true }).fill("123456");
  await dialog.getByRole("button", { name: "完成登录", exact: true }).click();
  await expect(page).toHaveURL(/\/settings#login-password$/);
  const settings = page.getByRole("region", { name: "登录密码" });
  await expect(settings).toContainText("136****2341");
  const password = settings.getByLabel("新密码", { exact: true });
  await expect(password).toHaveAttribute("autocomplete", "new-password");
  await password.fill(newPassword);
  await settings.getByRole("button", { name: "发送验证码", exact: true }).click();
  await expect(settings.getByRole("status")).toContainText("验证码已发送");
  const code = settings.getByLabel("验证码", { exact: true });
  await code.fill("111111");
  await settings.getByRole("button", { name: "保存密码", exact: true }).click();
  await expect(settings.getByRole("alert")).toContainText("请检查短信验证码");
  await expect(password).toHaveValue(newPassword);
  await code.fill("123456");
  await settings.getByRole("button", { name: "保存密码", exact: true }).click();
  await expect(settings.getByRole("status")).toContainText("密码已设置");
  expect(counts()).toMatchObject({ smsRequests: 1, settingsRequests: 1, recoveryRequests: 1, lastSmsTarget: "USER" });
  await settings.getByRole("link", { name: "返回原页面" }).click();
  await expect(page).not.toHaveURL(/\/settings/);
});
