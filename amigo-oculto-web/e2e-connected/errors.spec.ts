import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/auth/options', route => route.fulfill({ json: { password: true, emailLink: false, passwordRecovery: false, google: false, mailDelivery: 'disabled' } }));
});

test('falha de lista não vira lista vazia, permite nova tentativa e lida com sessão encerrada', async ({ page }) => {
  let active = true, failList = true;
  await page.route('**/api/v2/me', route => route.fulfill({ status: active ? 200 : 401, json: active ? { user: { id: 'fixture', displayName: 'Pessoa fictícia' }, roles: { platformAdmin: true }, csrfToken: 'a'.repeat(64) } : { message: 'Sessão terminada.' } }));
  await page.route('**/api/v2/admin/families', route => route.fulfill({ status: active ? failList ? 500 : 200 : 401, json: active ? failList ? { message: 'Falha de consulta fictícia.' } : { families: [] } : { message: 'Sessão terminada.' } }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Falha de consulta fictícia.');
  await expect(page.getByText('Nenhuma família cadastrada. Comece criando a primeira acima.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Criar família', exact: true })).toBeDisabled();
  failList = false;
  await page.getByRole('button', { name: 'Atualizar famílias' }).click();
  await expect(page.getByText('Nenhuma família cadastrada. Comece criando a primeira acima.')).toBeVisible();
  active = false;
  await page.getByRole('button', { name: 'Atualizar famílias' }).click();
  await expect(page.getByRole('button', { name: 'Entrar com senha' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Sua sessão terminou.');
});

test('convite inválido sai do endereço, login falho não navega nem abre cadastro livre', async ({ page }) => {
  await page.route('**/api/v2/me', route => route.fulfill({ status: 401, json: { message: 'Sem sessão.' } }));
  await page.route('**/auth/login', route => route.fulfill({ status: 401, json: { message: 'E-mail ou senha inválidos.' } }));
  await page.goto('/#convite=invalido');
  await expect(page.getByRole('alert')).toContainText('O link de convite está incompleto ou inválido.');
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.getByRole('button', { name: 'Criar conta com convite' })).toHaveCount(0);
  await page.getByLabel('E-mail', { exact: true }).fill('nobody@example.invalid');
  await page.getByLabel('Senha', { exact: true }).fill('uma frase ficticia qualquer');
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await expect(page.getByRole('alert')).toContainText('E-mail ou senha inválidos.');
  await expect(page.getByRole('heading', { name: 'Bom ter você por aqui.' })).toBeVisible();
  await expect(page.getByLabel('E-mail', { exact: true })).toHaveValue('nobody@example.invalid');
});

test('falha ao criar preserva formulário e exige consulta antes de nova tentativa', async ({ page }) => {
  await page.route('**/api/v2/me', route => route.fulfill({ json: { user: { id: 'fixture', displayName: 'Pessoa fictícia' }, roles: { platformAdmin: true }, csrfToken: 'a'.repeat(64) } }));
  await page.route('**/api/v2/admin/families', route => route.fulfill(route.request().method() === 'POST'
    ? { status: 500, json: { message: 'Falha fictícia de gravação.' } } : { json: { families: [] } }));
  await page.goto('/');
  await page.getByLabel('Nome da família').fill('Nome que não deve ser perdido');
  await page.getByRole('button', { name: 'Criar família', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Falha fictícia de gravação.');
  await expect(page.getByLabel('Nome da família')).toHaveValue('Nome que não deve ser perdido');
  await expect(page.getByRole('button', { name: 'Criar família', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Atualizar famílias' }).click();
  await expect(page.getByRole('button', { name: 'Criar família', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Nome da família')).toHaveValue('Nome que não deve ser perdido');
});

test('evento com erro preserva formulário, exige reconciliação e limpa contexto ao perder sessão', async ({ page }) => {
  const family = '11111111-1111-4111-8111-111111111111', event = '22222222-2222-4222-8222-222222222222';
  let createStatus = 400;
  await page.route('**/api/v2/me', route => route.fulfill({ json: { user: { id: 'fixture', displayName: 'Organizador fictício' }, roles: { platformAdmin: false }, csrfToken: 'a'.repeat(64) } }));
  await page.route('**/api/v2/my/families', route => route.fulfill({ json: { families: [{ id: family, name: 'Família fictícia', status: 'active', hasImage: false }] } }));
  await page.route(`**/api/v2/families/${family}/events`, route => route.fulfill(route.request().method() === 'POST'
    ? { status: createStatus, json: createStatus === 201 ? { event: { id: event } } : { message: 'Falha fictícia ao criar evento.' } }
    : { json: { events: [] } }));
  await page.route(`**/api/v2/families/${family}/events/${event}`, route => route.fulfill({ status: 401, json: { message: 'Sessão terminada.' } }));
  await page.route(`**/api/v2/families/${family}/people`, route => route.fulfill({ json: { people: [] } }));
  await page.goto('/');
  await page.getByLabel('Qual família vamos organizar?').selectOption(family);
  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await page.getByLabel('Nome do evento').fill('Formulário que precisa ser preservado');
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Falha fictícia');
  await expect(page.getByLabel('Nome do evento')).toHaveValue('Formulário que precisa ser preservado');
  await expect(page.getByRole('button', { name: 'Criar evento', exact: true })).toBeEnabled();
  createStatus = 500;
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Criar evento', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Tentar carregar eventos novamente' }).click();
  await expect(page.getByRole('button', { name: 'Criar evento', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Nome do evento')).toHaveValue('Formulário que precisa ser preservado');
  createStatus = 201;
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Entrar com senha', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Sua sessão terminou');
  await expect(page.getByLabel('Qual família vamos organizar?')).toHaveCount(0);
});
