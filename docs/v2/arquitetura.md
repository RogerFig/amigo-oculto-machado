# V2-M0 — decisões iniciais de arquitetura

Data: 10/11/2026. Base: PRD 2.0 aprovado, autorização para mudanças estruturais e inspeção do código atual.

## 1. Interface nova, implementação incremental

**Decisão:** React + TypeScript + Vite em `amigo-oculto-web/`, independente das aplicações estáveis. Não introduzir workspace nem modificar o deploy existente neste marco.

**Motivo:** formulários condicionais, múltiplos papéis, contextos de família/evento, listas e estados de revelação já justificam componentes e tipagem. A interface estática atual não possui framework para simplesmente atualizar. A nova base evita ampliar scripts globais e duplicação de HTML, preservando as duas aplicações existentes enquanto o produto novo amadurece.

**Alternativas:** continuar HTML/JS tem menor custo inicial, mas aumenta complexidade de estado e repetição nesta evolução. Framework full-stack/SSR pode ser útil futuramente, porém as áreas são privadas e não exigem SEO; não há necessidade demonstrada de um servidor adicional de renderização agora. Componentes simples e CSS próprio evitam uma biblioteca visual grande antes de validar o design.

**Custo:** nova ferramenta de build e dependências. Controlar com lockfile, testes de comportamento e build com verificação de tipos. Não alegar ganho de desempenho só por trocar framework.

## 2. UX antes de integração

O protótipo usa estado em memória e dados fictícios. O seletor de contextos não implementa identidade ou autorização. Nenhuma credencial, dado real, API ou banco é acessado.

Direção visual inicial: superfícies claras, verde escuro, títulos editoriais e linguagem acolhedora. Conteúdo primeiro, sem animação de revelação obrigatória, fontes remotas, trackers ou imagens externas. Foco visível, navegação por teclado, links de salto, rótulos e ações com tamanho de toque adequado acompanham a implementação.

Fluxos prioritários: organizador inclui pessoas sem conta; dependente com múltiplos responsáveis; liberação separada da revelação; participante alterna resultado próprio/dependente; administrador geral tem visão operacional sem segredos. O responsável aprovou o protótipo refinado, com menu recolhido em celular e imagem da família também na administração geral. Esse aceite não substitui testes com usuários idosos ou aparelho real.

## 3. Backend — fundação inicial V2-M1

Adotados Node >=22.22.2, Express 5, TypeScript e mysql2 em `amigo-oculto-api/`, separados da V1. Migrações SQL explícitas com histórico, checksums, lock e marcador de falha. Express/Sequelize existentes não foram alterados nem conectados ao protótipo.

SQL parametrizado no adaptador de persistência, atrás de uma interface de repositório. Para o núcleo inicial, permite controlar constraints e projeções sem depender de sincronização automática de ORM. Sequelize continua somente na V1. A escolha evita atualizar a persistência antiga enquanto remodelamos os domínios; exige disciplina de revisão de SQL e testes MySQL reais, já introduzidos.

A API oferece leituras autenticadas de identidade, famílias globais e eventos da família organizada. Após confirmação de que só o administrador geral cria famílias, foram adicionados login por senha, aceite de convite, criação administrativa, auditoria transacional e bootstrap local restrito. Sessões opacas são resolvidas por hash no banco a cada requisição. A interface `connected` integra esses fluxos, Google opt-in e link/recuperação por caixa local. Google ainda exige homologação com credenciais reais; entrega externa de e-mails/convites não foi integrada. A demonstração padrão continua separada e não é cliente autenticado.

Reaproveitar a lógica pura de matching em `amigo-oculto-back/draw/assign.js` se os testes continuarem demonstrando integridade; remodelar a persistência para evento/execução em vez das tabelas globais atuais. Preservar matching não implica preservar o modelo global de participantes ou as flags de resultado.

Domínios: identidade e convites; famílias e papéis; pessoas e inscrições; responsáveis; eventos e restrições; sorteios e liberação; presentes; comunicações; auditoria. Começar como monólito modular, não microserviços.

## 4. Segurança e topologia pretendida

