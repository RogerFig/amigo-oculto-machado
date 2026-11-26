# V2-M3 — liberação e consulta individual dos resultados

**Data:** 13/11/2026. **Status:** entrega incremental local, M3 parcial. Branch `v2.0`, sem commit/push/deploy ou alteração funcional da V1.

## Solicitação e decisão

Após executar seu sorteio e aprovar o atalho de encerramento das inscrições, o titular pediu priorizar liberação e consulta individual. Redesenho de restrições pausado. Perguntado especificamente sobre responsáveis não participantes, aprovou: **“Sim, com autorização explícita”**, por dependente/destinatário, individualmente revogável, sem afetar acesso próprio ou outras delegações.

## Entregue

- **Liberação separada:** painel do evento com revisão e frase `LIBERAR`. Organizador local e sessão revalidados na transação, versão/sorteio atual, integridade de confirmados/ausência de pendentes/completude/restrições. Liberação, estado `released`, revisão e auditoria atômicos; repetição segura da mesma versão de origem/atual não refaz sorteio. Não há desfazer liberação.
- **Concessão explícita:** acesso próprio permitido no cadastro ou responsável registrado para aquele dependente/evento, inclusive quem não participa. Nenhum link gerado pelo cadastro, sorteio ou liberação. Cada concessão cobre exatamente um participante para um destinatário.
- **Compartilhamento manual:** link privado exibido uma vez, com cópia/seleção e aviso para conferir destinatário. 256 bits, hash SHA-256 persistido, prazo provisório de 30 dias. Nenhuma mensagem externa ou outbox de resultado.
- **Rotação e revogação:** geração esperada impede emissão concorrente obsoleta. Novo link invalida o anterior e remove vínculo com conta. Revogação invalida ambos. Independência entre responsáveis/dependentes/próprio acesso. Não desfaz conhecimento de resultado já revelado.
- **Página pública isolada:** `/resultado#resultado=...`, sem inicializar listagens administrativas, segredo removido do endereço antes dos pedidos e mantido só em memória. Pedidos públicos omitem cookies; backend exige Origin exata/JSON e valida o bearer, não o papel da sessão. Querystrings recusadas; quota independente de 60 consultas/IP/15 min.
- **Revelação consciente:** contexto sem nome sorteado, checkbox de privacidade e botão de revelar. Abrir/inspecionar não grava uso. Revelação retorna somente um nome autorizado; falha na gravação de uso/auditoria não devolve resultado. Ocultar e invisibilidade da aba escondem o nome; não prometem apagar o que já foi visto. Novo fragmento na mesma aba descarta o contexto anterior.
- **Meus resultados:** vínculo explícito de link destinado à pessoa com conta existente, sessão recente de cinco minutos e CSRF. Não infere identidade por contato, nome, família, organização ou papel global; não cria conta. Outra conta não assume vínculo existente. Lista não contém nomes sorteados; cada resultado é revelado separadamente após nova autorização transacional.
- **Uso sem falsa identidade:** primeiro reveal por concessão/geração/canal. Link registra ator nulo; sessão identifica a conta, não identidade civil. Administração recebe somente metadados e indicadores históricos de revelação por canal, nunca nomes sorteados, tokens ou hashes.
- **Falhas seguras:** resposta perdida exige reconsulta antes de outra escrita, sem repetição automática. Link não recuperável pode ser substituído explicitamente. Resumo administrativo informa liberação; replay do sorteio original depois de liberar continua retornando a mesma execução sem novos pares.

## Modelo e limites de confiança

`008_released_individual_results` adiciona somente `result_releases`, `result_grants`, `result_views`; não altera migrações `001`–`007`. Chaves compostas preservam família/evento/execução/participante, unicidade por participante/destinatário e hash. Locks serializam liberação/emissão/revogação/consulta; auditoria integra todas as mutações.

Bearer é uma credencial ao portador: **posse não comprova identidade civil**. Quem o receber indevidamente pode consultar/vincular o escopo. O organizador que distribui credenciais e o operador de banco/host estão no limite de confiança; não é uma proteção contra eles. A interface administrativa não oferece visualização de pares nem vínculo automático a quem os emitiu.

O vínculo de conta já confirmado sobrevive à expiração do link de 30 dias, mas exige conta/sessão e família ativas, concessão não revogada/substituída, elegibilidade/integridade e liberação. Rotação/revogação retiram esse vínculo. O histórico de revelação administrativa é acumulado entre gerações; uso antigo não significa que o link novo foi utilizado. Retenção e prazo definitivos precisam de homologação.

