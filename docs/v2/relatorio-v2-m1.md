# Relatório — V2-M1: primeira entrega da fundação

**Data:** 10/11/2026  
**Status atual (11/11/2026):** parcial — senha, convite, criação administrativa, caixa local e Google opt-in implementados; homologação Google com credenciais reais, provedor externo e demais entregas ainda pendentes. As seções finais registram a evolução posterior à primeira entrega descrita abaixo.

## Escopo e autorização

O responsável aprovou o protótipo refinado e autorizou prosseguir, com imagem da família também na administração geral. Decisões de provisão inicial, criação/delegação de famílias e política de links permanecem abertas; esta entrega não cria regras implícitas para essas operações.

## Entregas

- Imagem da família na listagem global do protótipo, reutilizando a prévia selecionada pelo organizador. Família sem imagem usa iniciais. E2E atualizado para verificar a imagem, fallback e ausência de overflow.
- Aplicação independente `amigo-oculto-api/`: Node, TypeScript, Express 5 e mysql2. Nenhuma mudança de dependências ou entrypoint da V1.
- Configuração exclusivamente V2, local, sem fallback para `.env` ou URL de banco da versão estável. A versão inicial recusa produção e não aceita host remoto.
- Migração inicial com usuários, papéis globais, famílias, vínculos locais, eventos e sessões. Foreign keys, vínculos únicos e faixa de valor validada no banco.
- Migrador explícito: plano sem conexão; validação do nome da base real, lock em conexão dedicada, checksum e histórico ordenado. Em falha de DDL, marcador `running` bloqueia reexecução automática. Não promete rollback que o MySQL não oferece para DDL.
- API só inicia com schema completo; não executa migração no startup.
- Resolução de sessão por hash forte e consulta de estado/expiração/revogação a cada requisição. Nesta etapa, somente fixtures de testes emitem sessões; produto não possui login ou atalho de acesso.
- Leituras de perfil, famílias globais e contexto/eventos do organizador. Projeções não devolvem e-mail, tokens, referência privada de imagem ou dados de sorteio.
- Papéis independentes: organizador não acessa lista global; administrador global não herda organização; acumular papéis não amplia acesso a outras famílias. Acesso local indisponível/negado usa a mesma resposta `404`.
- READMEs, comandos e decisões atualizados no `AGENTS.md`, PRD e arquitetura.

## Arquivos principais

- `amigo-oculto-api/src/config.ts`, `src/server.ts` e `src/app.ts`.
- `amigo-oculto-api/src/db/{sql,migrations,migrate,cli}.ts`.
- `amigo-oculto-api/src/access/repository.ts`.
- `amigo-oculto-api/tests/` e `scripts/verify-mysql.ts`.
- `amigo-oculto-web/src/App.tsx`, `src/styles.css` e `e2e/prototype.spec.ts`.

## Validação

| Verificação | Resultado |
|---|---|
| API V2 — `npm test` | 18/18 testes aprovados |
| API V2 — `npm run build` | TypeScript aprovado |
| API V2 — `npm run db:plan` | Plano exibido sem conexão ao banco |
| API V2 — `npm run test:mysql` | Ensaio com MySQL 8 local em schema aleatório próprio aprovado; schema removido ao terminar |
| Interface — `npm test` | 11/11 aprovados |
| Interface — `npm run test:e2e` | 8/8 aprovados, desktop e celular emulado, incluindo imagem no painel global |
| Interface — `npm run build` | Tipagem e build aprovados |
| V1 — `npm run sync:admin` e `npm test` | Cópias inalteradas; 46/46 testes aprovados |
| Instalação da API | npm informou zero vulnerabilidades conhecidas no momento da instalação |

O ensaio MySQL executa migração e reexecução, FK, unicidade, faixa inválida, lock entre conexões, falha DDL persistida/bloqueada e requisições HTTP sobre repositório SQL real. Exercita também eventos de outra família, conta suspensa, família suspensa, membro sem papel de organizador, vínculo revogado e sessões revogadas/expiradas.

Não foram usados dados familiares reais, esquema local habitual, API estável ou banco remoto. A limpeza remove somente o schema criado pelo próprio ensaio. Credenciais locais administrativas são usadas apenas para esse teste descartável, nunca configuradas no servidor da aplicação.

## Limites e pendências

