# Relatório — V2-M0: arquitetura e experiência inicial

**Data:** 10/11/2026  
**Status:** parcial — arquitetura inicial e protótipo testado; aceite humano da experiência e decisões bloqueadoras pendentes.

## Entregas

- PRD marcado como aprovado para desenvolvimento, com autorização explícita para mudanças estruturais justificadas.
- Arquitetura e gates registrados em `docs/v2/arquitetura.md`.
- Aplicação independente `amigo-oculto-web/`, em React 19, TypeScript e Vite, com lockfile e comandos documentados.
- Três contextos navegáveis: organizador, participante/responsável e administrador geral.
- Cadastro assistido sem contato obrigatório, busca de participantes, dependente com múltiplos responsáveis e opção de acesso próprio.
- Liberação simulada com confirmação; revelação explícita e separada de resultados fictícios próprios e de dependente; reinício da demonstração.
- Layout responsivo com foco visível, rótulos, mensagens de estado, link de salto e sem fontes/imagens remotas.
- Testes de componentes, navegador e acessibilidade automatizada. Instruções de execução adicionadas ao `AGENTS.md` e ao README da nova interface.

## Diagnóstico e decisões

O modelo atual tem pessoas, restrições e pares globais e uma credencial administrativa compartilhada. Não comporta isolamento por família/evento ou identidade de todos os usuários sem remodelagem. Será necessário separar conta, pessoa e inscrição, introduzir papéis globais/locais e migrações versionadas.

Adotado frontend novo por componentes e tipos. Mantidas aplicações estáveis sem substituição/deploy. Backend modular sobre Node/MySQL é direção proposta; versão, migrações e bibliotecas de autenticação ainda serão escolhidas antes do M1. Nenhuma necessidade demonstrada de microserviços ou SSR neste momento.

## Evidências executadas

| Verificação | Resultado |
|---|---|
| `npm test` no backend estável | 46/46 aprovados antes e após as alterações |
| `npm run sync:admin` no backend | Executado; sem mudança nas cópias estáveis |
| `npm test` na interface V2 | 8/8 aprovados |
| `npm run build` na interface V2 | Tipagem e build aprovados |
| `npm run test:e2e` na interface V2 | 4/4 aprovados no Google Chrome local com perfis descartáveis |
| Viewports do E2E | Desktop 1440×1000 e celular emulado 390×844; sem overflow horizontal nos três painéis |
| axe via Playwright | Nenhuma violação nas regras WCAG A/AA selecionadas nos três painéis e formulário de dependente, em ambos os viewports |
| Instalação de dependências | npm informou zero vulnerabilidades conhecidas no momento da instalação |
| `git diff --check` | Sem erros nos arquivos rastreados |

Os testes de navegador exercitaram cadastro sem conta, foco inicial/retorno do formulário, estado não liberado, confirmação da liberação, revelação individual e acesso ao painel global. Testes de componente incluem múltiplos responsáveis, validação, busca, reset da demonstração e renderização de nomes como texto.

**Limites das evidências:** axe não certifica conformidade integral com WCAG. Viewport emulado não equivale a aparelho real. Leitor de tela, entendimento por idosos, direção visual e esforço de uso exigem validação humana. Não há testes de autorização real neste protótipo: o seletor de papéis não é login.

## Impacto e riscos

- Nenhuma mudança de schema, conexão com produção, migração, reset real, envio de mensagem ou deploy.
- Dados exclusivamente fictícios, armazenados em memória e descartados ao recarregar. A nova interface não importa configuração nem acessa a API estável.
- Protótipo não implementa autenticação, autorização, persistência, sorteio real, restrições, convites, edição de presentes ou fila de e-mail. Resultados são exemplos fixos.
- Novas dependências exigem Node >=22.22.2. Projetos antigos mantêm seus próprios comandos e dependências.
- Não criar falsa expectativa de privacidade: a proteção de produção será aplicada no servidor no M1 e seguintes.

## Critérios do M0

- [x] Inspeção da base e testes de regressão.
- [x] Registro inicial de arquitetura e limites de segurança.
- [x] Protótipos navegáveis dos contextos administrativo, assistido e responsável.
- [x] Build, testes e checagens automatizadas de acessibilidade.
- [x] Aprovação dos protótipos pelo responsável pelo produto, recebida após o refinamento.
- [ ] Decisões bloqueadoras de papéis, provisão inicial, criação/suspensão de famílias e política de links.
- [ ] Estimativa de uso e confirmação do ambiente de homologação.
- [ ] Modelo detalhado e estratégia de migração aprovados antes de mudar o banco.

## Próxima ação

Validar a prévia local com o responsável e fechar as decisões acima. Depois iniciar V2-M1 com identidade por convite, autorização global/local, esquema versionado e testes reais de isolamento. Não declarar V2-M0 concluído nem antecipar a integração de produção antes desses gates.

## Refinamento após retorno do responsável

O responsável gostou da direção inicial e solicitou menu recolhido em celular, esclarecimento do vínculo de convidados e imagem para representar a família.

- Menu em telas de até 760 px agora fica em botão com `aria-expanded`/`aria-controls`; selecionar um destino fecha a navegação e foca o título; Escape fecha e devolve foco ao botão. Navegação lateral continua visível no desktop. É uma expansão inline, não um modal com bloqueio de foco.
- Formulário usa “manter na lista da família” e “convidar só para este evento”, explicando que o vínculo não altera sorteio nem concede poderes de organização. A lista segue a mesma linguagem. Modelagem definitiva deve manter vínculo e assistência como conceitos independentes.
- Identidade da família com iniciais quando não há imagem, nome sempre visível e prévia opcional de foto/logo/brasão. Organizador pode selecionar, trocar ou remover; participante vê a identidade sem controles de edição. Prévia local aceita JPG/PNG/WebP até 2 MB, tenta decodificar o conteúdo e preserva a imagem anterior em erro.
- Persistência e autorização de uploads ainda não existem. PRD inclui validação no servidor, reprocessamento/remoção de metadados, armazenamento restrito e descarte da versão substituída como requisitos da integração real.
- PRD e roteiro de validação atualizados. Não houve alteração nos dados ou aplicações estáveis.

**Validação desta revisão:** 11 testes de componente/validação e 8 testes Playwright passaram; tipagem e build passaram. E2E verifica desktop e celular emulado, menu aberto/fechado, Escape/foco, imagem válida, remoção, conteúdo inválido e ausência de violações nas regras axe selecionadas. `npm run sync:admin` executado sem mudanças nas cópias estáveis. Esses resultados substituem as contagens iniciais da interface acima, sem eliminar os limites da avaliação automatizada.

**Aceite posterior:** o responsável aprovou o protótipo refinado e solicitou imagem também na administração geral. Ajuste entregue com iniciais de fallback e teste nos dois viewports. Autorizado prosseguimento; V2-M1 foi iniciado apenas na fundação técnica independente de políticas em aberto, registradas em `docs/v2/relatorio-v2-m1.md`. O aceite de UX não encerra decisões de operação/hospedagem nem comprova migração dos dados legados.
