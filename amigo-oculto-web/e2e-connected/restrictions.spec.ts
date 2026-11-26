import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function setup(page: Page, variant: string, name: string) {
  await page.goto('/');
  await page.getByLabel('E-mail', { exact: true }).fill(`browser-management-${variant}@example.invalid`);
  await page.getByLabel('Senha', { exact: true }).fill('uma frase ficticia para teste de navegador');
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await page.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${variant}` });
  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await page.getByLabel('Nome do evento').fill(name);
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  for (const person of ['Ana', 'Beto', 'Clara', 'Daniel', 'Eva pendente', 'Responsável fora do sorteio']) {
    await page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true }).click();
    await page.getByLabel('Nome da pessoa').fill(person);
    if (person.startsWith('Responsável')) await page.getByRole('checkbox', { name: 'Participa do amigo oculto', exact: true }).uncheck();
    else if (!person.endsWith('pendente')) await page.getByLabel('Confirmação de participação').selectOption('confirmed');
    await page.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
    await expect(page.getByText('Pessoa salva neste evento.', { exact: true })).toBeVisible();
  }
}
async function snapshot(page: Page) {
  const familyId = await page.getByLabel('Qual família vamos organizar?').inputValue(), eventId = await page.getByLabel('Qual evento vamos gerenciar?').inputValue();
  return page.evaluate(async ({ familyId, eventId }) => (await fetch(`/api/v2/families/${familyId}/events/${eventId}`)).json(), { familyId, eventId });
}
async function openRules(page: Page) {
  await page.getByRole('button', { name: 'Gerenciar restrições', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Restrições de sorteio', exact: true })).toBeFocused();
}
async function custom(page: Page, from: string, to: string, reciprocal = false) {
  await page.getByLabel('Quem não pode tirar?', { exact: true }).selectOption({ label: from });
  await page.getByLabel('Quem essa pessoa não pode tirar?', { exact: true }).selectOption({ label: to });
  if (reciprocal) await page.getByRole('checkbox', { name: 'Aplicar também no sentido inverso', exact: true }).check();
  await page.getByRole('button', { name: 'Revisar alteração', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Revise antes de salvar', exact: true })).toBeFocused();
}
async function save(page: Page) {
  await page.getByRole('button', { name: 'Salvar regras revisadas', exact: true }).click();
  await expect(page.getByText('Restrições salvas somente neste evento. Nenhum sorteio foi realizado.', { exact: true })).toBeVisible();
}

test('restrições direcionais/recíprocas e modelos exigem prévia, revisão e alerta explícito', async ({ page }, info) => {
  const name = `Restrições ${info.project.name}`, errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await setup(page, info.project.name, name);
  await openRules(page);
  await expect(page.getByLabel('Quem não pode tirar?', { exact: true }).getByRole('option', { name: 'Responsável fora do sorteio', exact: true })).toHaveCount(0);
  const before = await snapshot(page);
  await custom(page, 'Ana', 'Beto');
  await expect(page.getByRole('region', { name: 'Regras propostas' })).toContainText('Adicionar: Ana não pode tirar Beto');
  expect((await snapshot(page)).restrictions).toEqual([]);
  expect((await snapshot(page)).event.version).toBe(before.event.version);
  await save(page);
  await openRules(page);
  await expect(page.locator('.restriction-list')).toContainText('Ana não pode tirar Beto');
  await expect(page.locator('.restriction-list')).not.toContainText('Beto não pode tirar Ana');
  await page.getByLabel('Como preparar as regras?').selectOption('couple');
  await page.getByRole('checkbox', { name: 'Ana', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Beto', exact: true }).check();
  await page.getByRole('button', { name: 'Revisar alteração', exact: true }).click();
  await expect(page.locator('.restriction-review')).toContainText('1 regras a adicionar');
  await expect(page.locator('.restriction-review')).toContainText('1 sem alteração');
  await page.getByRole('button', { name: 'Voltar à edição das regras', exact: true }).click();
  expect((await snapshot(page)).restrictions).toHaveLength(1);
  await page.getByRole('button', { name: 'Revisar alteração', exact: true }).click();
  await save(page);
  expect((await snapshot(page)).restrictions).toHaveLength(2);
  await openRules(page);
  await page.getByLabel('Como preparar as regras?').selectOption('household');
  for (const person of ['Ana', 'Beto', 'Clara', 'Daniel']) await page.getByRole('checkbox', { name: person, exact: true }).check();
  await page.getByRole('button', { name: 'Revisar alteração', exact: true }).click();
  await expect(page.locator('.restriction-review')).toContainText('10 regras a adicionar');
  await expect(page.locator('.restriction-review')).toContainText('impedem uma atribuição completa');
  await expect(page.getByRole('button', { name: 'Salvar regras revisadas', exact: true })).toBeDisabled();
  expect((await snapshot(page)).restrictions).toHaveLength(2);
  await page.getByRole('checkbox', { name: 'Entendo que esta configuração impede o sorteio', exact: false }).check();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await save(page);
  expect((await snapshot(page)).restrictions).toHaveLength(12);
  expect((await snapshot(page)).validation).toMatchObject({ status: 'impossible', confirmedCount: 4, pendingCount: 1 });
  await openRules(page);
  await page.getByLabel('Buscar pessoa nas regras salvas').fill('Ana');
  await page.getByRole('button', { name: 'Revisar remoção: Ana não pode tirar Beto', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Remover também a regra inversa', exact: true }).check();
  await page.getByRole('button', { name: 'Revisar alteração', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Regras propostas' })).toContainText('Remover: Ana não pode tirar Beto');
  await expect(page.getByRole('region', { name: 'Regras propostas' })).toContainText('Remover: Beto não pode tirar Ana');
  await page.getByRole('checkbox', { name: 'Entendo que esta configuração impede o sorteio', exact: false }).check();
  await save(page);
  const persisted = await snapshot(page);
  expect(persisted.restrictions).toHaveLength(10);
  expect(persisted.event.state).toBe('draft');
  expect(persisted).not.toHaveProperty('pairs');
  await page.reload();
  await page.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${info.project.name}` });
  const option = page.getByLabel('Qual evento vamos gerenciar?').getByRole('option').filter({ hasText: name });
  await page.getByLabel('Qual evento vamos gerenciar?').selectOption((await option.getAttribute('value'))!);
  await openRules(page);
  await expect(page.locator('.restriction-list')).not.toContainText('Ana não pode tirar Beto');
  await expect(page.locator('.restriction-list')).not.toContainText('Beto não pode tirar Ana');
  expect(errors).toEqual([]);
});