- V2-M1 **não está concluído**: Google, senha, link de login, convite de ingresso, emissão segura de cookies, CSRF para mutações e auditoria real ainda faltam.
- A interface continua protótipo em memória; não está conectada à API nova. O seletor de contextos não é autenticação.
- Banco V2 persistente e usuário local restrito ainda não foram provisionados. Não há contas reais ou primeiro administrador criado.
- Nenhuma importação de legado, migração de produção, suspensão real, envio de e-mail ou deploy.
- Upload de imagem só existe como prévia local no protótipo. Persistência, reprocessamento e acesso autorizado ao arquivo ainda faltam.
- Pessoas assistidas, inscrições, responsáveis, resultados, presentes e comunicações precisam de migrações e implementação nas etapas correspondentes.
- Endpoints de listagem têm limite inicial de 100 registros e não estão integrados ao produto; paginação e metas de escala serão definidas antes do uso real.

## Próxima etapa

Definir provisão do primeiro administrador e política de criação/convite de organizadores. Implementar ingresso exclusivamente por convite e autenticação, sem cadastro público ou herança indevida de permissões. Escolher adaptadores de identidade/e-mail após validar segurança e compatibilidade. Conectar painéis somente quando a autenticação e os controles reais estiverem prontos.

## Segunda entrega — identidade e criação administrativa

### Decisão recebida

**Somente o administrador geral pode criar famílias.** PRD e arquitetura atualizados. Organizadores convidados ficam limitados às famílias em que receberam papel, sem criação de novas famílias nem autoelevação global.

### Implementação

- Migração append-only `002_password_invitations_audit`, sem alterar o checksum da primeira: credenciais Argon2id, convites de organizador e auditoria mínima.
- Login por e-mail/senha para contas existentes, TTL de oito horas, nova credencial a cada login e revogação da sessão anterior quando fornecida. Cookie local HttpOnly/SameSite=Lax e hash da credencial no banco; conta desconhecida e senha errada recebem a mesma mensagem.
- Escritas com Origin local exata + JSON; escritas autenticadas exigem CSRF vinculado à sessão. Login/aceite público têm limitação de tentativas por IP, em memória e adequada apenas a esta fase local.
- Logout revoga a sessão em transação e limpa cookie somente após sucesso.
- Criação de família exclusiva do administrador, com rechecagem do papel dentro da transação; não atribui ao administrador o papel de organizador automaticamente.
- Convite de organizador por administrador, vinculado à família, com hash da credencial, sete dias de validade e uso único. Reemissão revoga anteriores não aceitos. A resposta sinaliza distribuição **manual local**; não há e-mail enviado ou página de aceite conectada.
- Aceite de nova conta cria usuário, credencial, vínculo, sessão e auditoria em transação. Conta existente exige login do titular do e-mail convidado; o convite não substitui sua senha nem vincula uma conta diferente.
- Comando `admin:bootstrap:local` solicita senha oculta e confirmação, verifica schema e usa lock/transação. Só provisiona o primeiro administrador; recusa promoção de usuário existente e nova execução quando administrador já existe. Não há endpoint de bootstrap.
- Auditoria transacional registra ator, ação, alvo, família e horário UTC, sem senhas, hashes de senha, credenciais de convite/sessão ou payloads sensíveis.

### Evidências desta revisão

- `npm test` na API: **32/32 aprovados**.
- `npm run build` na API: tipagem e compilação aprovadas.
- `npm run db:plan`: duas migrações listadas sem conexão; checksum da primeira preservado.
- `npm run test:mysql`: schema temporário local com fixtures, bootstrap único, login válido/inválido, criação administrativa, tentativa por organizador negada, convite aceito, dois aceites concorrentes (um `201`, outro `404`), convite expirado/revogado negado, conta existente protegida, aceite autenticado correspondente e logout aprovado.
- Falha de auditoria injetada por trigger **somente no schema descartável**: criação de família retorna erro sem persistir família; aceite retorna erro sem persistir conta nem consumir convite. Depois de remover a falha, o mesmo convite pode ser aceito normalmente.
- Restrições, migrações, lock concorrente, revogação/suspensão/expiração e isolamento da primeira entrega continuam exercitados. Schema de cada ensaio removido, inclusive nos ensaios iniciais que detectaram incompatibilidade de comandos transacionais/trigger com prepared statements; implementação/teste foram corrigidos e reexecutados com sucesso.
- Instalação de argon2/express-rate-limit: npm informou zero vulnerabilidades conhecidas no momento da instalação.

