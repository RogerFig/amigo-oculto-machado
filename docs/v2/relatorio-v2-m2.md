# V2-M2 — primeira entrega de gerenciamento local

**Data:** 12/11/2026. **Status:** parcial; somente ambiente local V2. Sem commit, push ou implantação remota nesta entrega.

## Solicitação e escopo

O responsável confirmou funcionamento do fluxo administrador → criação de família → convite → aceite e pediu continuidade ao encontrar a página sem controles. Autorizada a implementação de gerenciamento de eventos e participantes, mantendo V1 e dados persistentes já cadastrados.

## Implementado

- Criar e editar eventos na família autorizada: nome, troca, prazo de confirmação, fuso IANA, moeda BRL/USD/EUR, faixa de valores e instruções.
- Abrir, encerrar e reabrir inscrições explicitamente. Não voltar a rascunho depois de abrir nem avançar a sorteado/liberado por esse editor.
- Interpretação de datas no fuso do evento com `@js-temporal/polyfill`, UTC no banco e rejeição de horários impossíveis/ambíguos (DST). Sem normalização silenciosa por fuso do dispositivo.
- Adicionar, editar, buscar e remover pessoas só do evento, sem exigir conta/e-mail. Contatos compartilhados não unem pessoas ou contas.
- Pessoas podem ficar fora do sorteio para atuar como responsáveis. Dependentes são inscrições individuais e exigem de um a dez responsáveis sem dependência no mesmo evento, com preferência independente de acesso próprio.
- Confirmação assistida pendente/confirmada/recusada, com ator/data na alteração. Não considerar pendentes como confirmados.
- Salvar opcionalmente na lista da família e reutilizar em outra edição sem inscrição automática, propagação de contato/nome ou herança de delegações. Edição só afeta o snapshot daquele evento.
- Remover/revogar relações selecionadas sem alterar outros responsáveis, dependentes ou preferência de acesso próprio. Responsável ainda associado a dependentes não pode ser removido/tornado dependente sem reatribuição.
- Migração append-only `005_event_management`: revisão de evento, `family_people`, `event_people`, `event_guardians`, FKs compostas e unicidade de reutilização no evento.

## Segurança, consistência e limites

Todas as rotas são autenticadas e restritas ao organizador ativo da família ativa. Serviço repete autorização dentro da transação, sem herdar permissão do administrador global. Escritas exigem Origin exata, JSON e CSRF. Dados, auditoria e incremento de revisão são atômicos; nenhuma informação de nome/contato vai para auditoria ou logs de erro.

Versão inteira do evento evita sobrescrita entre abas; conflitos retornam 409. UI bloqueia nova tentativa até reconsulta em conflito ou resposta incerta; não repete POST automaticamente. Falha de validação preserva formulário; falha de consulta não vira lista vazia. Perda de sessão retira o contexto privado. Seleção de família/evento e navegação ficam bloqueadas durante mutações.

Política local inicial: cadastros só mudam em rascunho/inscrições abertas e antes do prazo. Para retomar após encerramento, o organizador deve revisar/prorrogar a configuração e reabrir; não há confirmação tardia silenciosa. Eventos sorteados/posteriores não permitem alterações aqui. As políticas definitivas de exceção e acesso seguem no PRD.

Limites locais provisórios: 100 eventos/família, 500 pessoas/evento, 1.000 cadastros na lista familiar. Escritas serializadas por família; limites não equivalem a paginação, capacidade homologada ou prontidão de produção.

**Responsáveis/acesso próprio são cadastro preparatório:** não há credenciais de participante, painel de resultados, sugestões ou acesso autenticado delegado implementados. Não afirmar que marcar a preferência ou selecionar responsável já concede esses acessos. Isso preserva as decisões pendentes do PRD, inclusive a política final para responsável não participante.

## Evidências