test('prévia obsoleta e resposta perdida não sobrescrevem regras nem repetem aplicação', async ({ page }, info) => {
  const name = `Concorrência regras ${info.project.name}`;
  await setup(page, info.project.name, name);
  await openRules(page); await custom(page, 'Ana', 'Beto');
  const second = await page.context().newPage();
  try {
    await second.goto('/');
    await second.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${info.project.name}` });
    const option = second.getByLabel('Qual evento vamos gerenciar?').getByRole('option').filter({ hasText: name });
    await second.getByLabel('Qual evento vamos gerenciar?').selectOption((await option.getAttribute('value'))!);
    await second.getByRole('button', { name: 'Editar Clara', exact: true }).click();
    await second.getByLabel('Confirmação de participação').selectOption('pending');
    await second.getByRole('button', { name: 'Salvar pessoa', exact: true }).click();
    await expect(second.getByText('Pessoa salva neste evento.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Salvar regras revisadas', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('mudou em outra aba');
    await expect(page.getByRole('button', { name: 'Gerenciar restrições', exact: true })).toBeDisabled();
    await expect(page.getByText('Verificação desatualizada.', { exact: false })).toBeVisible();
    expect((await snapshot(page)).restrictions).toEqual([]);
    await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
    await openRules(page); await custom(page, 'Ana', 'Beto');
    const pattern = '**/restrictions/apply';
    await page.route(pattern, async route => { const response = await route.fetch(); expect(response.status()).toBe(204); await route.abort('failed'); });
    await page.getByRole('button', { name: 'Salvar regras revisadas', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível confirmar a operação');
    await page.unroute(pattern);
    await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
    await openRules(page);
    await expect(page.locator('.restriction-list')).toContainText('Ana não pode tirar Beto');
    expect((await snapshot(page)).restrictions).toHaveLength(1);
  } finally { await second.close(); }
});
