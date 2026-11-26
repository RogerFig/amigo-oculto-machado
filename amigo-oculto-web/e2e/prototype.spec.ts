import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function navigate(page: Page, name: string) {
  const destination = page.getByRole('button', { name, exact: true });
  if (!await destination.isVisible()) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await destination.click();
}

test('navegação, cadastro assistido, liberação e revelação no navegador', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: '+ Adicionar pessoa' }).click();
  await expect(page.getByLabel('Nome da pessoa')).toBeFocused();
  await page.getByLabel('Nome da pessoa').fill('Convidado fictício');
  await page.getByLabel('Como vai participar?').selectOption('guest');
  await page.getByRole('button', { name: 'Adicionar à demonstração' }).click();
  await expect(page.getByText('Convidado fictício', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Adicionar pessoa' })).toBeFocused();
  await navigate(page, 'Meu resultado');
  await expect(page.getByText('A surpresa está sendo preparada.')).toBeVisible();
  await navigate(page, 'Organizar a família');
  await page.getByRole('button', { name: 'Simular liberação dos resultados' }).click();
  await page.getByRole('button', { name: 'Confirmar liberação simulada' }).click();
  await navigate(page, 'Meu resultado');
  await page.getByRole('button', { name: 'Revelar meu resultado' }).click();
  await expect(page.getByRole('heading', { name: 'Você tirou Marcos!' })).toBeVisible();
  await page.getByLabel('De quem você está cuidando?').selectOption('bia');
  await page.getByRole('button', { name: 'Revelar resultado de Bia' }).click();
  await expect(page.getByRole('heading', { name: 'Bia tirou Helena!' })).toBeVisible();
  await navigate(page, 'Administração geral');
  await expect(page.getByText('Administrar não é conhecer os segredos.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('painéis e formulário sem violações automáticas WCAG A/AA ou overflow', async ({ page }) => {
  await page.goto('/');
  for (const name of ['Organizar a família', 'Meu resultado', 'Administração geral']) {
    await navigate(page, name);
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await navigate(page, 'Organizar a família');
  await page.getByRole('button', { name: '+ Adicionar pessoa' }).click();
  await page.getByLabel('Como vai participar?').selectOption('dependent');
  const form = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(form.violations).toEqual([]);
});

test('menu colapsado no celular, com Escape e foco acessíveis', async ({ page, isMobile }) => {
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Contextos de demonstração', includeHidden: true });
  if (!isMobile) {
    await expect(navigation).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).not.toBeVisible();
    return;
  }
  await expect(navigation).not.toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const closeButton = page.getByRole('button', { name: 'Fechar menu' });
  await expect(closeButton).toHaveAttribute('aria-expanded', 'true');
  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(accessibility.violations).toEqual([]);
  await page.getByRole('button', { name: 'Meu resultado', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(navigation).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();
  await navigate(page, 'Meu resultado');
  await expect(navigation).not.toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('imagem da família tem prévia local, alternativa sem imagem e remoção', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Personalizar imagem da família', { exact: true }).click();
  await page.getByLabel('Imagem da família', { exact: true }).setInputFiles({
    name: 'familia.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a38sAAAAASUVORK5CYII=', 'base64'),
  });
  await expect(page.getByRole('img', { name: 'Imagem da Família Oliveira' })).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(accessibility.violations).toEqual([]);
  await navigate(page, 'Meu resultado');
  await expect(page.getByRole('img', { name: 'Imagem da Família Oliveira' })).toBeVisible();
  await expect(page.getByText('Personalizar imagem da família', { exact: true })).toHaveCount(0);
  await navigate(page, 'Administração geral');
  await expect(page.getByRole('img', { name: 'Imagem da Família Oliveira' })).toBeVisible();
  await expect(page.getByText('FM', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await navigate(page, 'Organizar a família');
  await page.getByText('Personalizar imagem da família', { exact: true }).click();
  await page.getByRole('button', { name: 'Remover imagem' }).click();
  await expect(page.getByRole('img', { name: 'Imagem da Família Oliveira' })).toHaveCount(0);
  await page.getByLabel('Imagem da família', { exact: true }).setInputFiles({
    name: 'arquivo-falso.png', mimeType: 'image/png', buffer: Buffer.from('not an image'),
  });
  await expect(page.getByRole('alert')).toContainText('Não foi possível abrir essa imagem');
});
