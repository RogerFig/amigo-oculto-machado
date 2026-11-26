# API Amigo 2.0 — desenvolvimento V2-M1/M2/M3

Node >=22.22.2, TypeScript, Express 5 e MySQL 8. Esta aplicação é independente da API estável. **Não é a plataforma pronta.** Já possui cliente local no modo `connected` da interface; a demonstração continua separada e sem acesso à API.

## O que existe

- Schema inicial versionado: usuários, papéis globais, famílias, vínculos locais, eventos e sessões.
- Migrações explícitas com checksum, lock e marcador persistente de execução. Não há `sync()` nem alteração de schema ao iniciar o servidor.
- Leituras HTTP autenticadas com sessão opaca consultada no banco a cada requisição; no banco fica somente seu hash.
- Login local por senha para contas já provisionadas/convidadas, logout e aceite de convite de organizador. Senhas usam Argon2id com sal e não são normalizadas ou truncadas.
- Criação de famílias **exclusiva do administrador geral**, emissão local de convites de organizador e auditoria transacional dessas ações.
- Separação entre papel global e organização de família, sem acesso implícito a outros contextos.
- Gerenciamento local de eventos e pessoas assistidas, lista reutilizável da família, confirmação assistida e vários responsáveis por dependente. Não cria contas nem libera resultados.
- Sorteio real privado, transacional e idempotente por solicitação, com revisão explícita e sem expor pares ao organizador.
- Liberação separada e acessos individuais próprios/de responsáveis, links assistidos revogáveis, revelação consciente e vínculo explícito com conta existente. Sem notificações externas ou reset/resorteio.
- Configuração restrita a loopback e bases `amigo_oculto_v2_dev`/`amigo_oculto_v2_test_*`. Produção é recusada nesta etapa.

## Executar testes sem banco

Dentro de `amigo-oculto-api/`:

```sh
npm ci
npm test
npm run build
npm run db:plan
```

`db:plan` apenas lista as migrações e checksums; não lê configuração, não conecta nem altera banco.

## Teste com MySQL temporário

```sh
npm run test:mysql
```

Requer MySQL 8 local em `127.0.0.1:3306`, usuário local capaz de criar/remover schema temporário (padrão: `root`, sem senha, compatível com o ambiente Homebrew deste projeto). Se necessário, definir `V2_TEST_MYSQL_USER` e `V2_TEST_MYSQL_PASSWORD` no ambiente, nunca em arquivos versionados.

O script não lê `.env`, não usa o schema estável nem aceita host remoto. Cria **um schema aleatório próprio**, executa migrações, fixtures e HTTP em porta efêmera, e remove somente esse schema ao terminar. Sessões e contas sem login inseridas pelo script são fixtures exclusivas de teste, não mecanismo de cadastro do produto.

Verifica reexecução de migração, constraints, exclusão mútua, falha de DDL com marcador `running`, bootstrap único, login, convites concorrentes/expirados/revogados, proteção de contas existentes, criação exclusiva por administrador, rollback em falha de auditoria, logout, isolamento entre famílias, papel global, revogação de vínculo/sessão, expiração e suspensão. Uma execução abruptamente encerrada pode deixar seu schema temporário: investigue o alvo antes de qualquer limpeza.

## Desenvolvimento com banco V2 persistente

1. Para uma instalação local **nova**, executar `npm run local:setup` para ver o plano sem conexão; depois `npm run local:setup -- --apply` para provisionar explicitamente. O comando só usa `127.0.0.1:3306`, cria `amigo_oculto_v2_dev` e `amigo_oculto_v2_local` restrito a essa base, sem privilégios globais. Recusa `.env`, base ou usuário preexistentes, nunca redefine/remove recursos e não lê a V1. A conexão administrativa local usa `root` sem senha por padrão; se necessário, informar `V2_LOCAL_SETUP_MYSQL_USER`/`V2_LOCAL_SETUP_MYSQL_PASSWORD` por ambiente privado, nunca em arquivos versionados ou conversa.
2. O setup gera senhas/chaves internamente e grava `.env` exclusiva (0600), com origem `http://127.0.0.1:5175`, caixa de e-mail local habilitada e Google desabilitado. Não imprime segredos. Alternativamente, provisionar manualmente banco/usuário exclusivos V2 e preencher uma cópia privada da `.env.example`. Não reutilizar banco/usuário V1 ou credenciais de produção. Se o setup falhar após criar recursos, o estado parcial é preservado para inspeção manual; não apagar ou repetir provisionamento às cegas.
3. Executar `npm run db:migrate:local`, que confirma o nome da base conectada e aplica migrações por comando explícito.
4. Executar `npm run dev`. A API usa `http://127.0.0.1:3001` por padrão e só inicia com schema atual.

Em outro terminal, na raiz do repositório, iniciar a interface com `npm --prefix amigo-oculto-web run dev:connected`. Acessar exatamente **http://127.0.0.1:5175**. Ao reiniciar a máquina, iniciar novamente MySQL e os dois processos; dados persistem no banco V2.

**Preparação local em 12/11/2026:** banco e usuário exclusivos criados, quatro migrações aplicadas, `.env` 0600 e caixa local 0700 verificadas; leitura da base V1 foi negada ao usuário V2. API/interface responderam em 3001/5175 e `/api/v2/me` anônimo retornou 401. Nenhuma conta foi criada pelo setup; o primeiro administrador ainda depende do titular no terminal.

### Primeiro administrador local