### Pendências atuais (substituem a lista inicial sobre login)

- Interface real de login/convite/administração ainda não conectada; protótipo permanece em memória.
- Google, link de login por e-mail, recuperação de senha e envio de convites ainda não implementados.
- Banco persistente V2 e titular do primeiro administrador ainda não configurados; somente contas fictícias em schemas temporários foram criadas.
- Antes de produção: HTTPS/cookies Secure, limitação distribuída de tentativas, provedor de identidade/e-mail, observabilidade sem segredos e homologação de ponta a ponta. A aplicação continua recusando execução de produção.
- Demais domínios, auditoria consultável no painel, upload persistente, migração legada e decisões de política em aberto permanecem pendentes.

**Próxima ação:** integrar o fluxo de acesso por senha/convite e a criação administrativa às telas, preservando uma demonstração separada para apresentação. Não criar contas reais ou executar publicação sem confirmação específica.

## Terceira entrega — interface conectada (11/11/2026)

### Entregas

- Interface com modo local autenticado `connected`, independente da demonstração padrão. Não há seletor de identidade nessa aplicação.
- Tela de login por senha, recuperação da sessão em recarga e logout com revogação real.
- Administração geral cria famílias e emite convites; organização lista somente suas famílias autorizadas e consulta eventos do contexto selecionado. Criar família não cria vínculo de organizador para o administrador.
- Convite para nova conta e aceite por conta existente, sem cadastro público. Token no fragmento é removido do endereço e mantido apenas em memória; também funciona ao abrir outro convite na mesma página.
- Cookie HttpOnly administrado pelo navegador; CSRF só em memória; cliente usa mesma origem via proxy de desenvolvimento, sem fallback para a API estável ou persistência de sessão em storage.
- Estados separados de carregamento, vazio, falha, sessão encerrada e mutação pendente. Formulários preservam dados não secretos em falha; reconsulta é exigida antes de repetir uma mutação cujo resultado não pôde ser confirmado.
- Contextos visuais usam nomes retornados pela API; não mostram perfis, famílias ou pares fictícios como dados reais. Imagens persistentes continuam pendentes e a interface conectada informa que usa iniciais nesta etapa.
- Build conectado não inclui os dados fictícios da demonstração; builds e artefatos de testes ficam separados.

### Validação executada nesta entrega

Testes de navegação completa usam MySQL real em schema temporário; cenários de falha usam interceptações explícitas no Playwright, sem simular banco como evidência de integração.

| Comando | Resultado final |
|---|---|
| API V2 — `npm test` | 33/33 aprovados |
| API V2 — `npm run build` | Tipagem de código, scripts/testes e compilação aprovadas |
| API V2 — `npm run test:mysql` | Ensaio isolado aprovado; schema próprio removido |
| Interface — `npm test` | 17/17 aprovados |
| Interface — `npm run build` e `npm run build:connected` | Ambos aprovados, diretórios separados |
| Interface — `npm run test:e2e` | 8/8 aprovados (demonstração) |
| Interface — `npm run test:e2e:connected` | 8/8 aprovados (dois fluxos completos reais e seis casos de falha de UI nos dois viewports) |
| V1 — `npm run sync:admin` e `npm test` | Cópias estáveis inalteradas; 46/46 testes aprovados |

Total: **112 testes aprovados**, além do ensaio MySQL por asserções e builds. Nenhum envio de e-mail, migração de dados legados ou publicação foi executado.

- Teste real: administrador entra, alterna entre áreas autorizadas, cria família, gera convite; outra sessão aceita/cria conta, consulta somente sua família, restaura sessão em recarga, sai e aceita um novo convite com a conta existente.
- Verifica cookie HttpOnly/SameSite, negação de acesso à API global para organizador, ausência de família não autorizada, retirada do fragmento e nenhuma falha de JavaScript nos fluxos.
- axe e ausência de overflow em desktop 1440×1000 e celular emulado 390×844, nas telas de acesso, administração com convite e organização.
- Falhas: lista indisponível não vira vazia; retry recupera; sessão encerrada remove contexto; convite malformado é rejeitado; senha incorreta não navega; erro de gravação mantém nome e bloqueia nova tentativa até reconsulta.
- No desenvolvimento dos testes, corrigida abertura de convite por navegação de fragmento na mesma página. Separados diretórios de artefatos, após execução paralela das duas suítes revelar colisão de arquivos de trace; não era falha funcional do protótipo.