- Validação unitária de datas, DST, formato/moeda/valores, versões, campos proibidos, UUIDs, booleanos, contatos opcionais e relações de dependência.
- `test:management:mysql`: MySQL real em schema aleatório próprio, sem `.env` ou pessoas reais. Testa migração/reexecução, HTTP Origin/CSRF/sessão, administrador sem papel local, isolamento de família/evento e FKs, contatos compartilhados, snapshots, delegações individuais, concorrência de revisão, rollback de criação/edição/relações em falha de auditoria, prazo/reabertura, suspensão/revogação e bloqueio pós-sorteio.
- Playwright conectado desktop/celular emulado: criar/editar evento, cadastrar responsável fora do sorteio, dependente com vários responsáveis e acesso próprio, editar/revogar, bloquear remoção indevida, encerrar/reabrir, reutilizar pessoa sem misturar edições, busca e persistência após reload.
- Duas abas: edição antiga recusada; POST salvo no servidor seguido de resposta perdida exige reconsulta e aparece uma única vez, sem reenvio automático. Erros de criação preservam formulário e sessão perdida limpa contexto.
- Axe nas telas de cadastro/gerenciamento sem violações nas regras selecionadas; não é certificação integral nem substitui leitor de tela/aparelho real.

| Verificação final | Resultado |
|---|---|
| API V2 — `npm test` | 96/96 aprovados |
| API V2 — `npm run build` | Tipagem de aplicação/scripts/testes e compilação aprovadas |
| API — `test:mysql`, `test:email:mysql`, `test:google:mysql`, `test:management:mysql` | Quatro ensaios descartáveis aprovados |
| Interface — `npm test` | 21/21 aprovados |
| Interface — builds da demonstração e conectado | Ambos aprovados |
| Interface — `test:e2e` | 8/8 aprovados |
| Interface — `test:e2e:connected` | 20/20 aprovados |
| V1 — `sync:admin` e `npm test` | Cópias inalteradas; 46/46 aprovados |

**Total: 191 testes aprovados**, além de quatro ensaios MySQL por asserções e builds. Google segue testado com provedor simulado/certificados fictícios, sem login real no provedor. A negação de acesso HTTP à caixa privada durante os testes é esperada, não uma falha de entrega.

## Ambiente persistente e roteiro

Aplicada `005` **somente** em `amigo_oculto_v2_dev`, com usuário restrito. Comparação privada dos registros antes/depois confirmou preservação de usuários, credenciais, famílias, vínculos, convites e configurações de eventos preexistentes; nenhum dado pessoal ou segredo foi impresso. Não houve fixture no banco persistente, reprovisionamento, importação legada ou novo administrador criado pelo agente. API reiniciada após a migração.

Em **http://127.0.0.1:5175**, entrar com a conta que aceitou o convite → **Minhas famílias** → escolher família → **Novo evento**. Após criar, usar **Adicionar pessoa ao evento**. Para dependentes, cadastrar primeiro os responsáveis. Administrador geral que não aceitou convite local não recebe esses controles para famílias alheias.

Se a página já estava aberta, recarregar e selecionar novamente a família. Não repetir `local:setup` nem bootstrap; contas e famílias existentes foram preservadas.

## Ainda pendente

Convites/acessos de participantes e responsáveis, vinculação explícita futura de pessoa a conta, gestão completa da lista familiar, duplicação de eventos, restrições/modelos, sugestões, sorteio/liberação/resultados reais, notificações/lembretes externos, imagem persistente e homologação de produção. Google real e transporte de e-mail continuam com os limites documentados em M1. V2-M2 não foi declarado concluído.

## Segunda entrega — restrições e viabilidade (13/11/2026)

O responsável testou e aprovou o gerenciamento, autorizando continuidade. Implementadas regras direcionais e recíprocas, modelos de casal e mesma casa, revisão antes de salvar e remoção explícita de uma ou ambas as direções. Sem commit, push, deploy ou modificação do runtime V1.