Depois das migrações, e **somente após confirmar o titular**, executar `npm run admin:bootstrap:local` em um terminal interativo. O comando pede nome, e-mail, senha longa e confirmação; a senha não aparece na tela, em argumentos ou saída do comando. Não fornecer credenciais na conversa ou em arquivos versionados.

Na raiz do repositório, o equivalente é `npm --prefix amigo-oculto-api run admin:bootstrap:local`. Escolher senha de 15 a 128 caracteres. Depois entrar na interface com o e-mail e a senha definidos.

O provisionamento tem lock exclusivo e transação, recusa uma segunda execução quando qualquer administrador já existir (inclusive suspenso), não promove conta existente e audita a criação. Não há endpoint público de bootstrap ou cadastro livre. Nesta entrega o comando foi testado somente com contas fictícias em banco descartável; não foi criado administrador real.

**Atualização do ambiente persistente:** o titular confirmou que executou o cadastro e validou administrador, criação de família e aceite de convite. Não repetir o bootstrap ou redefinir sua identidade/senha para testar novas funcionalidades.

Não usar o usuário administrativo do ensaio temporário no servidor de desenvolvimento. Aplicação e CLI não importam configuração da versão estável.

### Endpoints desta etapa

| Rota | Acesso |
|---|---|
| `GET /health` | Público, metadados mínimos |
| `GET /api/v2/me` | Sessão ativa e conta ativa |
| `GET /api/v2/my/families` | Famílias ativas em que a conta tem papel ativo de organizador; sem herança do papel global |
| `GET /api/v2/admin/families` | Administrador geral; até 100 resumos, sem credenciais de imagem/resultado |
| `GET /api/v2/families/:familyId` | Organizador ativo daquela família ativa |
| `GET /api/v2/families/:familyId/events` | Mesmo controle local; até 100 resumos do contexto autorizado |
| `POST /auth/login` | E-mail/senha de conta existente; Origin local exata e JSON |
| `POST /auth/accept-invitation` | Token de convite, nome e senha para **nova** conta; Origin exata e JSON |
| `GET /auth/options` | Disponibilidade pública dos métodos, sem segredos ou configuração privada |
| `POST /auth/email-link` | Solicitar acesso de conta existente; resposta genérica, quando caixa local habilitada |
| `POST /auth/email-link/consume` | Confirmar uso de link de login válido, sem cadastro ou concessão de papéis |
| `POST /auth/password-recovery` | Solicitar recuperação; resposta genérica, quando caixa local habilitada |
| `POST /auth/password-recovery/complete` | Link de recuperação + nova senha; revoga sessões, não inicia sessão automaticamente |
| `POST /auth/google/start` | Início Google configurado; intenção `login`, `link` ou `invitation`; vinculação exige sessão recente + CSRF |
| `GET /auth/google/callback` | Retorno OAuth com state, cookie de fluxo e prova do provedor; não é leitura anônima de identidade |
| `GET /api/v2/me/google` | Apenas estado do vínculo da própria conta autenticada, sem identificador do provedor |
| `POST /api/v2/invitations/accept` | Conta autenticada correspondente ao e-mail convidado; CSRF |
| `POST /api/v2/logout` | Sessão e CSRF; revogação no banco antes de limpar cookie |
| `POST /api/v2/admin/families` | Administrador geral; JSON `{ "name": "..." }` e CSRF |
| `POST /api/v2/admin/families/:familyId/organizer-invitations` | Administrador geral; JSON `{ "email": "..." }` e CSRF |
| `GET /api/v2/families/:familyId/people` | Organizador: lista reutilizável daquela família, sem contas ou permissões implícitas |
| `POST /api/v2/families/:familyId/events` | Organizador: novo evento em rascunho |
| `GET /api/v2/families/:familyId/events/:eventId` | Organizador: configurações e pessoas somente desse evento |
| `POST /api/v2/families/:familyId/events/:eventId` | Organizador: editar configurações/inscrições, com `version` atual |
| `POST /api/v2/families/:familyId/events/:eventId/people` | Organizador: adicionar pessoa, com `version` atual do evento |
| `POST /api/v2/families/:familyId/events/:eventId/people/:personId` | Organizador: editar cadastro/delegações, com `version` atual do evento |
| `POST /api/v2/families/:familyId/events/:eventId/people/:personId/remove` | Organizador: remoção explícita só do evento, com JSON `{ "version": ... }` |
| `POST /api/v2/families/:familyId/events/:eventId/restrictions/preview` | Organizador: prévia e viabilidade na revisão atual, sem escrita |
| `POST /api/v2/families/:familyId/events/:eventId/restrictions/apply` | Organizador: aplicar regras revisadas, com versão e reconhecimento de alerta quando impossível |
| `POST /api/v2/families/:familyId/events/:eventId/draw/preview` | Organizador: revisar prontidão e pessoas, sem sortear; JSON `{ "version": ... }` |
| `POST /api/v2/families/:familyId/events/:eventId/draw` | Organizador: sorteio real, com sessão revalidada na transação, revisão, UUID da solicitação e frase `SORTEAR` |
| `GET /api/v2/families/:familyId/events/:eventId/results/accesses` | Organizador ativo: destinatários elegíveis e metadados de concessões, sem pares ou tokens |
| `POST /api/v2/families/:familyId/events/:eventId/results/release` | Organizador, sessão ativa revalidada, versão/sorteio atual e `LIBERAR`; não envia mensagens nem gera links |
| `POST /api/v2/families/:familyId/events/:eventId/results/accesses` | Organizador: concessão/reemissão explícita por participante/destinatário e geração esperada; token devolvido uma vez |
| `POST /api/v2/families/:familyId/events/:eventId/results/accesses/:grantId/revoke` | Organizador: revoga somente essa concessão, com versão/sorteio/geração e `REVOGAR` |
| `POST /api/v2/public/results/inspect` | Bearer no JSON + Origin exata, sem depender de cookies; contexto sem resultado/visualização |
| `POST /api/v2/public/results/reveal` | Mesmo bearer + `REVELAR`; somente após liberação e validação de integridade |
| `POST /api/v2/my/results/claim` | Bearer + `VINCULAR`, sessão recente de até cinco minutos e CSRF; conta existente, sem inferência por contato |
| `GET /api/v2/my/results` | Sessão ativa: até 200 acessos explicitamente vinculados à própria conta, sem nomes sorteados |
| `POST /api/v2/my/results/:grantId/reveal` | Sessão/CSRF + `REVELAR`, concessão explícita ainda válida e liberação; somente esse resultado |

