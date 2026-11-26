# Amigo 2.0 — interface em desenvolvimento

Interface React/TypeScript com dois modos separados. **Não é a aplicação pronta.** O modo padrão é a demonstração V2-M0, com dados fictícios em memória. O modo `connected` usa a API V2 para autenticação, administração, eventos/pessoas/restrições, sorteio real privado e liberação/consulta individual autorizada. Nenhum modo envia e-mail externo. A demonstração simula resultados; o conectado usa concessões reais e nunca mostra pares na administração.

## Executar

Node.js >=22.22.2, npm. Dentro de `amigo-oculto-web/`:

```sh
npm ci
npm run dev
```

Abrir `http://127.0.0.1:5173`. O servidor fica limitado à máquina local. Não precisa iniciar MySQL nem a API estável.

```sh
npm test
npm run build
npm run test:e2e
```

O último comando usa o Google Chrome instalado e inicia um servidor de teste isolado em `127.0.0.1:5174`. Não usa o perfil pessoal do navegador. Os projetos de desktop e celular verificam comportamento, ausência de overflow e regras automatizadas de acessibilidade; emulação de viewport não substitui teste em aparelho real nem leitor de tela.

## Roteiro de validação da experiência

1. Em **Organizar a família**, buscar pessoas e adicionar familiar, convidado ou dependente sem e-mail obrigatório.
2. No dependente, selecionar vários responsáveis e experimentar a opção de acesso próprio.
3. Abrir **Meu resultado** e observar o estado não liberado.
4. Voltar à organização e usar **Simular liberação dos resultados**, confirmando a ação. Esse é um controle de demonstração, não um fluxo real de sorteio.
5. Em **Meu resultado**, revelar separadamente o resultado próprio e o da dependente.
6. Abrir **Administração geral**: visão operacional, sem pares, credenciais ou listas privadas.
7. Repetir com tela estreita, zoom e teclado. Conferir linguagem e facilidade de compreensão com o responsável pelo produto.
8. No celular, usar **Menu** para abrir a navegação. Selecionar uma página fecha o menu; Escape também fecha e devolve foco ao botão.
9. Em **Personalizar imagem da família**, selecionar JPG, PNG ou WebP de até 2 MB, testar a prévia e remover. Nada é enviado ao servidor; a imagem se perde ao recarregar. O tratamento seguro de upload no backend ainda não existe.

O cadastro agora explica “manter na lista da família” e “convidar só para este evento”. A diferença é de vínculo/reutilização, não de regras de sorteio ou permissão administrativa. O modelo definitivo separará esse vínculo da autorização de responsáveis.

Os botões de contexto servem exclusivamente para apresentação. A proteção real será implementada no servidor em V2-M1. As únicas ações disponíveis são as que funcionam no protótipo; recursos restantes do PRD ainda não estão implementados.

Não copiar dados de familiares reais para os exemplos. Não publicar o protótipo como plataforma autenticada.

## Modo conectado à API V2

Não usa a API estável e não tem seletor de identidade. Os papéis vêm da sessão autenticada; esconder botões não substitui a autorização no servidor.

1. Seguir `amigo-oculto-api/README.md` para instalar dependências, provisionar **somente banco/usuário locais V2**, aplicar migrações e, após confirmar o titular, criar o primeiro administrador pelo comando interativo.
2. Na configuração ignorada da **API V2**, definir `V2_APP_ORIGIN=http://127.0.0.1:5175`. A `.env.example` já recomenda esse valor. Não copiar a `.env` da V1.
3. Iniciar a API em `127.0.0.1:3001` com `npm run dev` na pasta da API.
4. Nesta pasta da interface, executar `npm run dev:connected` e abrir **exatamente** `http://127.0.0.1:5175`. A URL `localhost` não equivale à origem exata configurada.

