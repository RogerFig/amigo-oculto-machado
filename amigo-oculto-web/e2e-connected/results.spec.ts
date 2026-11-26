import { expect, test, type Page, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const password = 'uma frase ficticia para teste de navegador';
async function setup(page: Page, variant: string, name: string) {
  await page.goto('/');
  await page.getByLabel('E-mail', { exact: true }).fill(`browser-management-${variant}@example.invalid`);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar com senha' }).click();
  await expect(page.getByRole('button', { name: 'Sair', exact: true })).toBeVisible();
  const path = await page.evaluate(async ({ variant, name }) => {
    const me = await (await fetch('/api/v2/me')).json(), families = await (await fetch('/api/v2/my/families')).json();
    const family = families.families.find((f: { name: string }) => f.name === `Família gestão ${variant}`);
    const post = async (path: string, body: object) => {
      const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error('Disposable fixture setup failed.');
      return response.status === 204 ? null : response.json();
    };
    const base = `/api/v2/families/${family.id}/events`;
    const event = await post(base, { name, timezone: 'America/Sao_Paulo', exchangeAt: '', confirmationDeadline: '', currency: 'BRL', giftMin: '', giftMax: '', instructions: '' });
    const path = base + '/' + event.event.id;
    const guardianIds: string[] = [];
    for (const person of [
      { name: 'Responsável Alfa', participating: false }, { name: 'Responsável Beta', participating: false },
      { name: 'Ana fictícia', participating: true }, { name: 'Beto fictício', participating: true },
      { name: 'Dependente fictício', participating: true, kind: 'dependent' },
      { name: 'Dependente assistido', participating: true, kind: 'dependent', ownAccess: false },
    ]) {
      const detail = await (await fetch(path)).json();
      const saved = await post(path + '/people', { name: person.name, email: '', kind: person.kind || 'person', participating: person.participating, confirmation: person.participating ? 'confirmed' : 'pending', ownAccess: person.ownAccess !== false, guardianIds: person.kind ? guardianIds : [], keepInFamily: false, version: detail.event.version });
      if (!person.participating) guardianIds.push(saved.person.id);
    }
    const detail = await (await fetch(path)).json();
    const { id: _id, rosterEditable: _editable, ...settings } = detail.event;
    await post(path, { ...settings, state: 'registration_closed' });
    const closed = await (await fetch(path)).json();
    await post(path + '/draw', { version: closed.event.version, requestId: crypto.randomUUID(), confirmation: 'SORTEAR' });
    return path;
  }, { variant, name });
  await page.reload();
  await page.getByLabel('Qual família vamos organizar?').selectOption({ label: `Família gestão ${variant}` });
  await page.getByLabel('Qual evento vamos gerenciar?').selectOption(path.split('/').at(-1)!);
  await expect(page.getByRole('heading', { name: 'Liberação e acessos individuais', exact: true })).toBeVisible();
  return path;
}
const panel = (page: Page) => page.getByRole('region', { name: 'Liberação e acessos individuais', exact: true });
async function issue(page: Page, subject: string, recipient: string, again = false) {
  await panel(page).getByRole('button', { name: `${again ? 'Gerar novo link' : 'Autorizar acesso'} de ${subject} para ${recipient}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: again ? 'Substituir link e autorização' : 'Autorizar acesso individual', exact: true })).toBeFocused();
  await panel(page).getByRole('button', { name: 'Confirmar autorização e gerar link', exact: true }).click();
  const field = page.getByLabel('Link privado para compartilhar');
  await expect(field).toBeVisible();
  return await field.inputValue();
}
async function release(page: Page) {
  await panel(page).getByRole('button', { name: 'Preparar liberação', exact: true }).click();
  await expect(page.getByLabel('Digite LIBERAR para confirmar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Liberar resultados', exact: true })).toBeDisabled();
  await page.getByLabel('Digite LIBERAR para confirmar').fill('LIBERAR');
  await page.getByRole('button', { name: 'Liberar resultados', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sorteio realizado · resultados liberados', exact: true })).toBeVisible();
}
async function reveal(page: Page, scope: Page | Locator = page) {
  await scope.getByRole('checkbox', { name: /Estou em um lugar reservado/ }).check();
  await scope.getByRole('button', { name: 'Revelar resultado', exact: true }).click();
  await expect(scope.getByRole('button', { name: 'Ocultar resultado', exact: true })).toBeVisible();
}

test('liberação separada, consulta sem conta e vínculo explícito em Meus resultados', async ({ page, browser }, info) => {
  const path = await setup(page, info.project.name, `Resultados individuais ${info.project.name}`);
  const link = await issue(page, 'Ana fictícia', 'Ana fictícia');
  const anonymous = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    const consultation = await anonymous.newPage();
    let reveals = 0;
    consultation.on('request', request => { if (new URL(request.url()).pathname.endsWith('/public/results/reveal')) reveals++; expect(request.url()).not.toContain(new URL(link).hash.slice(11)); });
    await consultation.goto(link);
    await expect(consultation.getByRole('heading', { name: 'Seu resultado privado' })).toBeVisible();
    await expect(consultation.getByText('Aguardando a liberação do organizador.', { exact: true })).toBeVisible();
    await expect(consultation.getByRole('button', { name: 'Revelar resultado', exact: true })).toBeDisabled();
    expect(new URL(consultation.url()).hash).toBe(''); expect(reveals).toBe(0);
    await page.getByRole('button', { name: 'Descartar link desta tela', exact: true }).click();
    await expect(page.getByLabel('Link privado para compartilhar')).toHaveCount(0);
    await release(page);
    const detail = await page.evaluate(async path => (await fetch(path)).json(), path);
    expect(detail.drawing.resultsReleased).toBe(true); expect(detail).not.toHaveProperty('pairs');
    await consultation.getByRole('button', { name: 'Atualizar acesso ao resultado' }).click();
    await expect(consultation.getByRole('checkbox')).toBeEnabled();
    expect(reveals).toBe(0);
    expect((await new AxeBuilder({ page: consultation }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    await reveal(consultation);
    await expect(consultation.getByRole('heading', { name: 'Resultado de Ana fictícia', exact: true })).toBeFocused();
    expect(reveals).toBe(1); expect(await consultation.locator('.result-name').count()).toBe(1);
    await consultation.getByRole('button', { name: 'Ocultar resultado' }).click();
    await expect(consultation.locator('.result-name')).toHaveCount(0);
    await consultation.getByText('Guardar este acesso na minha conta (opcional)', { exact: true }).click();
    await consultation.getByLabel('E-mail da conta existente').fill(`browser-management-${info.project.name}@example.invalid`);
    await consultation.getByLabel('Senha da conta existente').fill(password);
    await consultation.getByRole('button', { name: 'Entrar para vincular', exact: true }).click();
    await expect(consultation.getByRole('button', { name: 'Vincular acesso à minha conta', exact: true })).toBeDisabled();
    await consultation.getByRole('checkbox', { name: /Confirmo que este acesso me foi destinado/ }).check();
    await consultation.getByRole('button', { name: 'Vincular acesso à minha conta', exact: true }).click();
    await expect(consultation.getByRole('status')).toContainText('Acesso vinculado.');
    await consultation.getByRole('link', { name: 'Ir para minha conta', exact: true }).click();
    if (info.project.name === 'mobile') await consultation.getByRole('button', { name: 'Menu', exact: true }).click();
    await consultation.getByRole('button', { name: 'Meus resultados', exact: true }).click();
    const result = consultation.getByRole('article').filter({ hasText: 'Ana fictícia' });
    await expect(result).toBeVisible(); await expect(result.locator('.result-name')).toHaveCount(0);
    await reveal(consultation, result);
    expect((await new AxeBuilder({ page: consultation }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    expect(await consultation.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Organizer metadata certifies use, never the drawn name.
    await page.getByRole('button', { name: 'Atualizar acessos e liberação', exact: true }).click();
    await expect(panel(page).getByText('Já houve revelação neste acesso.', { exact: false })).toBeVisible();
    await expect(panel(page).locator('.result-name')).toHaveCount(0);
  } finally { await anonymous.close(); }
});

test('responsáveis não participantes têm acessos independentes; rotação e revogação isoladas', async ({ page, browser }, info) => {
  await setup(page, info.project.name, `Delegação explícita ${info.project.name}`);
  await expect(panel(page).getByRole('button', { name: 'Autorizar acesso de Dependente assistido para Dependente assistido', exact: true })).toHaveCount(0);
  const self = await issue(page, 'Dependente fictício', 'Dependente fictício');
  const first = await issue(page, 'Dependente fictício', 'Responsável Alfa');
  const second = await issue(page, 'Dependente fictício', 'Responsável Beta');
  await release(page);
  const context = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    const consultation = await context.newPage();
    await consultation.goto(first); await expect(consultation.getByText('Acesso autorizado ao responsável Responsável Alfa.', { exact: false })).toBeVisible();
    await reveal(consultation); const target = await consultation.locator('.result-name').textContent();
    await consultation.goto(second); await reveal(consultation); expect(await consultation.locator('.result-name').textContent()).toBe(target);
    await panel(page).getByRole('button', { name: 'Revogar acesso de Dependente fictício para Responsável Alfa', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar revogação', exact: true }).click();
    await expect(panel(page).getByText('Acesso revogado', { exact: true })).toBeVisible();
    await consultation.goto(first); await expect(consultation.getByRole('alert')).toContainText('indisponível');
    await consultation.goto(self); await reveal(consultation); expect(await consultation.locator('.result-name').textContent()).toBe(target);
    const rotated = await issue(page, 'Dependente fictício', 'Responsável Beta', true);
    await consultation.goto(second); await expect(consultation.getByRole('alert')).toContainText('indisponível');
    await consultation.goto(rotated); await reveal(consultation); expect(await consultation.locator('.result-name').textContent()).toBe(target);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await context.close(); }
});

test('falha de resposta não repete autorização; links malformados não consultam resultados', async ({ page, browser }, info) => {
  const path = await setup(page, info.project.name, `Falha segura de acesso ${info.project.name}`);
  let requests = 0;
  await page.route('**' + path + '/results/accesses', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    requests++; const response = await route.fetch(); expect(response.status()).toBe(201); await route.abort('failed');
  });
  await panel(page).getByRole('button', { name: 'Autorizar acesso de Ana fictícia para Ana fictícia', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar autorização e gerar link', exact: true }).click();
  await expect(panel(page).getByRole('alert')).toContainText('Não foi possível confirmar a operação');
  expect(requests).toBe(1); await expect(page.getByLabel('Link privado para compartilhar')).toHaveCount(0);
  await page.unroute('**' + path + '/results/accesses');
  await page.getByRole('button', { name: 'Atualizar acessos e liberação', exact: true }).click();
  await expect(panel(page).getByRole('button', { name: 'Gerar novo link de Ana fictícia para Ana fictícia', exact: true })).toBeEnabled();
  const context = await browser.newContext();
  try {
    const consultation = await context.newPage(); let inspections = 0;
    consultation.on('request', request => { if (request.url().includes('/public/results/')) inspections++; });
    await consultation.goto('/resultado#resultado=invalido');
    await expect(consultation.getByRole('alert')).toContainText('Link ausente ou inválido'); expect(inspections).toBe(0); expect(new URL(consultation.url()).hash).toBe('');
  } finally { await context.close(); }
});

test('liberação com resposta perdida exige reconsulta, sem liberar ou sortear novamente', async ({ page }, info) => {
  const path = await setup(page, info.project.name, `Liberação com resposta perdida ${info.project.name}`);
  let releases = 0, draws = 0;
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/draw')) draws++; });
  await page.route('**' + path + '/results/release', async route => { releases++; const response = await route.fetch(); expect(response.status()).toBe(204); await route.abort('failed'); });
  await panel(page).getByRole('button', { name: 'Preparar liberação', exact: true }).click();
  await page.getByLabel('Digite LIBERAR para confirmar').fill('LIBERAR');
  await page.getByRole('button', { name: 'Liberar resultados', exact: true }).click();
  await expect(panel(page).getByRole('alert')).toContainText('Não foi possível confirmar a operação');
  await expect(panel(page).getByRole('button', { name: 'Preparar liberação', exact: true })).toBeDisabled();
  expect(releases).toBe(1); expect(draws).toBe(0);
  await page.unroute('**' + path + '/results/release');
  await page.getByRole('button', { name: 'Atualizar evento e pessoas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sorteio realizado · resultados liberados', exact: true })).toBeVisible();
  await expect(panel(page).getByText('Resultados liberados para acessos autorizados.', { exact: true })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Preparar liberação', exact: true })).toHaveCount(0);
});