Nas rotas autenticadas, sem sessão válida a API responde `401`. Contexto local ausente, suspenso ou não autorizado usa a mesma resposta `404`; papel global sem permissão usa `403`. As duas rotas públicas de resultados usam credencial própria, não sessão. Não aceita IDs/papéis enviados em headers como autenticação.

### Identidade e segurança local

- `V2_APP_ORIGIN` deve ser a origem local exata aprovada para a aplicação (padrão `http://127.0.0.1:3001`), sem barra final ou caminhos. Não inferir origem de headers enviados pelo cliente. Não há CORS permissivo.
- Toda escrita exige Origin exata e JSON; escrita autenticada também exige `X-CSRF-Token`, retornado no login ou em `GET /api/v2/me`. Manter o valor na memória do cliente, não em URL. Token CSRF é derivado com HMAC da credencial aleatória da sessão.
- Cookie de sessão local `HttpOnly`, `SameSite=Lax`, sem Domain, TTL fixo de oito horas. Login bem-sucedido emite nova sessão e revoga a anterior quando fornecida. `Secure` não é aplicado no HTTP local; produção permanece bloqueada e precisará de configuração HTTPS própria.
- Login, aceite público, rotas públicas de e-mail e Google compartilham limite inicial de dez tentativas por IP/15 minutos. Início e callback Google contam nesse limite. A store é em memória, adequada somente à execução local de processo único: antes de produção, substituir por controle compartilhado e ajustar proteção contra abuso sem bloquear famílias sob o mesmo IP.
- Convites têm credencial aleatória de 32 bytes, hash único persistido, validade de sete dias e uso único. Reemissão para o mesmo e-mail/família revoga convites anteriores não usados. Aceite concorrente não cria duas contas.
- Contas existentes **não podem ter senha redefinida por convite**. O titular deve entrar e aceitar pela rota autenticada; e-mail deve corresponder. Tokens são credenciais ao portador: compartilhamento manual exige conferir o destinatário.
- A resposta administrativa de emissão contém o token uma única vez e sinaliza `manual-local-only`. Convites de organizador ainda são compartilhados manualmente; a caixa local abaixo trata somente acesso e recuperação. Não colocar tokens em logs ou fixtures reais. A tela de aceite está integrada; distribuição de convites por e-mail ainda não.
- Auditoria mínima registra ator, ação, alvo, família e data UTC, sem senha, tokens ou corpo de mensagens. Se a auditoria falhar, a criação/aceite também faz rollback.

**Ainda faltam:** homologação Google com credenciais reais, provedor/envio externo de e-mail, envio de convites, gestão/revogação de organizadores pela interface, paginação e endurecimento para produção. O modo conectado implementa senha, Google opt-in, link/recuperação por caixa local, sessão/logout, criação administrativa, emissão/aceite de convite e consulta dos contextos organizados. Não inserir sessões manualmente como atalho.

### Eventos, participantes e responsáveis — primeira entrega M2

Migração append-only `005_event_management` adiciona revisão de evento, `family_people`, `event_people` e `event_guardians`. Aplicar explicitamente com `db:migrate:local`, nunca reprovisionar o banco já existente. Aplicada no banco V2 persistente local em 12/11/2026; comparação privada antes/depois confirmou preservação de contas, famílias, convites e eventos preexistentes, sem imprimir dados pessoais.

