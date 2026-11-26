import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './App';
import { familyImageError, maxFamilyImageBytes } from './FamilyIdentity';

afterEach(cleanup);

function click(name: string) { fireEvent.click(screen.getByRole('button', { name })); }

describe('protótipo de experiência 2.0', () => {
  it('identifica a demonstração e oferece conteúdo sem conta', () => {
    render(<App />);
    expect(screen.getByText(/Dados fictícios/)).toBeTruthy();
    click('+ Adicionar pessoa');
    expect(screen.getByText(/Não precisa ter conta/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Nome da pessoa'));
  });

  it('explica que vínculo com família não muda as regras nem as permissões', () => {
    render(<App />); click('+ Adicionar pessoa');
    expect(screen.getByText(/Todos participam do sorteio da mesma forma/)).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Convidar só para este evento' })).toBeTruthy();
  });

  it('valida tipo e tamanho da imagem antes da leitura', () => {
    expect(familyImageError(new File(['<svg />'], 'imagem.svg', { type: 'image/svg+xml' }))).toMatch(/SVG e GIF/);
    expect(familyImageError(new File([new Uint8Array(maxFamilyImageBytes + 1)], 'grande.png', { type: 'image/png' }))).toMatch(/2 MB/);
    expect(familyImageError(new File(['bytes'], 'familia.webp', { type: 'image/webp' }))).toBeNull();
  });

  it('exibe erro de formato no seletor de imagem', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Imagem da família', { exact: true }), {
      target: { files: [new File(['texto'], 'documento.txt', { type: 'text/plain' })] },
    });
    expect(screen.getByRole('alert').textContent).toMatch(/Escolha uma imagem/);
  });

  it('adiciona convidado sem exigir contato e permite buscá-lo', () => {
    render(<App />); click('+ Adicionar pessoa');
    fireEvent.change(screen.getByLabelText('Nome da pessoa'), { target: { value: 'Pessoa de exemplo' } });
    fireEvent.change(screen.getByLabelText('Como vai participar?'), { target: { value: 'guest' } });
    click('Adicionar à demonstração');
    fireEvent.change(screen.getByLabelText('Buscar participante'), { target: { value: 'Pessoa de exemplo' } });
    expect(screen.getByText('Pessoa de exemplo')).toBeTruthy();
    expect(screen.queryByText('Ana Oliveira', { selector: '.person-description strong' })).toBeNull();
  });

  it('permite múltiplos responsáveis e acesso próprio opcional do dependente', () => {
    render(<App />); click('+ Adicionar pessoa');
    fireEvent.change(screen.getByLabelText('Nome da pessoa'), { target: { value: 'Novo dependente' } });
    fireEvent.change(screen.getByLabelText('Como vai participar?'), { target: { value: 'dependent' } });
    click('Adicionar à demonstração');
    expect(screen.getByRole('alert').textContent).toMatch(/Selecione pelo menos um/);
    fireEvent.click(screen.getByLabelText('Ana Oliveira'));
    fireEvent.click(screen.getByLabelText('Marcos Oliveira'));
    fireEvent.click(screen.getByLabelText('A pessoa também pode acessar o próprio resultado'));
    click('Adicionar à demonstração');
    expect(screen.getByText('Novo dependente')).toBeTruthy();
    expect(screen.getAllByText('Dependente · 2 responsáveis')).toHaveLength(2);
  });

  it('não revela resultado antes da liberação nem registra abertura automaticamente', () => {
    render(<App />); click('Meu resultado');
    expect(screen.getByText('A surpresa está sendo preparada.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revelar meu resultado' })).toBeNull();
    expect(screen.queryByText('Você tirou Marcos!')).toBeNull();
  });

  it('exige confirmação de liberação e ação explícita para revelar cada resultado', () => {
    render(<App />); click('Simular liberação dos resultados'); click('Cancelar liberação');
    click('Meu resultado'); expect(screen.getByText('A surpresa está sendo preparada.')).toBeTruthy();
    click('Organizar a família'); click('Simular liberação dos resultados'); click('Confirmar liberação simulada');
    click('Meu resultado'); expect(screen.queryByText('Você tirou Marcos!')).toBeNull();
    click('Revelar meu resultado'); expect(screen.getByText('Você tirou Marcos!')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('De quem você está cuidando?'), { target: { value: 'bia' } });
    expect(screen.queryByText('Bia tirou Helena!')).toBeNull();
    click('Revelar resultado de Bia'); expect(screen.getByText('Bia tirou Helena!')).toBeTruthy();
  });

  it('reiniciar demonstração remove acesso aos resultados revelados', () => {
    render(<App />); click('Simular liberação dos resultados'); click('Confirmar liberação simulada');
    click('Meu resultado'); click('Revelar meu resultado');
    click('Organizar a família'); click('Reiniciar demonstração de acesso'); click('Meu resultado');
    expect(screen.getByText('A surpresa está sendo preparada.')).toBeTruthy();
    expect(screen.queryByText('Você tirou Marcos!')).toBeNull();
  });

  it('o painel geral não oferece resultados ou credenciais', () => {
    render(<App />); click('Administração geral');
    expect(screen.getByText('Administrar não é conhecer os segredos.')).toBeTruthy();
    expect(screen.queryByText('Você tirou Marcos!')).toBeNull();
    expect(screen.queryByRole('button', { name: /Revelar/ })).toBeNull();
    expect(screen.getByText('Família Martins')).toBeTruthy();
  });

  it('renderiza nomes como texto, não como HTML', () => {
    const { container } = render(<App />); click('+ Adicionar pessoa');
    fireEvent.change(screen.getByLabelText('Nome da pessoa'), { target: { value: '<img src=x onerror=alert(1)>' } });
    click('Adicionar à demonstração');
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });
});