- Servir interface e API sob a mesma origem na 2.0, via arquivos estáticos/reverse proxy; reduz complexidade de cookies entre sites. Homologar isso antes do deploy; não alterar a topologia estável agora.
- Sessão revogável no servidor, cookie HttpOnly, Secure em produção, política SameSite compatível e proteção Origin/CSRF para mutações. Não armazenar credenciais de sessão em localStorage.
- Toda autorização por recurso será no servidor, considerando papel global separado do vínculo por família/evento. Papel global não lê pares, credenciais assistidas ou presentes privados.
- Google, senha e link de login devem convergir para identidade comprovada; vinculação de contas não pode se basear apenas em e-mail coincidente. Login não substitui convite de ingresso.
- Links assistidos serão credenciais fortes com escopo e revogação; seu armazenamento/recuperação será definido junto à política de reemissão. Não reutilizar tokens de login, convite ou edição de presentes.
- O resultado exige execução válida **e** liberação, inclusive para acesso autenticado ou assistido. Liberação e tarefas de comunicação precisam de consistência transacional.
- Administrador inicial deve ser provisionado por procedimento restrito, sem cadastro público ou senha compartilhada. Titular e execução real ainda pendentes.
- Mecanismo local agora disponível: comando interativo com senha oculta, lock e transação, que só cria o primeiro administrador e recusa promoção de conta existente. Titular e execução real ainda pendentes; somente fixtures foram provisionadas nos ensaios.
- Senhas locais: Argon2id (memória 19 MiB, duas iterações, paralelismo 1), entre 15 e 128 caracteres. Login não revela existência da conta; conta desconhecida usa verificação de hash fictício. Limite de tentativas em memória somente para desenvolvimento, a substituir por controle compartilhado antes de produção.
- Origin local exata e JSON para escrita, mais CSRF por sessão em operações autenticadas. Convite não troca senha de conta existente; aceite por conta já cadastrada requer sessão do titular do e-mail convidado. Tokens de convite são de uso único com validade, hash e reemissão que revoga anteriores.

## 5. Dados e evolução

Criar migrações explícitas e versionadas antes de qualquer transformação de dados. O `sequelize.sync()` atual não é estratégia de migração da 2.0. Modelo separará conta, pessoa, inscrição, grupo, evento e atribuição de sorteio. Responsáveis são autorizações por dependente/evento, não contas compartilhadas.

Plano a detalhar: importar cópia dos dados legados para família/evento legados; manter IDs mapeados, pares e vínculos; preservar URLs públicas com resolução compatível quando aprovado. Não criar colunas/tabelas ou alterar a base habitual neste marco. Reversão de código não substitui restauração de dados.

## 6. Comunicações

Somente e-mail automático; WhatsApp removido do planejamento. Separar outbox transacional de processamento de envio. Retentativas limitadas, idempotência, status do provedor, lembretes canceláveis e logs sem tokens. Escolha de provedor/remetente depende de domínio, orçamento, consentimentos e aprovação. Links assistidos continuam copiáveis para compartilhamento manual.

## 7. Gates antes do M1

1. Validar protótipo e fluxos com o responsável, especialmente participação assistida e dependentes — **aceite recebido**.
2. Provisão inicial com comando local disponível; **criação de famílias somente pelo administrador geral confirmada**. Titular real e eventual delegação adicional de organizadores ainda pendentes.
3. Definir política de suspensão, links assistidos e recuperação/reemissão.
4. Estimar escala e confirmar recursos/isolamento da homologação e hospedagem; não presumir que branch garante isolamento.
5. Registrar escolha de migrações, sessão e bibliotecas de autenticação após verificar compatibilidade e suporte.

Escolha do provedor de e-mail pode bloquear a integração real sem impedir testes locais com adaptador falso. Regras de presentes, prazo e acesso de responsável não participante permanecem no registro de decisões do PRD; não convertê-las silenciosamente em requisitos aprovados.

## 8. Integração da interface — 11/11/2026

