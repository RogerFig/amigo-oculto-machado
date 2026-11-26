import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function setup(page: Page, variant: string, name: string, pending = true) {
  await page.goto('/');
  await page.getByLabel('E-mail', { exact: true }).fill(`browser-management-${variant}@example.invalid`);
  await page.getByLabel('Senha', { exact: true }).fill('uma frase ficticia para teste de navegador');
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await page.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${variant}` });
  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await page.getByLabel('Nome do evento').fill(name);
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  for (const person of ['Ana fictícia', 'Beto fictício', 'Clara fictícia', 'Daniel fictício', 'Pessoa que recusou', 'Responsável fora do sorteio', ...(pending ? ['Pendente fictícia'] : [])]) {
    await page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true }).click();
    await page.getByLabel('Nome da pessoa').fill(person);
    if (person.startsWith('Responsável')) await page.getByRole('checkbox', { name: 'Participa do amigo oculto', exact: true }).uncheck();
    else if (!person.startsWith('Pendente')) await page.getByLabel('Confirmação de participação').selectOption(person === 'Pessoa que recusou' ? 'declined' : 'confirmed');
    await page.getByRole('button', { name: 'Adicionar pessoa', exact: true }).click();
    await expect(page.getByText('Pessoa salva neste evento.', { exact: true })).toBeVisible();
  }
}
async function setState(page: Page, state: string) {
  await page.getByRole('button', { name: 'Editar configurações do evento', exact: true }).click();
  await page.getByLabel('Situação das inscrições').selectOption(state);
  await page.getByRole('button', { name: 'Salvar evento', exact: true }).click();
  await expect(page.getByText('Configurações do evento salvas.', { exact: true })).toBeVisible();
}
async function prepare(page: Page) {
  await page.getByRole('button', { name: 'Preparar sorteio real', exact: true }).click();
  await page.getByRole('button', { name: 'Revisar sorteio', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Confira quem entra no sorteio', exact: true })).toBeFocused();
}
async function confirm(page: Page) {
  await page.getByRole('checkbox', { name: 'Conferi participantes, exclusões e restrições', exact: false }).check();
  await page.getByLabel('Digite SORTEAR para confirmar').fill('SORTEAR');
}
async function selectEvent(page: Page, variant: string, name: string) {
  await page.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${variant}` });
  const option = page.getByLabel('Qual evento vamos gerenciar?').getByRole('option').filter({ hasText: name });
  await page.getByLabel('Qual evento vamos gerenciar?').selectOption((await option.getAttribute('value'))!);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}
async function eventPath(page: Page) {
  return `/api/v2/families/${await page.getByLabel('Qual família vamos organizar?').inputValue()}/events/${await page.getByLabel('Qual evento vamos gerenciar?').inputValue()}`;
}
async function snapshot(page: Page) {
  return page.evaluate(async path => (await fetch(path)).json(), await eventPath(page));
}

