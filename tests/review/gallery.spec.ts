import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { reviewSteps } from '../../src/learning/review-model';

const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const filename = (index: number, state = 'initial') => `${String(index + 1).padStart(3, '0')}-${state}.png`;

test.afterAll(async ({}, info) => {
  const directory = `artifacts/review/${info.project.name}`;
  await mkdir(directory, { recursive: true });
  const base = process.env.REVIEW_BASE_URL ?? 'http://localhost:5173';
  await writeFile(`${directory}/index.html`, `<!doctype html><meta charset="utf-8"><title>Curriculum contact sheet</title><style>body{font:14px system-ui;margin:32px;background:#eee;color:#222}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:24px}figure{margin:0}img{width:100%;border:1px solid #aaa}a{color:inherit}small{display:block;margin:8px 0}</style><h1>${escape(info.project.name)} · ${reviewSteps.length} steps</h1><p>Initial states only in this sheet. Feedback and hardware screenshots are saved beside them where applicable. Missing images indicate failed or unrun captures; see the test report.</p><main>${reviewSteps.map((item, index) => `<figure><a href="${escape(base)}/#/review/${escape(item.key)}"><img loading="lazy" src="${filename(index)}" alt="${escape(item.step.title)}"><small>${escape(item.unit.title)} / ${escape(item.lesson.title)} / ${escape(item.step.kind)}</small><strong>${escape(item.step.title)}</strong></a></figure>`).join('')}</main>`);
});

for (const [index, item] of reviewSteps.entries()) {
  test(`${item.key}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`/#/review/${item.key}`);
    if (info.project.name.endsWith('light')) await page.getByRole('button', { name: 'Switch to light', exact: true }).click();
    const preview = page.locator('[data-review-step]');
    await expect(preview).toHaveAttribute('data-review-step', item.key);
    await expect(preview.getByText(item.step.title, { exact: true }).first()).toBeVisible();
    await expect(preview.getByText('Preparing your workspace', { exact: false })).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const directory = `artifacts/review/${info.project.name}`;
    await mkdir(directory, { recursive: true });
    await preview.screenshot({ path: `${directory}/${filename(index)}`, animations: 'disabled' });
    if (item.step.kind === 'predict') {
      const step = item.step;
      const wrong = step.options.find(option => option.id !== step.answerId);
      if (wrong) {
        await preview.getByRole('radio', { name: wrong.label, exact: true }).check({ force: true });
        await expect(preview.getByRole('status')).toContainText('Not quite');
        await preview.screenshot({ path: `${directory}/${filename(index, 'incorrect')}`, animations: 'disabled' });
      }
      const correct = step.options.find(option => option.id === step.answerId)!;
      await preview.getByRole('radio', { name: correct.label, exact: true }).check({ force: true });
      await expect(preview.getByRole('status')).toContainText('Correct');
      await preview.screenshot({ path: `${directory}/${filename(index, 'correct')}`, animations: 'disabled' });
    }
    if ('hardware' in item.step && item.step.hardware && await preview.getByRole('tab', { name: 'Hardware', exact: true }).count()) {
      await preview.getByRole('tab', { name: 'Hardware', exact: true }).click();
      await preview.screenshot({ path: `${directory}/${filename(index, 'hardware')}`, animations: 'disabled' });
    }
    expect(errors, 'Uncaught browser errors').toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page must not overflow horizontally').toBe(true);
    const protectedKeys = await page.evaluate(() => Object.keys(localStorage).filter(key => /learning:arduino|project-files:|streak:|sync|daily-challenge/.test(key)));
    expect(protectedKeys, 'QA must not create learner data').toEqual([]);
  });
}