- Modo `connected` separado da demonstração por configuração de build. A versão conectada não contém os dados fictícios da demonstração no JavaScript compilado; seu fluxo é alimentado exclusivamente por respostas da API.
- No desenvolvimento, navegador usa `127.0.0.1:5175` e proxy para API `127.0.0.1:3001`, sem mudar Origin. Frontend não recebe nem guarda a credencial de sessão: o cookie é HttpOnly; CSRF fica somente em memória e é recuperado por `/api/v2/me` após recarregar.
- Nova rota `/api/v2/my/families` filtra no servidor pelo usuário da sessão, família ativa, papel de organizador e vínculo ativo, sem herdar acesso do papel global.
- Convite de uso único é transportado em fragmento, não querystring. É removido do endereço antes das consultas iniciais e guardado somente em memória. Abertura de outro convite na mesma página é tratada por `hashchange`. Recarregar antes de aceitar exige reabrir o link original; não guardar credencial em localStorage/sessionStorage como conveniência.
- Falhas de listagem são distintas de lista vazia, não mantêm dados de outro contexto e permitem nova consulta. Falhas de mutação com resultado incerto exigem reconsulta antes de nova tentativa na tela. Não há retry automático de POST nem garantia de idempotência para requisições arbitrárias fora da interface.
- Build e artefatos de teste são independentes: `dist/` vs. `dist-connected/`, `test-results/` vs. `test-results-connected/`. Fluxo conectado tem ensaio de navegador→proxy→API→MySQL real em schema descartável; casos de falha de UI usam interceptação explícita de respostas.
- Fixture não lê configuração de produção ou `.env`, não reusa serviços existentes, não provisiona pessoas reais e é encerrada com limpeza do schema próprio. Não disponibilizar suas credenciais fictícias como acesso do produto.

## 9. Acesso por e-mail e recuperação local — 11/11/2026

Migração append-only `003_email_access_outbox`: credenciais de finalidade específica e hash único, outbox com payload AES-256-GCM e auditoria com ator nulo para pedidos anônimos (não afirmar que o dono do e-mail fez o pedido). Criação de credencial, cancelamento da anterior, fila e auditoria acontecem na mesma transação.

Somente contas existentes e ativas: nenhuma rota pública cria conta por conhecer um e-mail. Resposta genérica inclusive em falha parcial de gravação, tempo mínimo de resposta, cooldown por conta/finalidade e limite compartilhado por IP. Uso único com lock, validade de 15 minutos desde o pedido e finalidade que impede usar token de login como recuperação.

Recuperação atualiza Argon2id e revoga links/sessões da conta em transação; não autentica automaticamente. Login por senha revalida o hash sob lock antes de gravar sessão, impedindo que verificação antiga em corrida com recuperação crie sessão depois da troca.

O worker atual é deliberadamente de **filesystem local**, não SMTP/HTTP: mantém lock curto com `SKIP LOCKED`, valida credencial/conta, limita tentativas e não duplica gravação completa em reentrega. Diretório 0700, arquivos 0600, sem sobrescrita diferente ou symlinks; arquivos parciais precisam de inspeção, não reparo destrutivo automático. Payloads legíveis só na caixa local privada, nunca endpoint público. Chave separada do banco e sem default; modo desabilitado por padrão. Não adaptar o lock para rede: provedor real precisa de lease/idempotência/monitoramento próprios e aprovação de domínio/custos/retenção.

Frontend lê capacidades públicas, oferece métodos somente se habilitados e remove credenciais dos fragmentos de acesso/recuperação. Confirmação de login/reset é explícita: visita, reload ou robô não consome link. Credencial consumida é descartada antes de revalidar a sessão, permitindo recuperação de erro de rede sem tentar reutilizar o link. Vite nega caixas privadas mesmo por `/@fs`.

## 10. Google opt-in — 11/11/2026

SDK oficial `google-auth-library` no backend, sem script Google, tokens OAuth ou client secret no frontend. Code flow com PKCE S256/nonce/state, cookie de navegador HttpOnly/Lax restrito ao callback, tentativa única de dez minutos e contexto criptografado por chave independente. Audience/issuer/assinatura/expiração são validados pelo SDK; adaptador restringe RS256, nonce, azp e e-mail verificado. Não persistir access/refresh/ID token nem code.