### Pendências atuais

- Google, login por link de e-mail, recuperação de senha e envio automático de convites.
- Provisionamento de banco V2 persistente/usuário restrito e confirmação do titular do primeiro administrador. Nada real foi provisionado nesta entrega.
- Gestão de organizadores/suspensões via painel, consulta de auditoria, paginação, upload persistente e demais domínios do PRD.
- Testes de leitor de tela e aparelho físico, homologação de produção, migração de legado e deploy, todos ainda fora da execução desta entrega.

**Próxima ação:** completar os métodos de acesso e as integrações de identidade/e-mail do V2-M1. Não declarar o marco concluído nem publicar a aplicação conectada como produto pronto.

## Quarta entrega — link de e-mail e recuperação local (11/11/2026)

### Entregas

- Métodos de acesso divulgados por capacidades públicas: senha e, quando configurada, caixa local. Google permanece indisponível, sem botão que simule integração inexistente.
- Migração `003_email_access_outbox`, sem modificar checksums anteriores: credenciais de login/recuperação, fila criptografada e ator anônimo correto na auditoria de pedidos.
- Pedidos para contas existentes/ativas com resposta genérica para conta desconhecida, suspensa ou falha operacional, intervalo mínimo de um minuto por conta/finalidade, tempo mínimo de resposta e limite compartilhado por IP.
- Token aleatório forte com hash, finalidade, expiração de 15 minutos desde o pedido, revogação de anteriores e consumo único sob lock. Não aceita criação livre de conta, troca de finalidade ou repetição.
- Recuperação com Argon2id, auditoria e revogação de sessões/links da conta em transação. Revalidação do hash no login fecha corrida entre senha verificada e recuperação concluída.
- Caixa de desenvolvimento sem transporte externo: envelope autenticado AES-256-GCM na fila, chave explícita fora do banco, diretório privado e arquivos sem sobrescrita. Worker local com validação, `SKIP LOCKED`, três tentativas, reentrega idempotente de gravação completa e códigos de falha fixos.
- Telas de solicitação, confirmação de link e nova senha. Visita/reload não autentica nem altera senha; a confirmação exige ação da pessoa. Fragmentos são removidos e não ficam em storage; código consumido é descartado antes de revalidar sessão.
- Mailbox não é exposta por HTTP. Testes leem arquivos privados do lado Node e verificam negação de acesso via Vite. Arquivos e schemas do ensaio são removidos ao terminar.

### Evidências

- Ensaios de navegador nos dois viewports: solicitar link → ler somente a caixa privada fictícia → visitar/recarregar sem consumir → confirmar login → rejeitar repetição sem destruir sessão válida → recuperar senha → negar senha antiga → entrar com a nova.
- Ensaios MySQL/filesystem: respostas genéricas, cooldown, envelope sem segredo legível, reentrega sem arquivo duplicado, consumo concorrente, finalidade/expiração, links substituídos, rollback de pedido/reset em falha de auditoria, sessões revogadas somente na conta-alvo e login com hash antigo rejeitado após reset.
- Falhas locais de entrega são limitadas e não registram o erro bruto. Diretório compartilhado e symlink são recusados; conteúdo anterior diferente é preservado.
- Fixture de navegador tem teto maior apenas para executar a suíte longa; testes unitários continuam comprovando dez tentativas/15 minutos no servidor normal.

| Verificação final desta revisão | Resultado |
|---|---|
| API V2 — `npm test` | 44/44 aprovados |
| API V2 — `npm run build` | Tipagem de código, testes/scripts e compilação aprovadas |
| API V2 — `npm run test:mysql` | Ensaio de migrações, isolamento, senha/convite e auditoria aprovado |
| API V2 — `npm run test:email:mysql` | Ensaio de e-mail, filesystem, recuperação e concorrência aprovado |
| Interface — `npm test` | 18/18 aprovados |
| Interface — builds da demonstração e conectado | Ambos aprovados |
| Interface — `npm run test:e2e` | 8/8 aprovados |
| Interface — `npm run test:e2e:connected` | 10/10 aprovados, incluindo quatro fluxos reais e seis cenários de falha nos dois viewports |
| V1 — sincronização administrativa e `npm test` | Cópias inalteradas; 46/46 aprovados |