O Vite encaminha `/api/v2` e `/auth` para a API local mantendo Origin; navegador usa uma única origem e cookie HttpOnly. Não há CORS aberto, token de sessão em JavaScript ou fallback para API Render. Não usar o usuário MySQL administrativo dos ensaios no servidor persistente.

### O que experimentar

- Administrador: entrar com senha → criar família → gerar convite para um e-mail de organizador → copiar link privado para distribuição manual. Criar a família não concede organização automática ao administrador.
- Novo convidado: abrir convite → escolher criar conta → informar nome e senha longa → aceitar e organizar somente a família convidada.
- Conta existente: abrir convite → entrar com a conta correspondente → confirmar aceite. O convite não redefine a senha existente.
- Organizador: escolher família autorizada → **Novo evento** → configurar nome, datas/fuso, valores e instruções → **Criar evento**.
- No evento: **Adicionar pessoa ao evento** → nome e contato opcional → confirmar participação ou deixar pendente. Sem conta ou e-mail obrigatório.
- Para dependentes: cadastrar primeiro os responsáveis (podem ficar fora do sorteio), depois selecionar **Dependente**, marcar de 1 a 10 responsáveis e decidir a preferência de acesso próprio. Isso ainda não gera links de resultado ou permissão autenticada de participante.
- Marcar **Manter na lista da família para outros eventos** se quiser reutilizar a pessoa. Em outro evento, selecionar a pessoa em **De onde vem este cadastro?**. A edição altera somente o evento atual, não o cadastro original nem outras edições.
- Editar pessoas, remover explicitamente apenas do evento e buscar por nome. Não é permitido remover responsável ainda associado a dependentes; editar os dependentes primeiro.
- **Editar configurações do evento** permite abrir/encerrar/reabrir inscrições. Prazo vencido ou inscrições encerradas bloqueiam alterações nas pessoas, inclusive confirmação assistida. Para retomar, revisar/prorrogar o prazo e reabrir explicitamente. Eventos sorteados não são editáveis nesta etapa.
- Recarregar preserva sessão autenticada no cookie. Sair revoga no servidor. Sessão encerrada leva ao acesso novamente, sem continuar exibindo dados privados.

Após recarregar, selecionar novamente família e evento. A migração `005_event_management` deve estar aplicada na API. O administrador geral continua precisando também de convite/papel local de organizador para gerenciar aquela família.

Edições usam a revisão do evento. Em conflito entre abas, o painel exige **Atualizar evento e pessoas** antes de nova tentativa, sem sobrescrever outra alteração. Falha de rede com resposta incerta também exige reconsulta: conferir se o cadastro já foi salvo antes de repetir. A interface não reenvia POST automaticamente. Erros de validação preservam o formulário; consultas falhas não são apresentadas como lista vazia.

### Restrições e verificação antes do sorteio

Com a migração `006_event_restrictions` aplicada, selecionar o evento e clicar **Gerenciar restrições**:

1. **Regra personalizada:** escolher quem não pode tirar quem. Marcar **Aplicar também no sentido inverso** somente se quiser duas direções.
2. **Modelo de casal:** escolher duas pessoas. **Modelo de mesma casa:** escolher de duas a vinte. Ambos preparam regras recíprocas entre selecionados, sem alterar os demais cadastros/regras nem guardar relacionamentos/endereço.
3. Clicar **Revisar alteração**, conferir as regras exatas a adicionar/remover e a verificação da proposta. A prévia não salva nada. Voltar à edição permite revisar sem efeito no servidor.
4. **Salvar regras revisadas** persiste só naquele evento. Regras já existentes são deduplicadas, sem sobrescrever outras. Uma proposta impossível exige reconhecer explicitamente o alerta; salvar configuração intermediária não habilita sorteio.
5. Para remover, usar **Revisar remoção** na regra ou escolher **Remover regras**. A inversa só é removida se marcada. Buscar pessoa nas regras salvas ajuda a localizar as duas direções.