- Escritas exigem sessão, Origin exata e CSRF. O serviço revalida usuário/família/papel local sob lock na transação. Papel de administrador geral sozinho não autoriza a gestão.
- Configuração: nome, fuso IANA, troca, prazo, moeda BRL/USD/EUR, faixa de valor e instruções (até 4.000 caracteres). API recebe datas locais `YYYY-MM-DDTHH:mm` no fuso escolhido e retorna o mesmo formato; armazena UTC. `@js-temporal/polyfill` recusa datas impossíveis e horários inexistentes/ambíguos em mudanças de horário de verão, sem normalizá-los silenciosamente. Datas opcionais ficam nulas. Valores são strings decimais não negativas, até duas casas; nenhum float de preço é persistido.
- Novos eventos começam em `draft`. Editor permite abrir/encerrar/reabrir inscrições, mas não voltar a rascunho após abri-las nem alcançar `drawn`/`released`. Eventos sorteados ou posteriores são imutáveis nesta etapa.
- **Política inicial conservadora:** só editar pessoas em rascunho/inscrições abertas e antes do prazo, quando informado. Prazo vencido bloqueia cadastro, alteração e remoção no servidor, inclusive confirmações assistidas. Organizador pode revisar/prorrogar a configuração e reabrir explicitamente; não há exceção silenciosa nem confirmação automática. Pendentes e recusados ficam distintos dos confirmados. Políticas de acesso/convite de participante e exceções tardias finais ainda precisam de validação do produto.
- Cadastro assistido não cria conta, senha, membership ou vínculo automático com usuário de e-mail igual. E-mail é opcional e compartilhável. `kind=dependent` exige participação própria e de 1 a 10 responsáveis sem dependência do mesmo evento. Responsável pode ser cadastrado fora do sorteio; isso prepara a relação, **não concede acesso a resultados automaticamente**. A concessão separada está descrita abaixo.
- Preferência explícita de acesso próprio do dependente é independente dos responsáveis; o cadastro não emite credenciais. Editar a lista de responsáveis antes do sorteio remove só as relações selecionadas, preservando as demais e outros dependentes. Pessoa que já cuida de dependentes não pode ser removida/tornada dependente sem reatribuição prévia. Não criar restrições de sorteio por parentesco automaticamente.
- `keepInFamily` salva uma pessoa na lista reutilizável; sem isso, fica só neste evento. `familyPersonId` seleciona um cadastro da mesma família, sem inscrição automática nos demais eventos. Cada inscrição tem nome/contato próprios; editar não altera a lista original ou outra edição. IDs compostos/FKs impedem referências entre famílias/eventos incompatíveis. Reutilizar o mesmo cadastro duas vezes no evento é recusado; não deduplicar pessoas por nome/e-mail.
- Todas as mutações existentes exigem `version` inteira atual; qualquer edição incrementa a revisão do evento na mesma transação da alteração e auditoria. Uma das duas alterações concorrentes com a mesma revisão recebe 409 e precisa reconsultar. Não há retry automático de POST. Confirmação/recusa assistida registra usuário e data; auditoria não inclui nome, contato, instruções ou corpos de requisição.
- Limites **locais provisórios**, não metas de escala: 100 eventos/família, 500 pessoas/evento, 1.000 pessoas salvas/família. Escritas serializadas por família impedem ultrapassar quotas concorrentemente. Paginação/escala, gestão completa da lista familiar, duplicação de evento, convites/onboarding completo dos participantes e sugestões seguem pendentes. Restrições, sorteio privado e acessos aos resultados estão descritos abaixo.

`npm run test:management:mysql` cria/remove apenas seu schema aleatório `amigo_oculto_v2_test_management_*`, sem `.env`, dados reais ou chamadas externas. Testa autorização HTTP e no domínio, FKs compostas, contatos compartilhados, snapshots, responsáveis, concorrência, rollback da auditoria, prazos, reabertura, suspensão e bloqueio pós-sorteio. A suíte conectada de navegador usa só a fixture descartável.

### Restrições e verificação de viabilidade — segunda entrega M2

Migração append-only `006_event_restrictions` adiciona apenas a tabela de restrições com unicidade por evento/direção e FKs compostas para as duas inscrições do mesmo evento/família. Aplicada no banco local em 13/11/2026; todos os registros das tabelas preexistentes foram comparados privadamente e preservados. Não cria regras para pessoas reais automaticamente.

- Regra `giverId → recipientId` significa **não pode tirar**, não um par sorteado. A proteção contra tirar a si mesmo é sempre implícita; regras explícitas de si para si são recusadas.
- Corpos de prévia/aplicação têm `version`, `action` (`add`/`remove`) e `template`. `custom` exige `giverId`, `recipientId`, `reciprocal` booleano; `couple` exige dois IDs diferentes em `memberIds`; `household` exige de dois a vinte. Modelos geram todas as direções entre selecionados; não armazenam estado civil/endereço e não substituem regras não selecionadas. Remoção é sempre personalizada/explicitamente revisada. Campos extras são recusados.
- Prévia retorna versão, listas `additions`/`removals`, quantidade sem alteração e `validation`. Não escreve dados, revisão ou auditoria. A aplicação recebe o mesmo corpo mais `acknowledgeImpossible` booleano e recalcula o plano sob autorização/lock/revisão; não confia na validação enviada pelo cliente.
- Modelos deduplicam regras já existentes. Remover uma direção não apaga a inversa, salvo seleção explícita; remover regras não existentes/adicionar duplicadas é no-op e não altera revisão/auditoria. Nenhuma regra de parentesco, responsáveis ou residência é automática.
- Só pessoas inscritas como participantes do evento, inclusive pendentes/recusadas para planejamento. Responsáveis fora do sorteio não são aceitos. Retirar uma pessoa do sorteio ou remover seu cadastro exige antes retirar suas restrições; não apagar regras silenciosamente nem devolver erro cru de FK. Mudar confirmação para pendente/recusada preserva regras, que ficam inativas na verificação até ambos estarem confirmados.
- Verificação determinística de existência de matching completo (Hopcroft–Karp), independente da V1 e sem sorteio/aleatoriedade. Considera **apenas confirmados**, exclui si mesmo e aplica restrições ativas. Retorna somente `possible`, `impossible` ou `insufficient_participants` e contagens; nunca retorna, persiste ou registra um matching. Pelo menos dois confirmados são necessários. Resultado vale somente para a revisão consultada e não indica prontidão de liberação ou ausência de pendências.
- Configuração impossível pode ser intermediária, mas a aplicação exige reconhecer explicitamente o alerta (`acknowledgeImpossible=true`). Isso **não autoriza sortear** uma configuração impossível. O sorteio privado abaixo revalida o snapshot e recusa impossibilidade na própria transação.
- Permitido revisar regras até o sorteio, inclusive com inscrições encerradas/prazo de cadastro vencido. Estado sorteado/liberado/encerrado/cancelado bloqueia prévia e escrita. Conta/sessão/origem/CSRF/papel local continuam obrigatórios; administrador global não ganha acesso implícito.
- Limite local provisório: 2.000 regras direcionais/evento; propostas de mesma casa até 20 pessoas (380 direções). Quota é verificada antes de gravar, sem truncamento. UI busca por nomes e mostra até 100 regras salvas por vez, além da prévia completa. Não equivale a paginação de produção.