## Validação reproduzível

| Verificação | Resultado |
|---|---|
| API `npm test` | 177 aprovados em 12 arquivos |
| API `npm run build` | aprovado, inclui scripts/testes na checagem de tipos |
| MySQL `test:mysql`, `test:email:mysql`, `test:google:mysql`, `test:management:mysql`, `test:restrictions:mysql`, `test:draw:mysql`, `test:results:mysql` | sete suítes aprovadas; cada uma remove apenas seu schema aleatório |
| Interface `npm test` | 23 aprovados |
| Interface `build`, `build:connected` | aprovados, artefatos separados |
| `test:e2e:connected` | 42 aprovados, desktop/celular emulados |
| `test:e2e` demonstração | oito aprovados |
| V1 `sync:admin` e `npm test` | sem mudança funcional, 46 aprovados |

Novo ensaio MySQL testa Origin/CSRF/papel local/sessão, acesso próprio/delegado e não participantes, negação por preliberação, inspeção sem escrita, ausência de inferência por papel, hash/escopo, prova recente de conta, expiração e suspensão. Exercita concorrência de release/emissão/revelação/revogação, rotação e perda de vínculo, independência de responsáveis, corrupção/pendências simuladas e rollback de **liberação, concessão, vínculo, revelação e revogação** por falha de auditoria. Falhas nunca imprimem pares/tokens.

Os oito novos casos conectados (quatro em cada viewport) cobrem página pública sem conta e vínculo explícito, responsáveis não participantes/rotação/revogação independentes, emissão com resposta perdida/link malformado e liberação com resposta perdida sem repetir ação. Axe/foco/overflow verificados nas telas de liberação/consulta. Isso não substitui aparelho real, leitor de tela ou auditoria de segurança de produção.

## Preservação e ambiente local

Aplicado **somente `008`** pelo comando explícito `db:migrate:local`, com configuração privada V2, depois das validações descartáveis. Preflight conferiu banco/usuário dedicados e checksums/histórico das sete migrações anteriores. Contagens e `CHECKSUM TABLE ... EXTENDED` das tabelas anteriores foram comparados **somente em memória**, antes/depois, sem projetar registros, pares ou segredos para a conversa. Histórico anterior permaneceu igual; três novas tabelas confirmadas vazias.

O sorteio já executado pelo titular foi preservado. **O agente não sorteou de novo, não liberou, não emitiu credenciais reais e não revelou ou inspecionou os pares.** Nenhum bootstrap/reprovisionamento, dado fictício persistente, importação V1 ou chamada externa foi usado.

API reiniciada em `http://127.0.0.1:3001`; interface em `http://127.0.0.1:5175`. Checagens anônimas: health/interface/rota `/resultado` 200 e `/api/v2/me` 401. Não foi usada a sessão do titular para testar.

## Roteiro para o titular

1. Recarregar **http://127.0.0.1:5175**, entrar e selecionar família/evento já sorteado.
2. Em **Liberação e acessos individuais**, conferir participantes/destinatários. Preparar cada link por **Autorizar acesso → Confirmar autorização e gerar link**, copiar imediatamente e compartilhar manualmente apenas com a pessoa indicada. Pode preparar antes de liberar: continua bloqueado.
3. Somente quando desejar disponibilizar: **Preparar liberação → LIBERAR → Liberar resultados**. Essa é uma ação real, não teste automático; não pode ser desfeita nesta entrega e não envia mensagens.
4. Destinatário abre seu link, confere a pessoa/evento e revela conscientemente. Sem conta funciona. Para conta existente, **Guardar este acesso na minha conta** → login recente → confirmar vínculo; depois usar **Meus resultados**.
5. Se precisar cancelar acesso: **Revogar acesso → Confirmar revogação**. Se perder link ou suspeitar compartilhamento: **Gerar novo link**, conferir aviso e redistribuir; o anterior e seu vínculo deixam de funcionar.

**Links `127.0.0.1` só funcionam nesta máquina**, não para participantes em outras máquinas/celulares. Não alterar origem para publicar ou apontar à V1 como atalho. Não abrir links alheios para conferir; testar consulta com o próprio acesso ou fixture descartável. Toda operação persistente real fica a cargo do titular.

## Ainda pendente

Onboarding/convites de participante com conta, sugestões de presentes e sua delegação, notificações externas/outbox de resultado, aprovação definitiva de duração/retenção, paginação/escala, homologação Google real, gestão de organizadores, reset/resorteio e publicação segura. Sem redesenho de restrições neste incremento. Não declarar M2/M3 completos nem produção habilitada.
