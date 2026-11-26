import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Node-side access to the private fixture mailbox, never a public HTTP mailbox.
const directory = fileURLToPath(new URL('../../amigo-oculto-api/.browser-test-mail/', import.meta.url));
async function localLink(email: string, fragment: 'acesso' | 'redefinir') {
  let found = '';
  let filePath = '';
  await expect.poll(async () => {
    for (const name of await readdir(directory)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
      try {
        const message = JSON.parse(await readFile(join(directory, name), 'utf8'));
        if (message.to !== email || typeof message.text !== 'string') continue;
        const match = message.text.match(new RegExp(`http://127\\.0\\.0\\.1:5176/#${fragment}=[a-f0-9]{64}`));
        if (match) { found = match[0]; filePath = join(directory, name); return true; }
      } catch { /* Writer may still be finishing its own fixture file. */ }
    }
    return false;
  }, { timeout: 10000, message: 'Waiting for the private, fixture-only mailbox.' }).toBe(true);
  return { url: found, filePath };
}

test('link de e-mail e recuperação completos, sem consumir ao abrir ou criar conta pública', async ({ page }, info) => {
  const email = `browser-mail-${info.project.name}@example.invalid`;
  const oldPassword = 'uma frase ficticia para teste de navegador';
  const newPassword = 'uma frase nova e ficticia para recuperar';
  await page.goto('/');
  await page.getByRole('button', { name: 'Usar link de e-mail', exact: true }).click();
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Preparar link de acesso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Se houver uma conta ativa' })).toBeVisible();
  const { url: link, filePath } = await localLink(email, 'acesso');
  expect([403, 404]).toContain(await page.evaluate(async path => (await fetch(`/@fs${path}`)).status, filePath));
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Seu link está pronto para usar.' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  expect(await page.evaluate(async () => (await fetch('/api/v2/me')).status)).toBe(401);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.reload(); // Code is not persisted in storage or the cleaned URL.
  await expect(page.getByRole('button', { name: 'Entrar com senha' })).toBeVisible();
  await page.goto(link);
  await page.getByRole('button', { name: 'Entrar com este link' }).click();
  await expect(page.getByRole('heading', { name: 'Minhas famílias', exact: true })).toBeVisible();
  await page.goto(link); // A second deliberate use must fail without logging out the valid session.
  await page.getByRole('button', { name: 'Entrar com este link' }).click();
  await expect(page.getByRole('alert')).toContainText('Link inválido, expirado ou já utilizado.');
  expect(await page.evaluate(async () => (await fetch('/api/v2/me')).status)).toBe(200);
  await page.getByRole('button', { name: 'Voltar sem usar o link' }).click();
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await page.getByRole('button', { name: 'Esqueci minha senha' }).click();
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Preparar recuperação' }).click();
  const { url: recovery } = await localLink(email, 'redefinir');
  await page.goto(recovery);
  await page.getByLabel('Nova senha', { exact: true }).fill(newPassword);
  await page.getByLabel('Repita a nova senha').fill(newPassword);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Senha atualizada.' })).toBeVisible();
  expect(await page.evaluate(async () => (await fetch('/api/v2/me')).status)).toBe(401);
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(oldPassword);
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await expect(page.getByRole('alert')).toContainText('E-mail ou senha inválidos.');
  await page.getByLabel('Senha', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await expect(page.getByRole('heading', { name: 'Minhas famílias', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