A verificação usa somente **confirmados** na revisão atual, distingue regras inativas e não revela nem realiza sorteio. Menos de dois confirmados não permite verificar viabilidade. Pendentes/recusados não são incluídos silenciosamente; alterações de pessoas ou confirmações podem mudar o resultado. Dependentes/responsáveis não criam restrições automaticamente, e responsáveis fora do sorteio não aparecem nessa seleção.

Pessoas com regras salvas precisam ter essas regras retiradas explicitamente antes de serem removidas ou retiradas do sorteio. Regras podem ser preparadas com inscrições encerradas, mas não após o sorteio. Conflito entre abas ou resposta perdida exige reconsulta; a verificação antiga fica marcada como desatualizada. Os painéis têm rótulos/foco, prévia navegável por teclado e teste automatizado de acessibilidade, sem substituir validação manual com leitor de tela.

### Testar o sorteio real sem liberar resultados

Requer migração `007_private_event_draws` na API (já aplicada no ambiente local preparado). **Criar preferencialmente um evento de teste:** não há refazer/resetar nesta entrega. O agente não usa sua sessão nem sorteia seu evento automaticamente.

1. Confirmar pelo menos duas pessoas (quatro ajudam a experimentar modelos/restrições) e resolver todas as pendências. Recusados e responsáveis fora do sorteio ficam fora, com indicação explícita na revisão.
2. **Preparar sorteio real → Encerrar inscrições → Confirmar encerramento**. O encerramento pode ser cancelado antes de confirmar. Não é preciso voltar às configurações; elas continuam oferecendo a mesma ação como alternativa.
3. Após encerrar, o painel permanece aberto e carrega automaticamente uma nova revisão, com a versão atual do evento, sem gerar pares. Conferir nomes/situações; **Revisar sorteio** permite nova consulta. Pendências continuam pendentes e bloqueiam o sorteio; se precisar editar pessoas, voltar e reabrir inscrições/revisar prazo.
4. Se estiver tudo certo, marcar a confirmação de revisão, digitar **SORTEAR** e clicar em **Realizar sorteio real**. Isso é uma escrita real que congela configurações, participantes e restrições desse evento.
5. Esperado: **Sorteio realizado · resultados não liberados**, com quantidade/data, sem mostrar quem tirou quem. Reload mantém esse estado. Liberação/acessos individuais ficam em painel separado; não há repetir, mostrar pares ou resetar.

Em conflito entre abas ou perda de resposta, usar **Atualizar evento e pessoas**, sem tentar executar repetidamente. O servidor é idempotente por solicitação, mas a UI não reenvia POST automaticamente. Se a gravação tiver concluído, a consulta recupera o estado privado do mesmo sorteio. Sortear não libera resultados nem envia e-mail. Não confundir a tela simulada da demonstração com acesso aos pares persistentes.

### Liberação e consulta individual — entrega local de 13/11/2026

Requer `008_released_individual_results` (aplicada no ambiente local sem alterar registros anteriores). O sorteio já criado pelo titular foi preservado e **não foi liberado pelo agente**. Restrições não foram redesenhadas.