`npm run test:restrictions:mysql` usa/remove apenas seu schema aleatório `amigo_oculto_v2_test_restrictions_*`, sem `.env`, contas reais ou serviços externos. Testa autorização/FKs, direções/modelos, prévia sem escrita, no-op, versão/concorrência, rollback da auditoria, impossibilidade explícita, confirmações, remoção protegida e bloqueio pós-sorteio. Teste unitário compara todos os 4.096 grafos de quatro participantes com busca exaustiva e exercita o limite de 500 pessoas sem devolver pares.

### Sorteio real privado — primeira entrega M3 (13/11/2026)

**Não libera nem mostra resultados. Ainda não há reset/refazer.** Para experimentar sem congelar uma edição real, criar um evento de teste pela interface. O agente não executa sorteios em eventos persistentes do titular como teste automático.

Migração append-only `007_private_event_draws`: execução única por evento e chave de solicitação, snapshots de inscrições confirmadas e atribuições privadas. Chaves compostas impedem cruzar família/evento/execução; PK por presenteador e unicidade por destinatário impedem duplicidades, CHECK impede si para si. O serviço verifica completude antes do commit. Migração aplicada localmente com preservação privada dos registros anteriores; nenhuma execução foi inserida no banco persistente pelo agente.

1. Resolver todos os participantes pendentes: confirmar ou registrar recusa explicitamente. Responsáveis fora do sorteio não são participantes; dependentes confirmados são inscrições individuais.
2. Encerrar inscrições diretamente em **Preparar sorteio real → Encerrar inscrições → Confirmar encerramento**, ou nas configurações. O atalho reutiliza a escrita de configurações com revisão/Origin/CSRF/auditoria e preserva os demais campos; não cria endpoint nem permissões novas. Se precisar corrigir pessoas, reabrir e revisar o prazo antes; não há bypass de prazo/estado por sorteio.
3. O atalho mantém o painel aberto e recarrega detalhe/prévia na nova revisão; também é possível consultar **Revisar sorteio** sem encerrar nada. Prévia devolve revisão, nomes/IDs dos confirmados, pendentes, recusados e não participantes, além de bloqueios e viabilidade. A consulta não grava execução, auditoria, estado ou pares. Exige no mínimo dois confirmados, zero pendentes, inscrições encerradas e solução completa para as regras atuais. Se o encerramento salvar mas a atualização da tela falhar, reconsultar antes de agir; não repetir a escrita automaticamente.
4. Marcar a revisão consciente e digitar **SORTEAR**. API recebe somente `version`, `requestId` UUID e `confirmation: "SORTEAR"`; rejeita pares, semente, participantes ou flags de liberação enviados pelo cliente.

Na transação: revalidar usuário/família/papel local e sessão ativa/expiração sob lock, bloquear evento, conferir revisão e elegibilidade, gerar matching completo com embaralhamento por `crypto.randomInt`, validar atribuições independentemente, gravar execução/snapshots/pares, conferir contagem e mudar para `drawn` + nova revisão e auditoria. Qualquer falha desfaz tudo. A rotina de Hopcroft–Karp é compartilhada com a verificação determinística, mas a execução usa aleatoriedade criptográfica. Não promete distribuição uniforme entre todas as soluções válidas.

Uma solicitação aceita retorna **201** com apenas metadados: ID da execução, revisão de origem, quantidades, data e `resultsReleased: false`. Repetir exatamente o mesmo UUID/revisão pelo mesmo ator ainda autorizado retorna **200** com metadados da mesma execução, sem gerar novos pares ou auditoria, inclusive depois da liberação (nesse caso `resultsReleased: true`). Outra solicitação/ator para evento já sorteado recebe **409**. UUID não é credencial de resultado e não é enviado em URL. Não repetir automaticamente POST na interface: em resultado incerto, reconsultar o evento. Consultas/replay recusam certificação de registro armazenado incompleto.

Listagem/detalhe administrativo não devolvem atribuições, snapshots privados completos, chaves de solicitação, contatos extras ou credenciais. A auditoria registra somente ator, família, ação e ID de execução, nunca nomes ou pares. Não há endpoint de pares, reset ou resorteio; resultados individuais exigem as provas separadas abaixo, nunca papel global, conhecimento de IDs ou confirmação `SORTEAR` isoladamente. Não registrar consultas internas/resultados SQL em logs. Banco local contém os pares e exige acesso de operador confiável; isso não é uma proteção contra administradores do banco/host.

Após o sorteio, participantes, configurações e regras permanecem bloqueados. Tela mostra **Sorteio realizado · resultados não liberados** até a liberação explícita separada. Nenhum e-mail de resultado/outbox é gerado. Preferências/relações de responsáveis sozinhas não concedem acesso.

`npm run test:draw:mysql` cria/remove apenas `amigo_oculto_v2_test_draw_*`, sem `.env`, dados reais ou impressão de pares. Testa sessão inclusive revogada entre middleware e transação, Origin/CSRF/papel local, prévia sem escrita, pendências, restrições, completude, rollback em falha de pares/auditoria, concorrência/idempotência, FKs, corrupção simulada, ausência de endpoints de exposição e imutabilidade. Testes de navegador usam só a fixture descartável; o sorteio persistente do titular é uma ação manual consciente pela UI.

