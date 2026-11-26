import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('login, criação administrativa, convite, sessão e organização com API/MySQL reais', async ({ page, browser, isMobile }, info) => {
  const family = `Família conectada ${info.project.name}`;
  const email = `organizer-${info.project.name}@example.invalid`;
  const password = 'uma frase ficticia para teste de navegador';
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bom ter você por aqui.' })).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.getByLabel('E-mail', { exact: true }).fill('browser-admin@example.invalid');
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await expect(page.getByRole('heading', { name: 'Um lugar para cuidar da plataforma.' })).toBeVisible();
  for (const name of ['Administração geral', 'Minhas famílias', 'Administração geral']) {
    const destination = page.getByRole('button', { name, exact: true });
    if (!await destination.isVisible()) await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await destination.click();
    if (name === 'Minhas famílias') await expect(page.getByText('Você ainda não organiza nenhuma família. Se recebeu um convite, abra o link e aceite com a conta correspondente.')).toBeVisible();
  }
  await page.getByLabel('Nome da família').fill(family);
  await page.getByRole('button', { name: 'Criar família', exact: true }).click();
  await expect(page.getByText('Família criada. Agora você pode convidar um organizador.')).toBeVisible();
  await page.getByRole('button', { name: `Convidar organizador para ${family}`, exact: true }).click();
  await expect(page.getByLabel('E-mail do organizador')).toBeFocused();
  await page.getByLabel('E-mail do organizador').fill(email);
  await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
  const link = page.getByLabel('Link privado do convite');
  await expect(link).toBeVisible();
  const invitationUrl = await link.inputValue();
  expect(new URL(invitationUrl).search).toBe('');
  expect(new URL(invitationUrl).hash).toMatch(/^#convite=[a-f0-9]{64}$/);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const invitedContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5176', viewport: page.viewportSize()!, isMobile, hasTouch: isMobile });
  try {
    const invited = await invitedContext.newPage();
    invited.on('pageerror', error => errors.push(error.message));
    await invited.goto(invitationUrl);
    await expect(invited.getByText('Você recebeu um convite de organização.')).toBeVisible();
    expect(new URL(invited.url()).hash).toBe('');
    await invited.getByRole('button', { name: 'Criar conta com convite' }).click();
    await invited.getByLabel('Seu nome').fill(`Organizador ${info.project.name}`);
    await invited.getByLabel('Senha', { exact: true }).fill(password);
    await invited.getByLabel('Repita sua senha').fill(password);
    await invited.getByRole('button', { name: 'Criar acesso e aceitar convite' }).click();
    await expect(invited.getByRole('heading', { name: 'Minhas famílias', exact: true })).toBeVisible();
    await invited.getByLabel('Qual família vamos organizar?').selectOption({ label: family });
    await expect(invited.getByText('Ainda não há eventos nesta família.')).toBeVisible();
    await expect(invited.getByRole('option', { name: 'Família reservada de teste' })).toHaveCount(0);
    await expect(invited.getByRole('button', { name: 'Administração geral', exact: true })).toHaveCount(0);
    expect(await invited.evaluate(async () => (await fetch('/api/v2/admin/families')).status)).toBe(403);
    expect((await new AxeBuilder({ page: invited }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    expect(await invited.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await invited.reload();
    await expect(invited.getByRole('heading', { name: 'Minhas famílias', exact: true })).toBeVisible();
    expect((await invitedContext.cookies()).some(cookie => cookie.name === 'amigo_v2_session' && cookie.httpOnly && cookie.sameSite === 'Lax')).toBe(true);
    expect(await invited.evaluate(() => document.cookie.includes('amigo_v2_session'))).toBe(false);
    await invited.getByRole('button', { name: 'Sair', exact: true }).click();
    await expect(invited.getByRole('button', { name: 'Entrar com senha' })).toBeVisible();
    expect(await invited.evaluate(async () => (await fetch('/api/v2/me')).status)).toBe(401);

    // Reinvite an existing account: it must log in, not reset its password.
    await page.getByRole('button', { name: 'Gerar convite', exact: true }).click();
    await expect(link).toBeVisible();
    await expect(link).not.toHaveValue(invitationUrl);
    await invited.goto(await link.inputValue());
    await expect(invited.getByText('Você recebeu um convite de organização.')).toBeVisible();
    await invited.getByLabel('E-mail', { exact: true }).fill(email);
    await invited.getByLabel('Senha', { exact: true }).fill(password);
    await invited.getByRole('button', { name: 'Entrar com senha' }).click();
    await invited.getByRole('button', { name: 'Aceitar convite', exact: true }).click();
    await expect(invited.getByText('Convite aceito. Família adicionada ao seu espaço de organização.')).toBeVisible();
    await expect(invited.getByRole('option', { name: family, exact: true })).toHaveCount(1);
  } finally { await invitedContext.close(); }
  expect(errors).toEqual([]);
});
