import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function choose(page: Page, account: string) {
  await expect(page.getByRole('heading', { name: 'Simulador local de Google OAuth' })).toBeVisible();
  await page.getByLabel('Identidade fictícia').selectOption(account);
  await page.getByRole('button', { name: 'Autorizar conta fictícia' }).click();
}

test('e-mail coincidente não une contas; vínculo explícito e login posterior funcionam', async ({ page }, info) => {
  const variant = info.project.name;
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar com Google', exact: true }).click();
  await choose(page, `existing-${variant}`);
  await expect(page.getByRole('alert')).toContainText('Não unimos contas automaticamente por e-mail.');
  await page.getByLabel('E-mail', { exact: true }).fill(`browser-google-${variant}@example.invalid`);
  await page.getByLabel('Senha', { exact: true }).fill('uma frase ficticia para teste de navegador');
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await page.getByRole('button', { name: 'Conectar Google à minha conta' }).click();
  await choose(page, `existing-${variant}`);
  await expect(page.getByText('Google conectado à sua conta.', { exact: true })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await page.getByRole('button', { name: 'Entrar com Google', exact: true }).click();
  await choose(page, `existing-${variant}`);
  await expect(page.getByRole('heading', { name: 'Minhas famílias', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Administração geral', exact: true })).toHaveCount(0);
  expect(await page.evaluate(async () => (await fetch('/api/v2/admin/families')).status)).toBe(403);
});

test('novo acesso Google exige convite e concede somente organização da família convidada', async ({ page, browser, isMobile }, info) => {
  const variant = info.project.name, family = `Família OAuth convidada ${variant}`;
  await page.goto('/');
  await page.getByLabel('E-mail', { exact: true }).fill('browser-admin@example.invalid');
  await page.getByLabel('Senha', { exact: true }).fill('uma frase ficticia para teste de navegador');
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await page.getByLabel('Nome da família').fill(family);
  await page.getByRole('button', { name: 'Criar família', exact: true }).click();
  await page.getByRole('button', { name: `Convidar organizador para ${family}`, exact: true }).click();
  await page.getByLabel('E-mail do organizador').fill(`browser-google-new-${variant}@example.invalid`);
  await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
  const link = page.getByLabel('Link privado do convite'); await expect(link).toBeVisible();
  const context = await browser.newContext({ viewport: page.viewportSize()!, isMobile, hasTouch: isMobile });
  try {
    const invited = await context.newPage();
    await invited.goto(await link.inputValue());
    await invited.getByRole('button', { name: 'Aceitar convite com Google' }).click();
    await choose(invited, `new-${variant}`);
    await expect(invited.getByRole('heading', { name: 'Minhas famílias', exact: true })).toBeVisible();
    await invited.getByLabel('Qual família vamos organizar?').selectOption({ label: family });
    await expect(invited.getByText('Ainda não há eventos nesta família.')).toBeVisible();
    await expect(invited.getByRole('option', { name: 'Família reservada de teste' })).toHaveCount(0);
    await expect(invited.getByRole('button', { name: 'Administração geral', exact: true })).toHaveCount(0);
    expect(await invited.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const cookies = await context.cookies();
    expect(cookies.some(cookie => cookie.name === 'amigo_v2_google_flow' && cookie.value)).toBe(false);
    expect(cookies.some(cookie => cookie.name === 'amigo_v2_session' && cookie.httpOnly)).toBe(true);
  } finally { await context.close(); }
});