### Liberação e resultados individuais — segunda entrega M3 (13/11/2026)

Migração append-only `008_released_individual_results`: `result_releases` por sorteio, `result_grants` por participante/destinatário e `result_views` por geração/canal. Aplicada **somente ao banco V2 local**, após sete suítes MySQL descartáveis e testes de navegador. Contagens e checksums agregados de todas as tabelas anteriores foram comparados em memória e preservados; sem exibição de registros pessoais/pares. Nenhuma liberação, credencial ou revelação foi criada no ambiente persistente pelo agente.

- **Liberação:** `version`, `drawId` e frase exata `LIBERAR`. Revalida família, sessão, organizador local e evento sob lock; verifica completude, confirmados/ausência de pendentes e restrições respeitadas antes de gravar liberação/estado `released`/nova versão/auditoria em uma transação. Repetir com a versão de origem ou atual é idempotente, não novo sorteio. Não gera links, outbox ou mensagens; não há desfazer liberação.
- **Concessão:** `version`, `drawId`, `participantId`, `recipientId`, `kind` (`self`/`guardian`), `expectedGeneration` (`null` na primeira emissão) e `AUTORIZAR`. Participante precisa pertencer ao sorteio; acesso próprio requer preferência permitida. Responsável precisa estar cadastrado para esse dependente no evento, **sem precisar participar do sorteio**, conforme aprovação explícita. Cada destinatário exige sua própria concessão. Não gera regras nem participação implícita.
- **Credencial:** 32 bytes aleatórios, hash SHA-256 único armazenado, validade provisória de 30 dias. Token legível só na resposta de emissão **após commit**. Metadados posteriores nunca devolvem token/hash. `expectedGeneration` recusa emissão concorrente obsoleta; reemissão incrementa geração, invalida o link antigo e remove o vínculo com conta. Resposta perdida exige reconsulta/novo link explícito, não reenvio automático.
- **Revogação:** `version`, `drawId`, `generation` e `REVOGAR`. Remove credencial e vínculo, registra revogação/auditoria atomicamente. Repetir a mesma revogação é no-op. Não revoga outros responsáveis nem o próprio dependente; não apaga resultados já conhecidos.
- **Consulta pública:** somente POST JSON `token` (e `REVELAR` na revelação), Origin exata e limite próprio de **60 requisições/IP/15 min**, em memória no servidor local. Rejeita querystrings; não autentica por cookies, e o cliente os omite. `inspect` devolve somente contexto/situação/validade, nunca par e nunca visualização. `reveal` revalida credencial, liberação, elegibilidade, integridade e retorna **um único nome sorteado**, sem lista de pares/IDs de destinatários.
- **Vínculo com conta:** POST com bearer + `VINCULAR`, sessão ativa criada há até cinco minutos e CSRF. A prova é posse do link destinado à pessoa + confirmação, não correspondência de nome/e-mail nem papel. Não cria conta, membership ou participação. Concessão já vinculada a outra conta não é transferida automaticamente. Posse de link vazado permite uso/vínculo indevidos: distribuir com cuidado, revogar/substituir se necessário.
- **Meus resultados:** lista somente concessões explicitamente vinculadas à conta, sem nome sorteado. Revelação individual usa ID da concessão + sessão/CSRF/`REVELAR`, revalidados sob lock, e as mesmas garantias de elegibilidade/liberação/integridade. Um vínculo confirmado sobrevive à expiração do link, mas não à revogação/rotação ou suspensão de família/conta/sessão. Não há privilégio de consulta por ser organizador/admin/responsável cadastrado.
- **Visualização:** primeira revelação por concessão/geração/canal na mesma transação da auditoria; falha de gravação não devolve resultado. Canal `link` tem ator nulo, nunca atribui identidade humana. Canal `session` registra a conta comprovada, não identidade civil. Indicadores administrativos são históricos entre gerações; não representam entrega de mensagens. Não há log de pares, nomes ou tokens.

Interface em `/resultado#resultado=...` remove o fragmento antes dos pedidos e guarda o segredo só em memória. Não publicar links, não usar querystrings nem storage, não habilitar logs de corpos HTTP/SQL. Exige ação consciente antes de revelar, permite ocultar e oculta quando a aba fica invisível. Reload exige reabrir o original; novo link na mesma aba descarta contexto antigo. Senha ou outro método de login em outra aba pode preparar a sessão para vínculo; conta participante sem vínculo ainda não terá resultado no painel.

`npm run test:results:mysql` cria/remove apenas seu schema aleatório `amigo_oculto_v2_test_results_*`. Testa autorização HTTP e transacional, preliberação, integridade, isolamento, não participantes, rotação/revogação/expiração/vínculo, suspensão, corridas e rollback de liberação/emissão/vínculo/revelação/revogação. Nunca lê `.env`, usa pessoas reais ou imprime tokens/pares. Roteiro manual e limites em `../docs/v2/relatorio-v2-m3-resultados.md` e `../amigo-oculto-web/README.md`.

**Não é M3 completo:** faltam onboarding de participantes, sugestões, notificações externas, retenção/expurgo, reset/resorteio, homologação e produção. Links loopback não funcionam em máquinas de terceiros; não publicar para resolver isso sem autorização própria.

### Google OAuth (opcional, desabilitado por padrão)

Implementação via SDK oficial `google-auth-library`, authorization code + PKCE S256 + nonce + state vinculado a cookie HttpOnly. **Não foram criadas credenciais ou feitas chamadas ao Google nesta entrega.** Os testes usam certificados/chaves fictícios para o SDK e um provedor simulado nos ensaios de domínio/navegador.