1. Selecionar família/evento já sorteado e localizar **Liberação e acessos individuais**. A administração mostra participantes, destinatários e situação dos acessos, nunca quem tirou quem.
2. Para cada destinatário desejado, usar **Autorizar acesso → Confirmar autorização e gerar link**. Conferir resultado/destinatário. Dependentes oferecem acesso próprio somente se permitido no cadastro, e acessos separados para cada responsável cadastrado, inclusive não participantes. Cadastrar relação não autoriza automaticamente.
3. Copiar o **Link privado para compartilhar** imediatamente. É exibido uma vez, não recuperável. Compartilhar manualmente apenas com a pessoa indicada; não abrir como organizador para conferir resultado alheio. É permitido preparar links antes de liberar: eles continuam bloqueados.
4. Quando decidir disponibilizar os resultados: **Preparar liberação → digitar LIBERAR → Liberar resultados**. Não refaz sorteio, não gera links e não envia mensagens. Não há desfazer liberação nesta etapa. Pode liberar antes ou depois de preparar os acessos.
5. Destinatário abre o link privado, confere evento/pessoa, marca que está em local reservado e usa **Revelar resultado**. Só essa ação registra revelação. Página/preview/inspeção não mostram o nome sorteado nem marcam consulta. **Ocultar resultado** e sair da aba escondem a apresentação; não apagam o que já foi visto.
6. Opcionalmente, em **Guardar este acesso na minha conta**, entrar em uma conta existente, conferir a identidade e confirmar **Vincular acesso à minha conta**. Exige login nos últimos cinco minutos. Outro método de login pode ser usado em outra aba; depois **Verificar conta já conectada**. Em **Meus resultados**, cada acesso é revelado separadamente. Não há cadastro livre nem vinculação automática por nome/e-mail/papel.
7. **Gerar novo link** invalida o anterior e remove o vínculo com conta daquele acesso; a pessoa precisa receber o novo e vinculá-lo novamente se desejar. **Revogar acesso → Confirmar revogação** invalida link e vínculo, sem afetar outros responsáveis/acesso próprio. Nada disso altera pares ou apaga conhecimento já obtido.

Links são credenciais ao portador de 256 bits, válidos por **30 dias** nesta política local provisória. Quem possui um link pode usá-lo e confirmar vínculo: isso não comprova identidade civil, por isso o compartilhamento exige cuidado. Um vínculo já confirmado com conta não depende da validade do link; permanece até revogação/substituição, sempre sujeito à sessão e família ativa. Uso por link é registrado sem atribuir identidade humana. O indicador administrativo de revelação preserva histórico de gerações anteriores e não é confirmação de entrega da mensagem.

O formato é `/resultado#resultado=...`: fragmento removido antes das chamadas, token só na memória/JSON, sem cookies nos pedidos públicos. Reabrir o original após reload; não guardar links em storage, querystrings, capturas ou logs. Outro link na mesma aba descarta o contexto anterior. Falha/resposta perdida exige reconsultar antes de nova escrita; nenhum POST é repetido automaticamente. Falha após emissão pode exigir gerar **outro** link, invalidando o que não foi possível copiar.

**Limite local:** os links `127.0.0.1` funcionam na própria máquina, não no celular ou computador de outra pessoa. Não são publicação remota. Onboarding completo de participantes com conta, sugestões, notificações externas, reset/resorteio e produção continuam pendentes. Evidências: `docs/v2/relatorio-v2-m3-resultados.md`.

Convites usam fragmento `#convite=...`, que não é enviado no request HTTP. O código é retirado do endereço antes das chamadas da interface e fica somente em memória; após recarregar uma página de aceite ainda não concluído, reabrir o convite original. O código continua sendo credencial privada: não compartilhar capturas ou links reais. Links gerados aparecem somente na emissão; se perdidos, reemitir.

Famílias ainda usam iniciais neste modo: upload/armazenamento e leitura autorizada de imagens serão integrados depois. O protótipo mantém a prévia já aprovada. Google está implementado de forma opcional, mas sua homologação com credenciais reais está pendente. Envio externo de e-mail/convites e demais fluxos ainda não estão conectados.

### Google e vínculo explícito

Os botões só aparecem se a API estiver configurada conforme `amigo-oculto-api/README.md` (credenciais locais aprovadas, chave de contexto e callback exato). Não há credenciais de teste como fallback no modo conectado normal.

- Conta existente por senha/e-mail: entrar e usar **Conectar Google à minha conta**, com autenticação recente (até cinco minutos). O vínculo não muda famílias, papéis, nome ou e-mail local. A tela identifica qual conta está sendo conectada.
- Conta Google já vinculada: **Entrar com Google**. E-mail igual sozinho nunca une contas.
- Nova conta com convite: **Aceitar convite com Google**, escolhendo o Google correspondente ao destinatário. Convite continua obrigatório e não concede administração geral.
- Retorno mostra apenas informação de fluxo; a sessão real é validada pelo servidor antes de mostrar áreas privadas. URLs de navegação são restritas ao Google oficial. Marcadores de retorno não são credenciais nem autorização.