Migração `004_google_identity_flows` separa identidade externa `provider+subject` de usuário e dos papéis por família. Login sem vínculo não cria conta, mesmo com e-mail coincidente. Vínculo exige sessão recente (cinco minutos) + CSRF na origem exata e a mesma sessão ainda válida ao concluir. Novo cadastro exige convite válido, e-mail Google verificado correspondente e transação única para conta, identidade, papel local, aceite, sessão e auditoria. Não conceder papel global por claims.

Sessões novas usam `created_at` UTC explícito, para a prova recente ser independente do timezone MySQL. Substituição/transferência de identidade é recusada; desvinculação e gestão de métodos precisam de fluxo próprio antes da publicação. Recuperar senha revoga sessões, mas não remove uma identidade Google já legitimamente vinculada.

Frontend só mostra métodos configurados, permite conectar apenas a própria conta e valida URL de navegação. Retorno traz somente status fixo, nunca credenciais; sessão real é reconsultada no servidor. Proxy de desenvolvimento redige query/stack de erros de autenticação antes do logger padrão. Produção ainda exige HTTPS, cookies Secure, logs de reverse proxy sem query de callback, retenção de tentativas e controle distribuído de abuso.

Validação em camadas: JWT RSA com SDK real/certificados fictícios e sem rede; domínio com MySQL real + provedor simulado; navegador com simulador local explicitamente identificado. O simulador só é registrado no entrypoint de fixture e aceito no frontend `connected-e2e`, não por configuração do servidor normal. Essa evidência não substitui consentimento e callback reais no Google; nenhuma credencial foi criada ou usada nesta entrega.

**Prosseguimento autorizado:** após aprovar o protótipo, o responsável autorizou avançar e confirmou criação de famílias exclusiva do administrador geral. Implementados no backend local ingresso por convite de organizador e criação administrativa com controles e auditoria. Não foi adotado padrão implícito para delegação de convites por organizadores, acesso de responsável não participante ou efeitos de suspensão nos links assistidos. Operações relacionadas a essas decisões continuam não implementadas.

## 11. Gerenciamento de eventos e participação — 12/11/2026

Após o responsável testar admin → família → convite → aceite e apontar ausência de gestão, foi autorizado prosseguir com eventos e participantes. A migração append-only `005_event_management` inclui pessoas familiares reutilizáveis, snapshots por evento, relações de responsáveis com FKs compostas e revisão otimista do evento inteiro. Conta, contato, papel de organizador e participação seguem conceitos distintos; não vincular usuários automaticamente por e-mail de contato.

Escritas parametrizadas no módulo `src/management/` repetem autorização local sob lock e persistem dados, revisão e auditoria em uma transação. Lock da família serializa quotas e alterações; revisão rejeita concorrência de telas antigas. Consultas de detalhe retornam configurações e pessoas de forma consistente. Configuração de evento usa `@js-temporal/polyfill` para interpretar horário local no fuso IANA e rejeitar DST ambíguo/inexistente; UTC no banco, apresentação no fuso do evento.

Política inicial segura: participantes só mudam em rascunho/inscrições abertas e antes do prazo. Reabertura/prorrogação é explícita; não há bypass tardio. Confirmados, pendentes e recusados são distintos e a assistência registra ator/data. Limites locais provisórios de 100 eventos, 500 pessoas/evento e 1.000 pessoas salvas/família não substituem paginação e dimensionamento. Após sorteio, nenhuma escrita de gestão é permitida aqui.

Relações de responsáveis são específicas por evento, várias por dependente, sem obrigar participação do responsável no sorteio ou criar restrições implícitas. Nesta entrega são **cadastro preparatório**, sem credencial ou acesso a resultados/sugestões; decisões finais de autorização para responsáveis não participantes continuam pendentes. Preferência de acesso próprio é armazenada separadamente. A interface apresenta explicitamente essa limitação.

Remoção de pessoa só no evento e apenas se não cuida de dependentes. Selecionar alguém da lista familiar cria snapshot separado; não propaga contato/nome para outros eventos, não inscreve automaticamente ninguém e não herda concessões de responsáveis. Revogar uma relação não altera as demais; edição sem mudar a relação preserva concessão original. Contratos/testes e limites da entrega em `relatorio-v2-m2.md`.

