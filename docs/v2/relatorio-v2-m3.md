# V2-M3 — primeira entrega: sorteio privado, sem liberação

> Registro histórico da primeira entrega. A continuação de liberação/acesso individual em 13/11/2026 está em [relatorio-v2-m3-resultados.md](relatorio-v2-m3-resultados.md); M3 continua parcial.

**Data:** 13/11/2026. **Status:** parcial, somente local. Solicitação: “Pode preparar o sorteio, quero testar junto”. Sem commit, push, deploy ou mudança no runtime V1.

## Entregue

- Prévia explícita de revisão do evento, confirmados, pendentes, recusados, responsáveis fora do sorteio, restrições e bloqueios, sem gerar ou gravar pares.
- Sorteio real somente com inscrições encerradas, no mínimo dois confirmados, zero pendentes, regras viáveis, versão atual e confirmação `SORTEAR` + UUID da solicitação. Resolver pendentes exige confirmação/recusa explícita; reabrir inscrições/revisar prazo quando necessário, sem bypass.
- Matching completo com aleatoriedade criptográfica (`crypto.randomInt`) e validação independente. Núcleo puro de Hopcroft–Karp compartilhado com a avaliação determinística; não usa API/runtime V1 e não promete uniformidade entre todas as soluções válidas.
- Migração append-only `007_private_event_draws`: execução única por evento/solicitação, snapshots dos confirmados e atribuições privadas. FKs compostas para a mesma família/evento/execução, unicidade de presenteador/destinatário e proibição de si para si.
- Cabeçalho, snapshots, pares, estado `drawn`, incremento da revisão e auditoria na mesma transação. Falha de pares, integridade ou auditoria desfaz tudo. Sessão revalidada sob lock, além de papel local/família/usuário ativos, Origin e CSRF.
- Repetir a mesma solicitação/revisão pelo mesmo ator ainda autorizado retorna o mesmo resumo, sem nova geração ou auditoria. Requisições diferentes após sorteio são recusadas. Contagens armazenadas são conferidas antes de certificar metadados/replay, com recusa de corrupção/resultado parcial.
- UI exige revisão e confirmação consciente, explica congelamento e irreversibilidade nesta etapa. Em conflito entre abas/resposta perdida, exige reconsulta; não repete POST. Reload recupera o mesmo estado privado.

## Limites explícitos

**Não há liberação, consulta individual, link de participante, reset ou resorteio nesta entrega.** Antes de confirmar, a interface recomenda evento de teste, porque pessoas/configurações/restrições ficam bloqueadas depois do sorteio. Não há endpoint oculto para listar pares; administrador global sem papel local não executa ou consulta o contexto. Responsáveis/preferências de acesso continuam preparatórios, sem autorização automática de resultado.

Respostas da execução e detalhe administrativo contêm somente resumo da execução (ID, revisão de origem, quantidades, data e `resultsReleased: false`). Nenhum par, identificador de solicitação ou credencial de resultado é enviado na resposta. Auditoria só guarda ação/ator/família/ID; nenhum e-mail/outbox de resultado é gerado. Pares existem no MySQL privado: acesso de operador ao banco/host está dentro do limite de confiança; não habilitar logs de SQL/resultados.

## Validação

- Unitários: confirmação estrita/campos proibidos, estados/pêndencias/exclusões, impossibilidade, atribuições completas/únicas/sem si mesmo/sem restrições violadas, entradas preservadas, fonte aleatória inválida e limite de 500 pessoas.
- Todos os 4.096 grafos direcionais de quatro participantes continuam comparados com busca exaustiva no avaliador, e a geração embaralhada é validada para todos eles, sem retornar solução parcial.
- `test:draw:mysql`: banco real em schema aleatório próprio, sem `.env`/pessoas reais. Prévia sem escrita, Origin/CSRF/sessão/papel local, pendência/estado/revisão, exclusão de recusados/responsáveis, matching com restrições, rollback total em falha de pares ou auditoria, repetição idempotente/concorrência, constraints, corrupção simulada, bloqueio pós-sorteio e ausência de endpoints de exposição/liberação/reset.
- Revogação entre resolução HTTP da sessão e início da transação é injetada deterministicamente com sessão/MySQL reais; a operação é recusada e nenhum sorteio persiste.
- Navegador desktop/celular emulado: revisão sem execução, correção de pendências com reabertura, inscrições encerradas, frase e checkbox, metadados sem pares, congelamento/reload, prévia obsoleta e resposta perdida com reconsulta sem resorteio. Axe sem violações nas regras selecionadas; não certificação integral.

