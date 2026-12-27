import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
});

test('feedback stays on the planner and retries the same private payload until saved', async ({ page }) => {
  const submissions: unknown[] = [];
  let acknowledgeSave: () => void = () => {};
  const canConfirmSave = new Promise<void>(resolve => { acknowledgeSave = resolve; });
  await page.route('**/api/feedback', async route => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers()).not.toHaveProperty('referer');
    submissions.push(request.postDataJSON());
    if (submissions.length === 1) {
      await route.fulfill({ status: 503 });
    } else {
      await canConfirmSave;
      await route.fulfill({ status: 204 });
    }
  });

  await page.goto('/retirementplanner?synthetic-plan=never-send#private-fragment');
  const trigger = page.getByRole('button', { name: 'Have questions or feedback?' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('form', { name: 'Send feedback' });
  const message = form.getByRole('textbox', { name: 'Message (required)' });
  const email = form.getByRole('textbox', { name: 'Email for a reply (optional)' });
  await expect(message).toBeFocused();
  await expect(message).toHaveAttribute('required', '');
  await expect(email).not.toHaveAttribute('required');
  await page.keyboard.press('Tab');
  await expect(email).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form.getByRole('button', { name: 'Send feedback' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(message).toBeFocused();
  await expect(message).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#feedback-error')).toHaveText('Enter a message of up to 2,000 characters.');

  await message.fill('Synthetic feedback only');
  await email.fill('reply@example.test');
  await form.getByRole('button', { name: 'Send feedback' }).click();
  await expect(page.locator('#feedback-error')).toContainText('Please retry.');
  await expect(message).toHaveValue('Synthetic feedback only');
  await expect(email).toHaveValue('reply@example.test');
  const retry = form.getByRole('button', { name: 'Retry sending' });
  await retry.press('Enter');
  await expect(retry).toBeFocused();
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await expect(message).toHaveValue('Synthetic feedback only');
  await expect(page.getByRole('contentinfo').getByRole('status')).toHaveText('Sending your feedback…');
  await retry.press('Enter');
  acknowledgeSave();

  await expect(page.getByRole('contentinfo').getByRole('status')).toHaveText('Your feedback was saved. Thank you.');
  await expect(message).toHaveValue('');
  await expect(email).toHaveValue('');
  expect(submissions).toEqual([{
    submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    message: 'Synthetic feedback only',
    replyEmail: 'reply@example.test',
  }, submissions[0]]);
  await expect(page).toHaveURL(/\/retirementplanner/);
  await trigger.press('Enter');
  await expect(trigger).toBeFocused();
  await expect(form).toBeHidden();
});

test('Korean feedback fits on a narrow phone and can be sent without an email', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route('**/api/feedback', async route => {
    expect(route.request().postDataJSON()).toEqual({
      submissionId: expect.any(String),
      message: '연습용 의견',
    });
    await route.fulfill({ status: 204 });
  });

  await page.goto('/kr/retirementplanner');
  await page.getByRole('button', { name: '질문이나 피드백이 있으신가요?' }).click();
  const form = page.getByRole('form', { name: '의견 보내기' });
  const message = form.getByRole('textbox', { name: '메시지 (필수)' });
  const email = form.getByRole('textbox', { name: '답변을 받을 이메일 (선택)' });
  const send = form.getByRole('button', { name: '의견 보내기' });
  for (const control of [form, message, email, send]) {
    const bounds = await control.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  }
  await expect(message).toBeFocused();
  await message.fill('연습용 의견');
  await email.fill('invalid');
  await send.click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await email.clear();
  await send.click();
  await expect(page.getByRole('contentinfo').getByRole('status')).toHaveText('의견이 저장되었습니다. 감사합니다.');
});