O ambiente persistente V2 recebeu a migração após os ensaios descartáveis, com comparação privada dos registros preexistentes. O titular informou ter criado seu administrador e validado família/convite; o agente não cadastrou sua identidade, não leu senha e não usou sua sessão. Não houve migração/importação da V1 nem implantação remota.

## 12. Restrições e viabilidade — 13/11/2026

Fluxo de gerenciamento testado e aprovado pelo responsável; autorizada continuidade. Migração `006_event_restrictions` append-only, com chaves compostas para ambos os extremos no mesmo evento e proibição de si para si. Contrato de mudança direcional, recíproca e modelos de duas/até vinte pessoas. Prévia sem escrita; aplicação revalida autorização, revisão e quota na transação de dados/auditoria. Inserções duplicadas são deduplicadas, remoção preserva direções não solicitadas e alteração de pessoas não apaga regras silenciosamente.

`src/management/restrictions.ts` contém validação de contrato, plano de diff e verificação determinística de existência de matching completo entre confirmados. Hopcroft–Karp retorna somente status/contagens; matching interno não é persistido, logado ou exposto. Não importa a API ou código runtime da V1. A geração aleatória e persistência transacional de pares continuam em etapa futura, com revalidação obrigatória do mesmo snapshot/revisão e dos estados de inscrição.

Verificação/aviso são relativos à revisão atual, não promessa de sorteio realizado, prontidão ou resultado liberado. Pendentes/recusados ficam fora; regras correspondentes ficam salvas/inativas. Uma proposta impossível só persiste com alerta explicitamente reconhecido, para permitir configuração intermediária, sem permitir sorteio inválido. Confirmações, regras e cadastro continuam separados. Inscrições encerradas bloqueiam pessoas, não preparação de restrições anterior ao sorteio; após sorteio o módulo de gestão não pode alterá-las.

Limite local de 2.000 direções/evento, até 380 por modelo de mesma casa, reuso de revisão otimista e serialização por família. Busca/listagem limitada na UI evita renderização irrestrita; isso não homologa escala/paginação de produção. Casais/residências/responsáveis não geram regras sem escolha e prévia; modelos guardam somente regras, não atributos pessoais adicionais.

Testes: todos os 4.096 grafos direcionais entre quatro pessoas contra busca exaustiva, caso de impossibilidade global com opções locais, limite de 500 pessoas; domínio/HTTP/FKs/rollback em MySQL descartável e navegador com resposta perdida, prévia obsoleta, foco/teclado e Axe. Migração aplicada apenas no banco local V2, preservando privadamente todos os registros anteriores.

## 13. Sorteio privado transacional — 13/11/2026

Solicitação do responsável: preparar o sorteio para testar junto. Entrega inicial deliberadamente separa cálculo/persistência de liberação/acesso, que dependem das credenciais e vínculos de participantes ainda não disponíveis. Não executar sorteio com pessoas persistentes para validar código; somente fixtures aleatórias descartáveis, deixando ação real para o titular na interface.

`007_private_event_draws` adiciona execução única por evento/solicitação, snapshots dos confirmados e pares com duas FKs compostas para a mesma execução/inscrição. Serviço exige inscrições encerradas, no mínimo dois confirmados, zero pendentes e matching possível. Recusados e responsáveis fora do sorteio são excluídos explicitamente na revisão. Prévia relativa à revisão não escreve dados ou auditoria; confirmação usa UUID e frase exata `SORTEAR` sem aceitar lista de participantes/pares/seed do browser.

Núcleo `src/draw/matching.ts` compartilha Hopcroft–Karp com a avaliação determinística; o sorteio usa shuffle criptográfico de ordem/opções. Validação independente da atribuição antes de persistir. Não há promessa de uniformidade entre todas as soluções. Transação serializa família/evento e revalida também sessão sob lock (não apenas principal resolvido pelo middleware), elegibilidade, revisão e restrições. Cabeçalho/snapshots/pares/estado/revisão/auditoria são atômicos; inserções em lote evitam uma query por par.