| Verificação final | Resultado |
|---|---|
| API V2 — `npm test` | 148/148 aprovados |
| API V2 — tipagem/build | Aprovados |
| MySQL — identidade, e-mail, Google simulado, gestão, restrições, sorteio | Seis ensaios descartáveis aprovados |
| Interface — testes unitários | 21/21 aprovados |
| Interface — builds demo/conectado | Aprovados |
| Navegador — demonstração | 8/8 aprovados |
| Navegador — conectado | 28/28 aprovados |
| V1 — sync e testes | Cópias inalteradas; 46/46 aprovados |

**251 testes aprovados**, além de seis ensaios MySQL por asserções e builds. Schemas/caixas descartáveis restantes: zero. API/interface verificadas em 3001/5175, com `/api/v2/me` anônimo retornando 401. Google continua simulado nos testes, sem credenciais reais ou chamadas ao provedor.

## Ambiente persistente e teste conjunto

Aplicada `007` apenas em `amigo_oculto_v2_dev`, com usuário restrito. Todos os registros das tabelas preexistentes foram comparados privadamente antes/depois e preservados. Confirmado **zero sorteios persistentes executados pelo agente** após a migração; nenhum participante/conta fictício inserido no banco persistente, nenhum segredo ou par consultado/impresso. API reiniciada; URL continua **http://127.0.0.1:5175**.

Para testar com o titular:

1. Recarregar e entrar como organizador da família.
2. Preferir um **novo evento de teste**, com pelo menos dois confirmados (quatro para experimentar restrições), sem pendentes. Registrar recusas explicitamente.
3. Salvar **Inscrições encerradas** nas configurações.
4. **Preparar sorteio real → Revisar sorteio** e conferir nomes/exclusões. Pode parar nessa revisão sem salvar pares.
5. Se concordar com o congelamento, marcar confirmação, digitar **SORTEAR** e **Realizar sorteio real**.
6. Esperado: **Sorteio realizado · resultados não liberados**, com quantidade/data. Ninguém vê os pares nem recebe e-mail. Recarregar mantém a mesma execução; não tentar resetar/refazer por SQL.

O sorteio real de qualquer evento persistente fica para ação consciente do usuário; fixtures de automação não usam sua identidade ou sessão.

## Pendências

Liberação separada com autorização e validação de integridade, vínculo comprovado de participante/conta ou credenciais assistidas com escopo e revogação, resultados individuais, delegação de responsáveis, sugestões, visualização consciente, outbox de resultado, notificações externas, reset/resorteio seguro e demais pendências de M2. Não declarar M3 concluído ou habilitar produção.

## Refinamento de UX — encerramento junto ao sorteio (13/11/2026)

O titular confirmou ter gerado o sorteio e pediu reduzir a navegação até as configurações. A tela de restrições foi sinalizada para revisão posterior; não foi redesenhada neste ajuste.

- **Encerrar inscrições** agora está no painel **Preparar sorteio real**, com confirmação e cancelamento no local. Explica que bloqueia alterações nas pessoas, não confirma pendentes e não executa sorteio.
- Ao confirmar, usa o endpoint já existente de configurações, com versão atual, sem alterar nome, datas, fuso, valores ou instruções. Backend, autorização, CSRF, auditoria, política de pendentes e requisitos do sorteio continuam os mesmos; sem migração ou endpoint novo.
- Painel permanece aberto e detalhe/prévia são recarregados na nova versão. Confirmação de sorteio/checkbox/frase são limpos: encerrar nunca aciona o sorteio automaticamente nem reutiliza revisão anterior.
- Conflito entre abas, resposta perdida ou encerramento salvo seguido de falha de consulta exigem reconsulta, sem repetição automática. Cancelar não escreve nada; dados/regras/pessoas são preservados. Foco vai à confirmação, volta ao botão ao cancelar e segue para a revisão após sucesso.
- Playwright conectado: **34/34 aprovados** em desktop/celular emulado, incluindo os três novos casos (cancelar/encerrar sem sortear, conflito/resposta perdida e falha da revisão após salvar). Axe/foco/overflow verificados no atalho. API: 148 unitários e build aprovados; interface: 21 unitários e build conectado aprovados; `test:draw:mysql` descartável aprovado; V1: sync inalterado e 46 testes aprovados.

Nenhuma escrita ou consulta de pares no banco persistente foi feita para este refinamento. O sorteio já executado pelo titular não foi refeito, resetado, liberado ou inspecionado. Recarregar a interface local para usar o atalho em eventos ainda não sorteados.