**Total: 126 testes aprovados**, além dos dois ensaios MySQL por asserções e builds. axe não detectou violações nas regras A/AA selecionadas nas novas telas de confirmação/recuperação; isso não substitui avaliação humana, leitor de tela ou aparelho físico. Solicitação HTTP ao arquivo privado foi recusada pelo Vite (403), sem conteúdo da mensagem.

### Limites e próximos passos

- **Nenhum envio externo, provedor contratado, chave real, administrador real, alteração de produção ou migração legada.** Banco persistente continua não provisionado.
- A caixa local contém credenciais em texto para simular a entrega ao destinatário: é privada e ignorada, não uma funcionalidade para administrador ler acessos alheios. Não publicar, compartilhar ou criar rota HTTP para esses arquivos.
- Worker atual não é transporte de produção; antes de rede, decidir provedor, domínio/remetente, custos, consentimentos e retenção, implementar lease/idempotência e monitoramento adequados. Google ainda depende de integração OAuth e credenciais apropriadas.
- Convites de organizador continuam manuais. A fila desta entrega atende acesso/recuperação, não eventos, lembretes, resultados ou distribuição de convites.
- Arquivos parciais, troca de chave e expurgo local exigem intervenção cuidadosa; nenhum reparo que sobrescreva arquivos foi automatizado.
- V2-M1 permanece parcial. Próxima ação: integração segura do Google e escolha/configuração do transporte real de e-mail, sem vinculação automática por coincidência de endereço.

## Quinta entrega — Google opt-in (11/11/2026)

### Entregas

- Adaptador `google-auth-library` oficial no servidor. Authorization code, PKCE S256, nonce e state vinculados a cookie de navegador HttpOnly/Lax de dez minutos.
- Migração append-only `004_google_identity_flows`: identidade externa independente de usuário/papéis e tentativa OAuth única com hashes de state/browser binding e contexto criptografado. Envelope criptográfico extraído para módulo comum, preservando o formato da fila de e-mail.
- Configuração explícita e desabilitada por padrão: cliente web Google e chave de contexto locais; callback derivado da origem aprovada. Não há endpoint/issuer arbitrário nem credenciais de teste como fallback.
- Login só para Google já vinculado. Coincidência de e-mail não cria/une contas, mesmo em convite válido se já houver conta local sem vínculo.
- Vinculação explícita da própria conta com CSRF, login recente de até cinco minutos e mesma sessão ativa ao retornar. Logout, recuperação, troca de sessão, conflito ou tentativa de substituir identidade interrompem vínculo.
- Nova conta via Google exige convite válido e e-mail verificado correspondente. Conta, identidade, organização local, aceite, sessão e auditoria são atômicos; não concede administração geral.
- Interface mostra Google quando habilitado, valida destino de navegação, identifica conta que será conectada e reconsulta sessão/estado real após callback. Marcador de retorno não concede acesso.
- Tokens Google/codes não são persistidos nem devolvidos ao JavaScript da aplicação. Erros de SDK são normalizados; query/stack do proxy de autenticação são redigidos. Não há log de credenciais.
- Sessões recém-criadas passaram a gravar data UTC explícita, tornando a prova de acesso recente independente do timezone do MySQL.

### Evidências e limites dos testes

- Adaptador: JWTs RSA com certificado fictício e **SDK real** validam assinatura/issuer/audience/tempos; casos de nonce/azp/e-mail não verificado e algoritmo inválido são rejeitados. Troca de code/certificados é interceptada: nenhuma chamada Google.
- HTTP: Origin/CSRF, cookie curto e restrito ao callback, cookies duplicados rejeitados, retorno fixo sem erro/code, não exposição de subject e ausência de rota do simulador no app normal.
- MySQL descartável com **provedor simulado**: state/cookie inválidos e replay sem exchange, prova trocada, sessão revogada/antiga, vínculo explícito, conflitos, conta desconhecida sem signup, convite/e-mail correspondente, rollback de auditoria, aceite concorrente e suspensão.
- Navegador desktop/celular emulado: provedor mostra “Simulador local de Google OAuth”; coincidência de e-mail é recusada, senha permite vínculo explícito, Google posterior autentica, novo convidado recebe apenas organização local, cookie de fluxo é removido. Axe e escopo de famílias foram verificados.
- `npm install google-auth-library` e tipos Node da interface informaram zero vulnerabilidades conhecidas no momento da instalação. Aviso de dependência transitiva depreciada (`node-domexception`) não altera a validação: não foram feitas substituições forçadas de dependências.