test('sorteio real exige revisão/inscrições encerradas/sem pendentes e não revela pares', async ({ page }, info) => {
  const name = `Sorteio completo ${info.project.name}`, errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await setup(page, info.project.name, name);
  await prepare(page);
  await expect(page.getByText('Encerre as inscrições antes de sortear. Você pode fazer isso aqui, no painel do sorteio.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Encerrar inscrições', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar encerramento', exact: true }).click();
  await expect(page.getByText('Inscrições encerradas. Revisão atualizada; nenhum sorteio foi realizado.', { exact: true })).toBeVisible();
  await expect(page.getByText('Resolva todas as participações pendentes:', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Voltar ao evento', exact: true }).click();
  await setState(page, 'registration_open');
  await page.getByRole('button', { name: 'Editar Pendente fictícia', exact: true }).click();
  await page.getByLabel('Confirmação de participação').selectOption('declined');
  await page.getByRole('button', { name: 'Salvar pessoa', exact: true }).click();
  await expect(page.getByText('Pessoa salva neste evento.', { exact: true })).toBeVisible();
  await setState(page, 'registration_closed');
  await prepare(page);
  const roster = page.getByRole('region', { name: 'Participações revisadas para sorteio' });
  await expect(roster).toContainText('Confirmados que entram (4)');
  await expect(roster).toContainText('Recusados que ficam de fora (2)');
  await expect(roster).toContainText('Pessoas fora do sorteio (1)');
  await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toBeDisabled();
  await expect(page.getByText('A liberação e os acessos individuais são ações separadas, após o sorteio.', { exact: false })).toBeVisible();
  await page.getByLabel('Digite SORTEAR para confirmar').fill('sortear');
  await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toBeDisabled();
  await confirm(page);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  const response = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/draw') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Realizar sorteio real', exact: true }).click();
  const body = await (await response).json();
  expect(Object.keys(body)).toEqual(['drawing']);
  expect(body.drawing).toMatchObject({ participantCount: 4, declinedCount: 2, resultsReleased: false });
  expect(Object.keys(body.drawing).sort()).toEqual(['id', 'sourceVersion', 'participantCount', 'ruleCount', 'declinedCount', 'createdAt', 'resultsReleased'].sort());
  await expect(page.getByRole('heading', { name: 'Sorteio realizado · resultados não liberados', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preparar sorteio real', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Adicionar pessoa ao evento', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editar configurações do evento', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Liberar resultados|Refazer sorteio|Ver pares/ })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload(); await selectEvent(page, info.project.name, name);
  await expect(page.getByRole('heading', { name: 'Sorteio realizado · resultados não liberados', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('atalho encerra inscrições no painel, com cancelamento e nova revisão sem sortear', async ({ page }, info) => {
  const name = `Atalho de encerramento ${info.project.name}`;
  await setup(page, info.project.name, name, false);
  const path = await eventPath(page), before = await snapshot(page);
  let updates = 0, draws = 0;
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const pathname = new URL(request.url()).pathname;
    if (pathname === path) updates++;
    if (pathname === path + '/draw') draws++;
  });
  await page.getByRole('button', { name: 'Preparar sorteio real', exact: true }).click();
  await page.getByRole('button', { name: 'Encerrar inscrições', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirmar encerramento', exact: true })).toBeFocused();
  await expect(page.getByText('Encerrar inscrições de ' + name + '?', { exact: false })).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Cancelar encerramento', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Encerrar inscrições', exact: true })).toBeFocused();
  expect(updates).toBe(0); expect((await snapshot(page)).event.version).toBe(before.event.version);
  await page.getByRole('button', { name: 'Encerrar inscrições', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar encerramento', exact: true }).click();
  await expect(page.getByText('Inscrições encerradas. Revisão atualizada; nenhum sorteio foi realizado.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Confira quem entra no sorteio', exact: true })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Preparar sorteio de ' + name, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Encerrar inscrições', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Digite SORTEAR para confirmar')).toHaveValue('');
  const after = await snapshot(page);
  expect(updates).toBe(1); expect(draws).toBe(0); expect(after.drawing).toBeNull();
  expect(after.event.state).toBe('registration_closed'); expect(after.event.version).toBe(before.event.version + 1);
  for (const key of ['name', 'timezone', 'exchangeAt', 'confirmationDeadline', 'currency', 'giftMin', 'giftMax', 'instructions']) expect(after.event[key]).toBe(before.event[key]);
  expect(after.people).toEqual(before.people); expect(after.restrictions).toEqual(before.restrictions);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('atalho respeita conflito entre abas e resposta perdida sem repetir encerramento ou sortear', async ({ page }, info) => {
  const name = `Falha no encerramento ${info.project.name}`;
  await setup(page, info.project.name, name, false); await prepare(page);
  const second = await page.context().newPage();
  try {
    await second.goto('/'); await selectEvent(second, info.project.name, name);
    await second.getByRole('button', { name: 'Editar configurações do evento', exact: true }).click();
    await second.getByLabel('Instruções do encontro (opcional)').fill('Instruções atualizadas na outra aba.');
    await second.getByRole('button', { name: 'Salvar evento', exact: true }).click();
    await expect(second.getByText('Configurações do evento salvas.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Encerrar inscrições', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar encerramento', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('mudou em outra aba');
    await expect(page.getByRole('button', { name: 'Preparar sorteio real', exact: true })).toBeDisabled();
    expect((await snapshot(page)).event.state).toBe('draft');
    await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
    await prepare(page);
    const path = await eventPath(page), pattern = '**' + path;
    let requests = 0, draws = 0;
    page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === path + '/draw') draws++; });
    await page.route(pattern, async route => {
      if (route.request().method() !== 'POST') return route.continue();
      requests++; const response = await route.fetch(); expect(response.status()).toBe(204); await route.abort('failed');
    });
    await page.getByRole('button', { name: 'Encerrar inscrições', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar encerramento', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível confirmar a operação');
    expect(requests).toBe(1); expect(draws).toBe(0);
    await page.unroute(pattern);
    await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
    await prepare(page);
    await expect(page.getByRole('button', { name: 'Encerrar inscrições', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toBeDisabled();
    const data = await snapshot(page);
    expect(data.event.state).toBe('registration_closed'); expect(data.event.instructions).toBe('Instruções atualizadas na outra aba.'); expect(data.drawing).toBeNull();
  } finally { await second.close(); }
});

test('encerramento salvo com falha na nova revisão exige consulta, sem sortear', async ({ page }, info) => {
  const name = `Revisão indisponível após encerramento ${info.project.name}`;
  await setup(page, info.project.name, name, false);
  const before = await snapshot(page), pattern = '**/draw/preview';
  await page.route(pattern, route => route.fulfill({ status: 500, json: { message: 'Não foi possível consultar a nova revisão.' } }));
  await page.getByRole('button', { name: 'Preparar sorteio real', exact: true }).click();
  await page.getByRole('button', { name: 'Encerrar inscrições', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar encerramento', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Operação salva, mas não foi possível atualizar a tela.');
  await expect(page.getByRole('button', { name: 'Preparar sorteio real', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.event.state).toBe('registration_closed'); expect(after.event.version).toBe(before.event.version + 1); expect(after.drawing).toBeNull();
  await page.unroute(pattern);
  await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
  await prepare(page);
  await expect(page.getByRole('button', { name: 'Encerrar inscrições', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toBeDisabled();
});

test('prévia antiga é recusada e resposta perdida recupera status sem sortear novamente', async ({ page }, info) => {
  const name = `Sorteio concorrente ${info.project.name}`;
  await setup(page, info.project.name, name, false); await setState(page, 'registration_closed');
  await prepare(page); await confirm(page);
  const second = await page.context().newPage();
  try {
    await second.goto('/'); await selectEvent(second, info.project.name, name);
    await second.getByRole('button', { name: 'Gerenciar restrições', exact: true }).click();
    await second.getByLabel('Quem não pode tirar?', { exact: true }).selectOption({ label: 'Ana fictícia' });
    await second.getByLabel('Quem essa pessoa não pode tirar?', { exact: true }).selectOption({ label: 'Beto fictício' });
    await second.getByRole('button', { name: 'Revisar alteração', exact: true }).click();
    await second.getByRole('button', { name: 'Salvar regras revisadas', exact: true }).click();
    await expect(second.getByText('Restrições salvas somente neste evento. Nenhum sorteio foi realizado.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Realizar sorteio real', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('mudou em outra aba');
    await expect(page.getByRole('button', { name: 'Preparar sorteio real', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
    await prepare(page); await confirm(page);
    let requests = 0;
    const pattern = '**/api/v2/families/*/events/*/draw';
    await page.route(pattern, async route => { requests++; const response = await route.fetch(); expect(response.status()).toBe(201); await route.abort('failed'); });
    await page.getByRole('button', { name: 'Realizar sorteio real', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível confirmar a operação');
    expect(requests).toBe(1);
    await expect(page.getByRole('button', { name: 'Preparar sorteio real', exact: true })).toBeDisabled();
    await page.unroute(pattern);
    await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sorteio realizado · resultados não liberados', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Realizar sorteio real', exact: true })).toHaveCount(0);
    await second.reload(); await selectEvent(second, info.project.name, name);
    await expect(second.getByRole('heading', { name: 'Sorteio realizado · resultados não liberados', exact: true })).toBeVisible();
  } finally { await second.close(); }
});
