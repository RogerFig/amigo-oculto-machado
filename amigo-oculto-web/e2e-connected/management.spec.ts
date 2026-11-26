import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const personName = (page: Page, name: string) => page.getByText(name, { exact: true }).and(page.locator('.management-people strong'));

async function login(page: Page, variant: string) {
  await page.goto('/');
  await page.getByLabel('E-mail', { exact: true }).fill(`browser-management-${variant}@example.invalid`);
  await page.getByLabel('Senha', { exact: true }).fill('uma frase ficticia para teste de navegador');
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await page.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${variant}` });
  await expect(page.getByRole('button', { name: 'Novo evento', exact: true })).toBeVisible();
}
async function selectEvent(page: Page, name: string) {
  const option = page.getByLabel('Qual evento vamos gerenciar?').getByRole('option').filter({ hasText: name });
  await page.getByLabel('Qual evento vamos gerenciar?').selectOption((await option.getAttribute('value'))!);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}
async function createEvent(page: Page, name: string) {
  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await expect(page.getByLabel('Nome do evento')).toBeFocused();
  await page.getByLabel('Nome do evento').fill(name);
  await page.getByLabel('Data e horário da troca (opcional)').fill('2090-12-24T20:00');
  await page.getByLabel('Prazo de confirmação (opcional)').fill('2090-12-20T23:00');
  await page.getByLabel('Valor mínimo (opcional)').fill('50,00');
  await page.getByLabel('Valor máximo (opcional)').fill('150,00');
  await page.getByLabel('Instruções do encontro (opcional)').fill('Encontro fictício, sem sorteio nesta etapa.');
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}
async function addPerson(page: Page, name: string, responsibleOnly = false, saved = false) {
  await page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true }).click();
  await page.getByLabel('Nome da pessoa').fill(name);
  if (responsibleOnly) await page.getByRole('checkbox', { name: 'Participa do amigo oculto', exact: true }).uncheck();
  if (saved) await page.getByRole('checkbox', { name: 'Manter na lista da família para outros eventos' }).check();
  await page.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
  await expect(page.getByText('Pessoa salva neste evento.', { exact: true })).toBeVisible();
}

test('eventos, cadastro assistido, responsáveis, prazos e reutilização sem misturar edições', async ({ page }, info) => {
  const variant = info.project.name, name = `Natal da gestão ${variant}`;
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await login(page, variant);
  await createEvent(page, name);
  await addPerson(page, 'Responsável Ana', true, true);
  await expect(page.getByText('Somente responsável, não participa do sorteio', { exact: true })).toBeVisible();
  await addPerson(page, 'Responsável Beto');
  await page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true }).click();
  await page.getByLabel('Nome da pessoa').fill('Dependente Clara');
  await page.getByLabel('E-mail de contato (opcional)').fill('shared@example.invalid');
  await page.getByLabel('Tipo de cadastro').selectOption('dependent');
  await expect(page.getByRole('button', { name: 'Adicionar pessoa', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Responsável Ana', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Responsável Beto', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Permitir também acesso próprio do dependente' }).check();
  await page.getByLabel('Confirmação de participação').selectOption('confirmed');
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
  await expect(page.getByText('Responsáveis: Responsável Ana, Responsável Beto', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Editar Dependente Clara', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Responsável Ana', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Salvar pessoa', exact: true }).click();
  await expect(page.getByText('Responsáveis: Responsável Beto', { exact: true })).toBeVisible();
  await expect(page.getByText('Acesso próprio do dependente: permitido quando disponível', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remover Responsável Beto', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar remoção', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Reatribua');
  await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Atualizar evento e pessoas' }).click();
  await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Editar configurações do evento', exact: true }).click();
  await expect(page.getByLabel('Data e horário da troca (opcional)')).toHaveValue('2090-12-24T20:00');
  await page.getByLabel('Situação das inscrições').selectOption('registration_closed');
  await page.getByRole('button', { name: 'Salvar evento', exact: true }).click();
  await expect(page.getByText('Configurações do evento salvas.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Editar configurações do evento', exact: true }).click();
  await page.getByLabel('Situação das inscrições').selectOption('registration_open');
  await page.getByRole('button', { name: 'Salvar evento', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toBeVisible();
  await createEvent(page, `Outro encontro ${variant}`);
  await expect(page.getByText('Ninguém cadastrado neste evento.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true }).click();
  const saved = page.getByLabel('De onde vem este cadastro?').getByRole('option', { name: 'Responsável Ana — lista da família' });
  await page.getByLabel('De onde vem este cadastro?').selectOption((await saved.getAttribute('value'))!);
  await expect(page.getByLabel('Nome da pessoa')).toHaveValue('Responsável Ana');
  await page.getByLabel('Nome da pessoa').fill('Ana somente nesta edição');
  await page.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
  await expect(page.getByText('Pessoa salva neste evento.', { exact: true })).toBeVisible();
  await selectEvent(page, name);
  await expect(personName(page, 'Responsável Ana')).toBeVisible();
  await expect(personName(page, 'Ana somente nesta edição')).toHaveCount(0);
  await page.getByLabel('Buscar pessoas neste evento').fill('Clara');
  await expect(personName(page, 'Dependente Clara')).toBeVisible();
  await expect(personName(page, 'Responsável Ana')).toHaveCount(0);
  await page.getByLabel('Buscar pessoas neste evento').fill('');
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await page.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${variant}` });
  await selectEvent(page, name);
  await expect(page.getByText('Responsáveis: Responsável Beto', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('conflito entre abas e resposta perdida exigem reconciliação, sem cadastro repetido', async ({ page }, info) => {
  const variant = info.project.name, name = `Conflitos ${variant}`;
  await login(page, variant); await createEvent(page, name);
  const second = await page.context().newPage();
  try {
    await second.goto('/');
    await second.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${variant}` });
    await selectEvent(second, name);
    await page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true }).click();
    await page.getByLabel('Nome da pessoa').fill('Cadastro desatualizado');
    await addPerson(second, 'Cadastro da outra aba');
    await page.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('mudou em outra aba');
    await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Atualizar evento e pessoas' }).click();
    await expect(personName(page, 'Cadastro da outra aba')).toBeVisible();
    await expect(personName(page, 'Cadastro desatualizado')).toHaveCount(0);
    const pattern = '**/api/v2/families/*/events/*/people';
    await page.route(pattern, async route => { if (route.request().method() !== 'POST') return route.continue(); const response = await route.fetch(); expect(response.status()).toBe(201); await route.abort('failed'); });
    await page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true }).click();
    await page.getByLabel('Nome da pessoa').fill('Salvo antes da falha de rede');
    await page.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível confirmar a operação');
    await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toBeDisabled();
    await page.unroute(pattern);
    await page.getByRole('button', { name: 'Atualizar evento e pessoas' }).click();
    await expect(personName(page, 'Salvo antes da falha de rede')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toBeEnabled();
  } finally { await second.close(); }
});