| Verificação final | Resultado |
|---|---|
| API V2 — `npm test` | 55/55 aprovados |
| API V2 — `npm run build` | Tipagem de aplicação/scripts/testes e compilação aprovadas |
| API V2 — ensaios `test:mysql`, `test:email:mysql`, `test:google:mysql` | Três ensaios isolados aprovados; schemas próprios removidos |
| Interface — `npm test` | 21/21 aprovados |
| Interface — builds da demonstração e conectado | Ambos aprovados |
| Interface — `test:e2e` | 8/8 aprovados |
| Interface — `test:e2e:connected` | 14/14 aprovados, incluindo OAuth simulado nos dois viewports |
| V1 — `sync:admin` e `npm test` | Cópias inalteradas; 46/46 aprovados |

**Total: 144 testes aprovados**, além de três ensaios MySQL por asserções e builds. Os testes Google não usaram a rede do provedor. Axe não detectou violações nas regras selecionadas na área de vínculo; não é certificação integral de acessibilidade.

### Pendências para aceite real

**Nenhuma credencial Google real foi criada/configurada, nenhuma conta Google foi acessada e nenhum serviço externo foi chamado nos ensaios.** Essa entrega implementa o fluxo, mas não afirma homologação no Google. O responsável deve configurar cliente/consentimento/callback/test users aprovados em ambiente local/homologação e validar o fluxo real, inclusive cancelamento, cookies, branding e consentimento atual.

Antes de publicação: HTTPS/cookies Secure, logs sem query de callback, retenção/expurgo de tentativas, rate limit distribuído compatível com famílias no mesmo IP, gestão segura de desvinculação/substituição de métodos e demais pendências do marco. Envio real de e-mail ainda precisa de escolha/aprovação do provedor e implementação apropriada; nenhum serviço foi contratado ou publicado.

## Preparação do ambiente conectado persistente — 12/11/2026

Preparação local autorizada pelo usuário, sem publicação ou alteração da V1:

- Adicionado `local:setup`: plano sem conexão por padrão; `--apply` cria somente infraestrutura nova em `127.0.0.1:3306`, recusando arquivo/configuração, schema ou usuário já existentes. Usa lock exclusivo e preserva estado parcial, sem remoção/reset automáticos.
- Criados `amigo_oculto_v2_dev` e `amigo_oculto_v2_local`@`127.0.0.1`, com privilégios de desenvolvimento/migração somente sobre a base exata. Underscores do GRANT são escapados quando o MySQL os interpreta como curingas. Credenciais administrativas não foram copiadas para a aplicação.
- `.env` ignorada criada com modo 0600, credenciais/chaves aleatórias internas não impressas, origem exata `http://127.0.0.1:5175`, caixa local habilitada e Google desabilitado. Diretório `.local-mail/` verificado em 0700, sem exposição HTTP.
- Quatro migrações aplicadas com o usuário restrito. Confirmados histórico completo, zero contas e recusa de leitura da base V1. Não foram importadas pessoas ou dados legados.
- API e interface conectada iniciadas em 3001/5175: health e interface 200, `/api/v2/me` anônimo 401, capacidades indicando senha/e-mail local e Google desabilitado.
- Build da API e 55 testes unitários aprovados após adicionar o setup.

**Ação do titular:** executar `npm --prefix amigo-oculto-api run admin:bootstrap:local` na raiz, em terminal interativo, para definir nome/e-mail e senha oculta (15–128 caracteres). Nenhum administrador real foi cadastrado pelo agente. Depois, testar login, criação de família e convites manuais em `http://127.0.0.1:5175`.

E-mails de acesso/recuperação continuam exigindo `mail:deliver:local` e leitura privada dos arquivos, sem envio externo. Google real depende de credenciais aprovadas. Cadastro de eventos/participantes, sorteios/resultados e armazenamento de imagem ainda não estão conectados; a demonstração separada não é evidência desses fluxos persistentes.