Idempotência retorna o mesmo resumo para a mesma solicitação/revisão/ator ainda autorizado, sem sortear novamente. Solicitações diferentes para o evento já sorteado são recusadas. Leituras verificam contagens armazenadas e não certificam sorteio parcial. Não existe endpoint de exposição de pares, reset/refazer, liberação ou resultado: UI recebe só metadados e informa resultados bloqueados. Banco e operador do host continuam no limite de confiança; não habilitar logging de SQL/resultados.

UI exige confirmação de revisão e frase consciente, explica irreversibilidade nesta etapa, destaca falta de liberação/acesso individual e marca consultas antigas como desatualizadas após conflito/falha. Resultados não entram em logs, auditoria, resposta administrativa, nomes de URL ou outbox. O próximo fluxo deve validar credencial ou vínculo explícito da pessoa e liberação em toda leitura de resultado; preferência de acesso próprio/responsável não é prova de autorização autenticada.

Evidências e roteiro em `relatorio-v2-m3.md`. Migração aplicada no V2 persistente sem modificar registros anteriores e sem criar execução real; V1 e implantação remota não foram alteradas.

## 14. Liberação e consulta individual — 13/11/2026

O titular executou seu sorteio e priorizou resultados antes de redesenhar restrições. Aprovou expressamente delegação a responsáveis não participantes, com concessão/revogação individuais. As decisões históricas acima sobre ausência de liberação/acesso passam a ser complementadas por esta etapa; não autorizam reset/resorteio, notificações externas ou implantação.

Migração append-only `008_released_individual_results` separa liberação, concessão e revelação. `src/results/` revalida organizador/sessão/revisão, ou prova individual de acesso, sob locks de família/evento/concessão. Release exige integridade de execução e frase `LIBERAR`; grava somente estado/versão/auditoria, nunca regenera pares nem distribui credenciais. Resumo administrativo é release-aware e replay da mesma solicitação de sorteio continua seguro após a liberação.

Concessões por `(draw, participant, recipient)` distinguem próprio e responsável. Relação familiar/preferência só prepara elegibilidade, não autoriza. Link de 256 bits, hash em repouso, geração com compare-and-swap e prazo local de 30 dias; token uma vez após commit. Reemissão e revogação retiram o vínculo com conta. Delegações não participantes e acesso próprio são independentes; um token nunca agrega outros dependentes.

Consulta pública usa Origin+JSON e quota independente, não cookies. Token em fragmento, removido antes de inicializar pedidos, mantido só em memória. `inspect` não revela nem escreve visualização. `reveal` valida liberação, elegibilidade e integridade antes de projetar uma única atribuição; registro de primeiro reveal por geração/canal e auditoria são atômicos. Conta autentica somente quem pediu, não cria autorização implícita para resultado.

“Meus resultados” usa vínculo explícito de uma concessão mediante prova do bearer e sessão recente/CSRF. É uma etapa intermediária para contas já existentes, não onboarding completo ou prova de identidade civil do destinatário. E-mail/nome/papel nunca vinculam. Lista sem nomes sorteados; revelação repete controles na transação. Vínculo sobrevive à validade do link, não a rotação/revogação/suspensão, e outra conta não o substitui silenciosamente. Confiabilidade depende da distribuição privada do bearer e do organizador que o emite; não há proteção contra operador malicioso de banco/host.

React isola a página pública da inicialização administrativa, troca contexto ao receber outro fragmento, exige confirmação consciente e oculta o resultado em aba invisível. Administração só mostra elegibilidade/concessões/vínculo/indicadores de uso históricos, sem pares. Uso por link é anônimo: não se deve afirmar que a pessoa nominal consultou. Emissão não permite recuperar credencial perdida; resposta incerta requer reconsulta e nova emissão deliberada.

Validação: 177 unitários API, 23 interface, sete suítes MySQL descartáveis, 42 cenários conectados e oito da demonstração, além da V1 (46). Build API/demonstração/conectado aprovados. Migração local explícita preservou contagens/checksums agregados anteriores em memória; nenhuma liberação, credencial ou consulta real foi feita pelo agente. Evidências e roteiro: `relatorio-v2-m3-resultados.md`.