Para habilitar localmente, o responsável deve configurar um cliente OAuth **web** no Google Cloud e cadastrar exatamente o redirect URI da origem da interface, por exemplo `http://127.0.0.1:5175/auth/google/callback`. Configurar tela de consentimento e usuários de teste conforme as regras atuais do Google. Não executar configuração pública/deploy ou reutilizar credenciais de produção como atalho.

Na `.env` ignorada da API V2:

- `V2_GOOGLE_ENABLED=true`.
- `V2_GOOGLE_CLIENT_ID` e `V2_GOOGLE_CLIENT_SECRET` do cliente local aprovado.
- `V2_GOOGLE_CONTEXT_KEY`: chave independente com 32 bytes aleatórios, em 64 caracteres hexadecimais minúsculos, para contexto de curta duração. Não usar fixtures, versionar, imprimir ou enviar segredos na conversa.

Aplicar a migração local `004_google_identity_flows`, reiniciar a API e recarregar a interface. O callback é **derivado** de `V2_APP_ORIGIN`, não de Host/headers ou parâmetro livre. Não há issuer/endpoints customizáveis por ambiente: somente Google. Sem configuração completa, integração fica desabilitada ou startup recusa a configuração inválida, sem simular sucesso.

**Fluxos:**

- Conta criada por senha/e-mail: entrar primeiro e clicar **Conectar Google à minha conta**. Exige login confirmado há até cinco minutos, CSRF e prova da conta Google. Se a sessão for antiga, sair/entrar novamente. Callback exige a mesma sessão ainda ativa e recente; logout, recuperação ou troca de conta interrompem o vínculo.
- Login Google sem convite: só autentica identidade `provider + subject` já vinculada. **Não cria conta e não une por e-mail**, mesmo com e-mail verificado igual ao de uma conta local.
- Nova conta convidada: **Aceitar convite com Google** exige convite válido e e-mail Google verificado correspondente. Conta/identidade/vínculo de organizador/sessão/auditoria são gravados em uma transação. Não há concessão de administração geral.
- Se já existir conta local com o e-mail do convite mas sem vínculo Google, entrar nela por senha/e-mail e conectar explicitamente; depois reabrir o convite. Senha, nome e conta existente não são substituídos por coincidência de endereço.
- Cada conta tem no máximo uma identidade Google; identidade já vinculada a outra conta não é transferida, e vínculo existente não é substituído silenciosamente. Remoção/troca exigirá fluxo próprio de segurança; ainda não há interface de desvinculação.

**Proteções e limites:**

- State e binding de navegador aleatórios, hash no banco, tentativa de uso único com validade de dez minutos. Nonce/verificador PKCE ficam criptografados em envelope autenticado vinculado ao ID da tentativa, com chave fora do banco. Link exige prova recente de cinco minutos também ao concluir, mesmo que a tentativa dure dez.
- Callback verifica state/cookie antes de trocar o code e marca tentativa consumida sob lock. SDK verifica assinatura, issuer, audience e tempos; adaptador também exige RS256, nonce correspondente, audience/azp corretos, expiração e e-mail verificado. Tokens Google e code não são persistidos em banco/storage nem devolvidos ao JavaScript da aplicação. O code transita pela URL de callback do protocolo e deve ser redigido nos logs; nonce/verificador só ficam criptografados no contexto temporário.
- Só escopos `openid email profile`, sem acesso offline/refresh persistido. A sessão da aplicação continua opaca e revogável no banco; papéis e famílias não vêm de claims Google.
- Vínculo explícito pode usar endereço Google diferente da conta local, pois prova ambas as contas; não altera o e-mail local. Aceite de convite continua exigindo correspondência do e-mail do convite e da conta vinculada.
- Callback retorna somente status fixos ao próprio origin. O fragmento de retorno não autentica ninguém: frontend revalida a sessão no servidor. Cookie de fluxo é apagado no retorno. Cancelamento, replay ou falha exigem iniciar de novo.
- Não registrar query string de callback, code, estado, ID/access/refresh tokens ou erro bruto do SDK. O proxy Vite redige URL/stack em erros de autenticação. Não habilitar DEBUG HTTP/proxy com credenciais reais; antes de hospedagem, configurar também os logs do reverse proxy.
- HTTPS/cookies Secure, retenção/expurgo de tentativas, controle distribuído de abuso, vinculação/desvinculação e homologação real continuam gates de produção. Alterar chave/credenciais ou desabilitar o método invalida fluxos em andamento; reiniciar um novo fluxo após corrigir configuração.

`npm run test:google:mysql` testa domínio com MySQL descartável e **provedor simulado**, sem tráfego Google. Ensaios do adaptador verificam JWTs RSA com SDK real e certificados fictícios locais. Testes de navegador deixam explícito **Simulador local de Google OAuth**. O simulador só existe no entrypoint de teste, não em `src/server.ts`, não pode ser ativado por `.env` e não é distribuído em `dist/` da API. Validação real ainda requer credenciais e teste manual autorizado.

### Caixa de e-mail local (opcional, sem envio externo)