A suíte `connected-e2e` usa um **simulador local explicitamente identificado**, com contas `example.invalid`. O build normal não permite navegação ao simulador, e a API normal não oferece suas rotas. Isso prova a integração das telas/domínio, não login real no Google. O adaptador do SDK oficial tem testes criptográficos separados; falta o ensaio real autorizado. Traces continuam desligados, e erros do proxy de autenticação são redigidos para não imprimir códigos de callback.

### Link de e-mail e recuperação de senha

A opção só aparece quando a API habilita sua caixa local. Seguir a seção **Caixa de e-mail local** em `amigo-oculto-api/README.md` para configurar chave privada, reiniciar API e processar mensagens com `mail:deliver:local`. Não há consulta pública dessas mensagens; o desenvolvedor lê os arquivos privados fora do navegador. Não é envio real para a caixa de entrada da pessoa.

Na tela de acesso, usar **Usar link de e-mail** ou **Esqueci minha senha**. A resposta é genérica e não confirma existência de conta. O link preparado contém `#acesso=...` ou `#redefinir=...`, é retirado do endereço e permanece somente na memória; recarregar exige reabrir o original. Fragmentos duplicados ou com várias finalidades são rejeitados.

Abrir o link **não** inicia sessão nem altera senha. A pessoa deve confirmar **Entrar com este link** ou preencher uma nova senha e confirmar. Recuperação encerra as sessões existentes da conta e volta ao login, sem autenticação automática. Links são de uso único e valem 15 minutos desde o pedido. Ao abrir com outra conta já autenticada, a tela avisa sobre a possível troca de contexto.

Para uma conta existente aceitar convite depois de entrar por e-mail em outra aba, reabrir o convite original e confirmar o aceite com a conta correspondente. Não unir automaticamente contas por e-mail ou salvar credenciais em storage para retomar o fluxo.

### Build e testes integrados

```sh
npm run build:connected
npm run test:e2e:connected
```

Build separado em `dist-connected/`; demonstração continua em `dist/`. A seleção de modo é resolvida no build: os dados fictícios da demonstração não são incluídos no JavaScript conectado. Arquivos gerados não são versionados. Este é um build de desenvolvimento do produto, não autorização de publicação.

E2E conectado requer dependências da API instaladas, MySQL 8 local e Chrome. Playwright inicia **fixture descartável**, não `.env`/API persistente: backend em `127.0.0.1:3003`, frontend em `127.0.0.1:5176`, esquema aleatório próprio. Ao terminar, fecha processos e remove somente o esquema criado pelo ensaio. Não reutiliza serviços existentes nessas portas. Credenciais fictícias `example.invalid` existem só no script e no teste, nunca na aplicação de desenvolvimento normal.

Os ensaios completos percorrem navegador → proxy → API → MySQL com contas fictícias. Agora incluem login por e-mail, recuperação, rejeição da senha antiga e aceite explícito do link; o teste lê a caixa **pelo Node, nunca por endpoint HTTP** e confirma que o Vite não serve o arquivo privado. Casos de falha interceptam respostas no Playwright, separados do fluxo real. Desktop/celular são viewports emulados; axe não certifica acessibilidade integral. Traces e screenshots automáticos estão desativados para reduzir persistência de credenciais. Artefatos ficam em `test-results-connected/`, separados da demonstração.

Também incluem liberação/revelação independente, vínculos explícitos em conta existente, responsáveis não participantes, rotação/revogação isoladas, links inválidos e respostas perdidas sem repetição. Não usam sua sessão, sorteio ou links persistentes.