- `006_event_restrictions`: uma tabela nova com FK composta para os dois participantes do mesmo evento/família, unicidade por direção e proibição de si para si. Proteção contra tirar a si mesmo também é implícita no verificador.
- Prévia com versão/adições/remoções/no-ops e avaliação da proposta, sem modificar banco, auditoria ou revisão. Aplicação recalcula e revalida tudo sob locks/autorização; revisão/auditoria/dados atômicos. Deduplica modelos sobrepostos, sem substituir regras não selecionadas ou apagar a direção inversa sem escolha explícita.
- Pessoas com regras precisam removê-las antes de serem removidas/retiradas do sorteio. Mudar confirmação preserva regras, que só afetam viabilidade se os dois extremos estiverem confirmados. Responsáveis fora do sorteio não são selecionáveis. Nenhuma restrição implícita por dependência, casal ou casa.
- Verificação determinística por matching bipartido completo, considerando só confirmados, com pelo menos duas pessoas. Retorna status/contagens; nenhum par ou identidade sorteada é retornado, persistido ou logado. Não depende da API/código runtime V1.
- Configuração intermediária impossível só salva com reconhecimento explícito de alerta. Isso não autoriza nem realiza sorteio. Cadastrar/rever confirmações ou regras invalida conclusões anteriores; o futuro sorteio precisará revalidar seu snapshot na transação.
- Regras editáveis até o sorteio, mesmo com prazo/inscrições de cadastro encerrados; estados sorteado/posteriores bloqueiam edição/prévia. Limites locais: 2.000 direções/evento, dois membros no modelo casal, de dois a vinte no modelo mesma casa. Modelos não armazenam relacionamento/endereço.
- UI busca pessoas/regras, ordena por nomes, mostra até 100 regras salvas e toda a proposta. Revisão mostra somente a prévia, sem deixar controles de uma lista desabilitada/rolável inacessíveis. Foco explícito, regiões roláveis nomeadas e acesso por teclado; Axe sem violações nas regras selecionadas, não certificação integral.
- Conflitos entre abas, mudanças de confirmação após prévia e resposta perdida não repetem POST ou sobrescrevem regras. Exigem reconsulta e marcam verificação antiga como desatualizada. Remoção individual/recíproca e persistência após reload foram testadas.

### Evidências atualizadas

| Verificação | Resultado |
|---|---|
| API V2 — testes unitários | 120/120 aprovados |
| API V2 — tipagem/build | Aprovados |
| MySQL — identidade, e-mail, Google simulado, gestão, restrições | Cinco ensaios descartáveis aprovados |
| Interface — testes unitários | 21/21 aprovados |
| Interface — builds demo/conectado | Aprovados |
| Navegador — demo | 8/8 aprovados |
| Navegador — conectado | 24/24 aprovados, desktop/celular emulado |
| V1 — sync e testes | Cópias inalteradas; 46/46 aprovados |

**219 testes aprovados**, além de cinco ensaios MySQL por asserções. O teste de viabilidade compara todos os 4.096 grafos entre quatro participantes com busca exaustiva, verifica impossibilidade global e o limite de 500 pessoas, sem retornar pares. MySQL cobre Origin/CSRF/sessão/papel local, FKs, prévia sem escrita, no-op, concorrência, auditoria com falha/rollback, reconhecimento de impossibilidade, remoção protegida e bloqueio pós-sorteio. Google continua simulado, sem conta/credencial real.

`006` aplicada em `amigo_oculto_v2_dev` com usuário restrito. Todos os registros das tabelas preexistentes foram comparados privadamente antes/depois e preservados; nenhum cadastro real ou segredo foi impresso. Nenhuma fixture foi inserida no banco persistente. API reiniciada; URL permanece **http://127.0.0.1:5175**. Não reprovisionar ou executar bootstrap novamente.

### Roteiro e próximo passo

Recarregar interface → conta de organizador → família → evento → **Gerenciar restrições** → escolher regra/modelo → **Revisar alteração** → conferir verificação e direções → **Salvar regras revisadas**. Testar com pelo menos dois confirmados e lembrar que modelos muito restritivos podem tornar o sorteio impossível. Não confundir a verificação com sorteio ou liberação.

**Pendente após esta entrega:** convites/acessos de participantes e responsáveis, vinculação explícita de pessoa a conta, sorteio real e liberação/resultados seguros, sugestões, duplicação de eventos, gestão completa da lista familiar, notificações/lembretes externos e imagens persistentes. O próximo núcleo é o sorteio transacional separado da liberação, com acessos individuais autorizados; M2 ainda não foi declarado completo.

**Atualização posterior:** o responsável pediu preparar o sorteio para teste conjunto. A primeira entrega privada e transacional (ainda sem liberação ou consulta de resultados) está registrada em `relatorio-v2-m3.md`.