1. Aplicar as migrações locais, incluindo `003_email_access_outbox`.
2. Na `.env` ignorada **da API V2**, definir `V2_MAIL_MODE=local` e uma `V2_MAIL_ENCRYPTION_KEY` de 32 bytes aleatórios representados em 64 caracteres hexadecimais minúsculos. Gerar e guardar a chave com ferramenta local de segredos; não enviá-la na conversa, imprimir em logs ou versionar. Não usar valores de teste como chave real.
3. Reiniciar a API e recarregar a interface conectada. As opções **Usar link de e-mail** e **Esqueci minha senha** aparecem somente quando habilitadas pelo servidor.
4. Depois de solicitar um link, executar `npm run mail:deliver:local` na pasta da API. O comando processa até 25 mensagens pendentes e imprime **somente contagens**.
5. Consultar o JSON privado correspondente em `amigo-oculto-api/.local-mail/` usando ferramenta local. Ele contém o link que, em produção, seria entregue por e-mail. **Não há página HTTP de caixa postal**. Não publicar, copiar para pastas públicas nem compartilhar esses arquivos. Apagar com cuidado os arquivos locais após o teste; não há expurgo automático de retenção nesta etapa.

Diretório exige permissão `0700` e arquivos são criados com `0600`; links simbólicos, diretórios compartilhados e sobrescrita de conteúdo diferente são recusados. O Vite também bloqueia as caixas privadas por HTTP. A configuração padrão é `disabled`: sem chave ou opção explícita, esses métodos não ficam disponíveis. Nenhum SMTP/API de e-mail, domínio ou serviço pago foi configurado.

**Segurança do fluxo:**

- Somente contas existentes e ativas recebem credenciais. Pedidos de conta desconhecida, suspensa ou inválida usam a mesma resposta; falha técnica de preparação também não revela existência. A falha é registrada com mensagem fixa sem destinatário/segredos. Há intervalo mínimo de um minuto por conta/finalidade, além do limite por IP e um tempo mínimo de resposta.
- Credencial aleatória de 32 bytes, validade de 15 minutos **desde o pedido**, hash persistido e finalidade separada (`login` ou `reset_password`). Novo pedido após o intervalo revoga links anteriores da mesma finalidade. Abrir a página não consome o link: só o POST explícito o utiliza, sob lock e transação.
- Fila e credencial são gravadas na mesma transação. Payload de mensagem é criptografado com AES-256-GCM e vinculado ao ID da mensagem; a chave não fica no banco. Conteúdo legível existe apenas na caixa local privada, como simulação da entrega ao destinatário.
- Worker local ignora/cancela mensagens expiradas, consumidas, revogadas ou de conta suspensa; usa lock/`SKIP LOCKED`, retentativas limitadas a três e código de falha fixo. Repetição após gravação completa/commit incerto não duplica arquivo. Falha parcial de arquivo preserva conteúdo em vez de sobrescrever: exige inspeção local; não é uma implementação de entrega de produção.
- Recuperação troca o hash Argon2id, consome o link, revoga todos os links pendentes e sessões **daquela conta**, e audita tudo em transação. Não altera sessões de outras contas. Um login que verificou a senha antiga antes da troca também é impedido de criar sessão depois dela, por revalidação do hash sob lock.
- Pedidos anônimos são auditados sem atribuir falsamente o ato ao dono do e-mail. Usos comprovados do link são associados ao usuário. Não há e-mails ou credenciais nos eventos de auditoria.
- Trocar/perder a chave impede decifrar mensagens já enfileiradas. Não há rotação automática nesta fase: investigar mensagens antigas e pedir novos links com configuração corrigida; não imprimir payloads para diagnosticar.

`npm run test:email:mysql` executa o ensaio descartável de e-mail, MySQL e filesystem. Não lê `.env`, cria somente schema/pasta temporários próprios e usa dados fictícios. Testa resposta genérica, cooldown, criptografia, reentrega idempotente, concorrência/expiração/finalidade, rollback em falha de auditoria, troca de senha, revogação de sessões, login antigo em corrida e limite de retentativas.

**Antes de escolher um provedor real:** aprovar domínio/remetente, custos, consentimento e retenção; implementar transporte e monitoramento apropriados. O worker atual segura transação apenas durante escrita local curta: não substituir por SMTP/HTTP dentro desse lock. Entrega externa exigirá claim/lease, idempotência e observabilidade próprias. Produção continua bloqueada.

### Interface e ensaio de navegador

Para usar `amigo-oculto-web/` no modo `dev:connected`, configurar `V2_APP_ORIGIN=http://127.0.0.1:5175` e manter a API em `127.0.0.1:3001`. O proxy de desenvolvimento usa a mesma origem do navegador e preserva o header Origin. Não é preciso liberar CORS nem alterar cookies para cross-site.

O script `scripts/serve-browser-fixture.ts --browser-tests` é exclusivamente infraestrutura do Playwright conectado. Não lê `.env`, cria schema próprio aleatório, provisiona contas fictícias e caixa privada própria, usa loopback e limpa ao receber sinal de encerramento. Não executar como servidor normal ou usar suas credenciais no banco persistente. O teto de tentativas é maior **somente na fixture**, para a suíte completa; o servidor real e os testes unitários continuam com dez/15 minutos. A suíte é iniciada com `npm run test:e2e:connected` na pasta da interface.

## Migrações e limites

DDL no MySQL pode fazer commit implícito. Em falha, não alegamos rollback: a migração fica `running` e uma nova execução é recusada até revisão manual do banco isolado. Migrações aplicadas não podem ser editadas; evolução acontece por novos arquivos/entradas append-only. Não há comando automático de `down`, limpeza, importação legada ou migração de produção.

O esquema inclui pessoas assistidas, inscrições, responsáveis, restrições e sorteios privados. Ainda faltam links de resultado/edição, liberação/consulta autorizada, presentes e comunicações de eventos. A fila atual atende somente acesso/recuperação de contas por caixa local. Demais domínios terão migrações próprias. A coluna de imagem reserva uma referência privada; upload, tratamento e acesso à imagem ainda não estão implementados na API.
