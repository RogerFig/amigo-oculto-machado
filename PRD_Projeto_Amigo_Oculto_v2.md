# PRD — Amigo Oculto 2.0

**Versão do produto:** 2.0  
**Versão do documento:** 0.16  
**Data:** 10/11/2026  
**Atualizado:** 11/11/2026  
**Status:** aprovado pelo responsável para desenvolvimento incremental; decisões pendentes continuam sujeitas a validação e publicação exige autorização específica  
**Branch de trabalho:** `v2.0`

## 1. Visão do produto

Evoluir o amigo oculto familiar para uma plataforma que permita organizar múltiplas famílias e eventos, com participação autônoma ou assistida, convites e notificações por e-mail, acesso híbrido aos resultados e uma experiência simples, acessível e responsiva.

**Princípio central:** ter uma conta é uma possibilidade, não uma obrigação para participar. O organizador continua podendo cadastrar familiares e convidados, inclusive idosos, crianças e pessoas sem familiaridade com tecnologia. Responsáveis podem ajudar dependentes sem compartilhar senhas.

Este documento substitui, para a nova versão, as limitações de escopo do PRD 1.0. O documento anterior e os relatórios permanecem como histórico e linha de base de segurança. Requisitos aqui propostos ainda dependem das decisões da seção 13.

**Diretriz de execução aprovada:** mudanças estruturais e substituição da implementação atual são permitidas quando justificadas por eficiência, manutenção, acessibilidade, usabilidade e experiência dos usuários. Não há obrigação de preservar a stack. Isso não autoriza perda de dados, alteração de produção ou eliminação de fluxos assistidos. A execução começa pelo V2-M0; arquitetura e protótipos estão registrados em `docs/v2/` e `amigo-oculto-web/`.

## 2. Contexto e linha de base

A versão estável oferece administração autenticada, cadastro de participantes, restrições, sorteio transacional e links individuais sem login. Os relatórios registram correções de segurança, rotação de tokens, testes de concorrência e validação funcional em celular e desktop.

Referências: `PRD_Projeto_Amigo_Oculto.md`, `docs/relatorio-marco-5.md`, `docs/relatorio-lacunas-prd.md` e `docs/plano-rotacao-links.md`. O relatório final registra 46 testes aprovados; essa é uma evidência histórica, não uma execução feita para este PRD.

Stack atual: Node.js, Express 4, Sequelize 6, MySQL, templates EJS e frontend estático HTML/CSS/JS. Não há framework de frontend a atualizar. Uma eventual adoção de framework deve ser uma decisão técnica justificada, não um requisito presumido.

## 3. Objetivos e indicadores

1. Organizar famílias e eventos independentes sem misturar participantes, contatos, restrições ou resultados.
2. Permitir cadastro próprio e login social, preservando a participação sem conta.
3. Reduzir o trabalho manual de cadastro assistido e distribuição dos links.
4. Permitir que responsáveis recebam resultados de dependentes de forma explícita e segura.
5. Ajudar quem vai presentear com sugestões cadastradas pelo participante ou seu responsável.
6. Melhorar navegação, restrições, listagem de links e apresentação do resultado em celular e desktop.
7. Preservar as garantias de integridade e confidencialidade da versão estável.

**Indicadores de aceite:** zero acessos cruzados nos testes de isolamento; sorteios sempre completos e válidos; fluxo integral disponível sem conta do participante; nenhuma mensagem com resultado incorreto ou de evento errado; falhas de envio visíveis e recuperáveis; fluxos principais utilizáveis em celular e por teclado. Metas de volume, tempo de execução e taxa de sucesso de entrega serão definidas após estimativa de uso e escolha dos provedores.

## 4. Públicos e conceitos

| Conceito | Definição |
|---|---|
| Conta | Identidade autenticada de um usuário; pode participar de várias famílias e eventos |
| Família/grupo | Espaço que reúne membros e organiza eventos; não precisa representar parentesco formal |
| Administrador geral | Usuário com papel global de gestão da plataforma, separado das permissões de cada família e sem acesso automático aos resultados |
| Organizador | Usuário com permissão de administrar determinado grupo/evento; não é administrador de toda a plataforma |
| Evento | Edição independente de amigo oculto, com participantes, restrições, estado e sorteio próprios |
| Participante | Inscrição em um evento, com ou sem conta vinculada |
| Convidado avulso | Participante de um evento sem obrigação de integrar a família ou criar conta |
| Dependente | Participante cujo acesso e/ou recebimento de resultados é delegado a responsável autorizado |
| Responsável | Pessoa autorizada a auxiliar um dependente; não precisa participar do mesmo sorteio |

**Distinção obrigatória:** dependência não significa exclusão do sorteio. Pai e filho inscritos continuam sendo participantes distintos, cada um com sua atribuição. Dependência também não cria restrições de sorteio automaticamente.

## 5. Escopo solicitado

### 5.1 Contas e autenticação

- Cadastro e login para familiares que desejarem usar uma conta.
- Login social com Google.
- Alternativas de acesso por e-mail e senha e por link de acesso enviado por e-mail, com recuperação segura. Links de login devem ser temporários, de uso único e não expostos em logs; não confundir com links de resultado.
- Plataforma somente para convidados: não permitir cadastro aberto nem criação livre de famílias por visitantes. O administrador geral gerencia convites de organizadores; organizadores convidam familiares apenas no seu escopo. Definir a provisão inicial do administrador geral e a política de criação de famílias. Todos os métodos de login respeitam essa regra; entrar com Google não concede participação automaticamente.
- Sessões seguras, logout e proteção contra tentativas abusivas.
- Vinculação de participação previamente cadastrada a uma conta somente após comprovação de acesso e autorização; nunca apenas por nome ou e-mail coincidente.
- Não unir automaticamente identidades de provedores diferentes apenas por coincidência de e-mail.
- Cadastro administrativo não cria uma senha compartilhada nem obriga o participante a ativar conta.

### 5.2 Múltiplas famílias e eventos

- Uma conta pode integrar mais de uma família e participar de múltiplos eventos.
- **Somente o administrador geral da plataforma pode criar famílias.** Organizadores convidados administram apenas famílias autorizadas e não podem criar novas famílias, nem por interface nem por chamada direta à API.
- Cada evento pertence a uma família/grupo e possui nome, participantes, restrições, organizadores e estado próprios.
- Cada família pode ter uma imagem opcional que a represente (foto, logo ou brasão), além do nome. O organizador autorizado pode definir, substituir ou remover a imagem. Sem imagem, usar iniciais ou ícone neutro; o nome deve continuar visível.
- A imagem pertence à família, não a um evento específico. Exibi-la nos contextos autorizados da família e seus eventos, sem expor imagens privadas de outros grupos. Não alterar a marca global da plataforma.
- A listagem de famílias na administração geral também exibe a imagem de cada família; quando ausente, mostrar iniciais ou ícone neutro junto ao nome. Esse acesso operacional não concede acesso a resultados ou presentes.
- Política inicial de imagem: JPG, PNG ou WebP, até 2 MB, com visualização que preserve o conteúdo sem corte obrigatório. Antes da persistência real, validar conteúdo e dimensões no servidor, reprocessar a imagem e remover metadados; não confiar em extensão, MIME do cliente ou validação do protótipo. Definir armazenamento, controle de acesso e descarte da imagem substituída antes da integração.
- Configurar data da troca, faixa de valor com moeda e instruções do encontro; datas e prazos devem considerar o fuso horário do evento.
- Permissões verificadas no servidor em toda leitura e escrita; saber um ID não concede acesso.
- Cadastro de um familiar no grupo não o inscreve automaticamente em todos os eventos.
- Dados e operações de um evento não alteram outro, mesmo quando compartilham participantes.
- Estados propostos: `rascunho → inscrições abertas → inscrições encerradas → sorteado não liberado → resultados liberados → encerrado`; cancelamento e reabertura são ações explícitas. A liberação pelo organizador é obrigatória e separada do cálculo do sorteio.
- Duplicar evento para outra edição, reaproveitando configurações, convidados e restrições mediante revisão. Não copiar pares, tokens, confirmações, visualizações ou tarefas de envio; exigir novas datas e revisar responsáveis e autorizações.
- Após sorteio, bloquear mudanças que invalidem participantes, pares ou restrições. Refazer exige confirmação e tratamento explícito dos links e envios anteriores.

### 5.3 Cadastro simples, assistido e avulso

- O organizador pode cadastrar uma pessoa e inscrevê-la sem e-mail, celular ou conta obrigatórios.
- Formulário inicial curto; contato e demais dados são opcionais, salvo quando necessários ao canal de envio escolhido.
- Permitir selecionar membros existentes ou adicionar convidados diretamente ao evento.
- Distinguir visualmente membro da família, convidado, participante com conta e cadastro assistido, sem expor dados desnecessários.
- Explicar o vínculo em linguagem simples: “manter na lista da família” ou “convidar só para este evento”. Esse vínculo não altera regras de sorteio, acesso ao próprio resultado ou presentes; não concede permissão de organização. Assistência por responsável é uma autorização distinta e deve ser modelada separadamente no sistema definitivo.
- Alertar sobre possíveis duplicidades sem tratar pessoas homônimas como uma só.
- Participações já vinculadas não podem ser apropriadas por outra conta sem autorização.
- Confirmação de participação com prazo: mostrar pendentes, confirmados e recusados. Não incluir pendentes silenciosamente no sorteio. Permitir confirmação assistida pelo organizador, registrando quem confirmou; definir a política para alterações após o prazo.

### 5.4 Convites e envio automático

- Convites para participação por e-mail, sem revelar resultados. Manter compartilhamento manual de convites para quem não usa e-mail.
- Convite informa família/evento e permite aceite simples; criar conta não deve ser condição universal de aceite.
- Nenhum resultado fica acessível e nenhuma comunicação de resultado é enviada antes de liberação explícita pelo organizador, inclusive em links já conhecidos e sessões autenticadas.
- Após liberação, comunicar a disponibilidade por e-mail aos destinatários autorizados, direcionando usuários com conta à página comum de resultado. Para participantes sem conta, manter link individual seguro e compartilhamento manual, com envio por e-mail quando disponível e autorizado.
- Permitir envio individual, em lote e reenvio, com destinatário identificado e confirmação do escopo.
- O corpo da mensagem não revela o nome sorteado: envia somente o link e o contexto mínimo.
- Separar token de convite, token de resultado e acesso de edição; aceitar convite não concede poderes administrativos.
- Registrar situação por destinatário: pendente, em processamento, aceito pelo provedor, entregue quando informado, falhou ou cancelado. Não confundir aceitação pelo provedor com entrega/leitura.
- Falha de envio não refaz o sorteio e não invalida seu resultado.
- Evitar duplicidades em cliques repetidos, retentativas, reinícios e webhooks repetidos; manter histórico de tentativas sem armazenar segredos em logs.
- Antes do envio, conferir versão do sorteio, validade do link e destino autorizado. Cancelar tarefas antigas após reset; envios já entregues não podem ser desfeitos.
- Manter cópia manual de link e compartilhamento manual como alternativa quando o serviço estiver indisponível ou o contato não existir.

**WhatsApp fora do escopo:** não haverá integração automática, API, provedor, webhooks ou lembretes via WhatsApp. Essa integração foi retirada do planejamento, não apenas adiada. O organizador pode copiar links e compartilhá-los manualmente pelo aplicativo ou por outro meio, sem dependência técnica da plataforma.

**E-mail:** selecionar provedor, verificar domínio/remetente e tratar devoluções e falhas. Telefones e endereços reais não devem aparecer em fixtures ou documentação pública.

### 5.5 Dependentes e responsáveis

- O organizador pode cadastrar um dependente e associar um responsável, inclusive quando o dependente é adulto ou não possui conta.
- A relação deve indicar quem pode receber o resultado e quem pode editar as sugestões de presentes.
- Um responsável pode acompanhar vários dependentes, preservando a identificação de cada resultado.
- Permitir vários responsáveis por dependente, com concessão e revogação individuais por evento.
- O dependente pode, opcionalmente, receber e consultar o próprio resultado, independentemente dos acessos delegados. Essa opção deve ser explícita no cadastro.
- O responsável pode receber seu próprio link e links separados dos dependentes, claramente identificados.
- Alterar contato ou responsável exige autorização e registro; simples conhecimento de nome, telefone ou e-mail não concede acesso.
- Definir como revogar acessos já concedidos; revogar um responsável não deve revogar automaticamente os demais nem o acesso próprio do dependente.
- Não mostrar todos os resultados dos dependentes ao abrir um único link comum de participante. Um painel agregado, se adotado, exige autenticação e autorização específicas.
- Informar que o responsável pode conhecer resultados dos dependentes. Se houver risco de revelar quem o tirou, apresentar aviso e oferecer restrição explícita, sem alterar silenciosamente as regras do sorteio.

### 5.6 Sugestões de presentes

- Cada participante pode cadastrar e editar sugestões de presentes para aquele evento.
- Proposta de campos: descrição e link opcional; quantidades e limites a definir.
- O responsável autorizado pode gerenciar a lista do dependente; o organizador pode ajudar cadastros assistidos, conforme a política de edição aprovada.
- Quem tirar o participante vê suas sugestões na tela de resultado, sem receber acesso de edição.
- Não tornar a lista pública para toda a família por padrão.
- Permitir atualização das sugestões após o sorteio, sem mudar os pares; informar que sugestões são preferências, não obrigações de compra.
- Acesso sem conta à edição deve usar autorização própria, diferente do link usado por quem vai presentear. Encaminhar um resultado não pode permitir alterar a lista de outra pessoa.
- Validar links, permitir somente protocolos seguros e não carregar conteúdo externo automaticamente. Não implementar scraping de lojas nesta versão.

### 5.7 Experiência visual e acessibilidade

- Interface responsiva, com prioridade ao celular e linguagem simples.
- Em telas pequenas, navegação recolhida em botão de menu com indicação de estado, acionamento por teclado, fechamento ao selecionar destino ou pressionar Escape e gestão de foco. Não comprimir os itens em uma fileira de botões. Em desktop, manter navegação lateral visível.
- Navegação clara entre famílias, eventos e participação pessoal; sempre mostrar o contexto atual.
- Tela de resultado com nome destacado e sugestões de presentes, preservando o segredo até a ação consciente de visualizar.
- A página, o título, metadados e prévias de WhatsApp/e-mail não devem antecipar a pessoa sorteada. Evitar ferramentas de terceiros nas páginas sensíveis.
- Restrições: busca por participante, indicação clara de quem não pode tirar quem, diferenciação entre regra direcional e recíproca, revisão e salvamento compreensíveis.
- Não prometer solução apenas porque cada pessoa possui um candidato; a validação deve considerar a viabilidade global.
- Oferecer atalhos de restrição recíproca para casais e grupos da mesma casa, com revisão dos pares antes de salvar. Pertencer a esses grupos não aplica bloqueios sem escolha explícita.
- Links: busca, filtros por evento/situação de envio e indicação do destinatário, responsável e estado do sorteio, sem expor o nome sorteado na listagem.
- Adição avulsa rápida, preservação de formulário em erro e prevenção de cadastros repetidos por duplo clique.
- Estados consistentes de carregamento, vazio, sucesso, erro e conexão indisponível.
- Fluxos principais alinhados a WCAG 2.2 AA: contraste, foco, teclado, rótulos e mensagens acessíveis; áreas de toque confortáveis e respeito à redução de movimento.

### 5.8 Acesso ao resultado — modelo híbrido aprovado

**Decisão aprovada:** uma página comum de “Meu resultado”, com identificação pela sessão, para usuários com conta; link individual seguro para participantes sem conta. Preservar o fluxo assistido sem exigir cadastro ou senha.

- Usuários autenticados veem os eventos em que participam e, após liberação, o próprio resultado. A URL comum não é uma credencial: o servidor verifica identidade, evento, participação e liberação em toda consulta.
- Responsáveis autenticados podem alternar entre seu resultado e os de dependentes autorizados, com identificação clara de cada pessoa.
- Pessoas sem conta recebem link individual imprevisível e limitado ao resultado autorizado; nunca um acesso por nome, telefone, ID sequencial ou código curto previsível.
- Para responsáveis sem conta, usar links separados por dependente e por destinatário autorizado, permitindo revogação individual. Não criar painel agregado público por um único link compartilhado.
- Link de resultado funciona como credencial ao portador: pode ser encaminhado e não comprova identidade. Explicar essa limitação e permitir revogação/reemissão conforme política aprovada.
- O organizador pode copiar e compartilhar manualmente o link assistido, sem obrigar integração de WhatsApp. Usuários com conta não precisam receber um link secreto pessoal para cada evento.
- Notificações e lembretes são separados do acesso e enviados por e-mail quando houver endereço autorizado. Uma página única reduz distribuição de credenciais, mas não avisa sozinha que o sorteio foi liberado. Para quem não usa e-mail, a comunicação é assistida/manual.
- Não exigir código por e-mail ou celular de quem não possui esses recursos. Acesso por código de uso único pode ser avaliado como alternativa futura, sem substituir automaticamente o link assistido.

### 5.9 Visualização e lembretes programados

- Registrar a primeira ação consciente de revelar o resultado após a liberação, não apenas carregamento de página, prévia de link, entrega de mensagem ou visita de robô.
- Exibir ao organizador se o resultado foi visualizado, sem mostrar quem foi sorteado. Em dependentes, distinguir abertura pelo responsável autenticado e pelo próprio participante quando identificáveis.
- Abertura por link sem conta prova uso da credencial, não identidade da pessoa; apresentar essa limitação no painel.
- Registrar visualização por versão do sorteio. Novo sorteio não herda confirmações antigas.
- Configurar lembretes de confirmação de participação, resultado ainda não visualizado e data da troca, respeitando fuso horário, preferências, consentimentos e limites de frequência.
- Cancelar lembretes obsoletos após confirmação, visualização, recusa, revogação, cancelamento ou reset. Não revelar resultados nas mensagens.
- Provedor, custos e infraestrutura dos lembretes por e-mail serão aprovados antes da implementação. Não haverá lembretes automáticos por WhatsApp.

### 5.10 Painel do administrador geral da plataforma

- Área administrativa global, distinta da área do organizador, com autorização no servidor em todas as operações.
- Gerenciar famílias, convites de organizadores e concessão/revogação desse papel nas famílias autorizadas.
- Consultar e gerenciar status de contas e famílias, com confirmação e registro de ações sensíveis. Suspender não equivale a apagar dados ou resetar sorteios.
- Gerenciar configurações operacionais da plataforma, sem expor senhas, tokens ou credenciais de provedores na interface. Segredos de infraestrutura permanecem em configuração segura do ambiente.
- Acompanhar falhas e situação operacional de envios de e-mail, com dados mínimos para suporte, sem revelar links secretos ou conteúdo de resultados.
- Consultar registros de ações administrativas com ator, ação, escopo, data e desfecho; aplicar minimização de dados e política de retenção.
- Não visualizar pares, resultados, links individuais ou listas privadas de presentes por possuir o papel global. Não incluir impersonação de usuários nem acesso excepcional a segredos como funcionalidade desta versão.
- Gestão da plataforma não concede inscrição em eventos nem papel de organizador automaticamente.

### 5.11 Painel do organizador da família/evento

- Área própria com seleção clara da família e do evento; listar somente contextos em que o usuário tem autorização.
- Gerenciar membros, convites familiares, cadastros assistidos, convidados avulsos, dependentes e respectivos responsáveis.
- Criar e configurar eventos quando autorizado, incluindo data, faixa de valor, instruções, prazo de confirmação e duplicação para nova edição.
- Acompanhar confirmados, pendentes e recusados, configurar restrições individuais e modelos de casal/casa e revisar a viabilidade do sorteio.
- Executar sorteio e liberar resultados em ações separadas; refazer/resetar somente mediante confirmação e tratamento dos acessos e tarefas anteriores.
- Acompanhar visualização de resultados, configurar lembretes por e-mail, consultar falhas do próprio evento e gerenciar links assistidos para distribuição manual.
- Não listar os pares sorteados no painel. A possibilidade de abrir links assistidos deve ser informada conforme a seção 6.
- Não acessar configurações globais, registros de outras famílias ou conceder a si próprio o papel de administrador geral.

## 6. Permissões e privacidade

### 6.1 Separação administrativa

| Ação | Administrador geral | Organizador da família/evento |
|---|---|---|
| Gerir famílias e status de contas na plataforma | Sim, com auditoria | Não; apenas gestão local autorizada |
| Convidar e conceder/revogar papel de organizador | Sim, com escopo explícito | Não por padrão; eventual delegação depende de decisão |
| Gerir configurações e acompanhar falhas globais de e-mail | Sim, sem segredos ou resultados | Não; somente envios do próprio escopo |
| Gerir participantes, restrições, sorteio e liberação | Somente se também organizador daquele contexto | Sim, no contexto autorizado |
| Consultar resultados e presentes privados | Não pelo papel global | Apenas conforme participação, delegação ou limitações dos links assistidos |
| Consultar registros administrativos | Globais, com dados mínimos | Ações do próprio escopo, sem dados de outras famílias |

Uma conta pode acumular os dois papéis, mas cada operação exige a permissão específica. A interface deve tornar o contexto explícito; mudar de painel não amplia direitos. Revogação de papel ou suspensão deve impedir novas operações autorizadas por esse vínculo, inclusive em sessões existentes; definir os efeitos nos acessos sem conta antes de implementar suspensão de família.

### 6.2 Participação e assistência

| Ação | Organizador do evento | Participante com conta | Pessoa sem conta | Responsável autorizado |
|---|---|---|---|---|
| Gerir inscrições/restrições e sortear | Sim | Não, salvo papel adicional | Não | Não, salvo papel adicional |
| Consultar o próprio resultado | Link ou acesso autorizado | Sim, no seu evento | Link individual | Somente se participante |
| Consultar resultado de dependente | Não por ser organizador apenas | Não por ser familiar apenas | Apenas com autorização específica | Sim, para dependentes autorizados |
| Editar sugestões próprias | Se participante ou assistência autorizada | Sim | Acesso de edição específico | Se participante |
| Editar sugestões de dependente | Assistência autorizada | Não por padrão | Não por padrão | Conforme delegação |
| Consultar sugestões de quem tirou | Se participante | Sim, após sorteio | Pelo resultado individual | No resultado autorizado do dependente |
| Gerir contatos e envios | Sim, no evento autorizado | Apenas dados próprios | Fluxo autorizado, a definir | Dados sob sua responsabilidade |

Gestão dos links já permite ao organizador potencialmente abrir os resultados; isso deve ser explicado com transparência. A nova versão não deve prometer segredo absoluto em relação a quem administra ou detém os links. Listar pares completos não é uma funcionalidade incluída.

Tokens funcionam como credenciais de acesso: devem ser imprevisíveis, ter escopo específico e nunca aparecer em logs, analytics ou respostas públicas. Política de validade, rotação e revogação deve ser definida por finalidade; não invalidar links estáveis já distribuídos sem plano aprovado.

Tratar contatos, vínculos familiares e dados de menores com minimização e acesso restrito. Documentar finalidade, consentimentos aplicáveis, retenção, exclusão e revogação. Não assumir que cadastro por familiar equivale a consentimento para qualquer comunicação.

## 7. Requisitos técnicos e não funcionais

- Preservar sorteio válido, transacional e resistente a concorrência, com validação no servidor e testes de regressão.
- Aplicar isolamento por família/evento também em consultas, relacionamentos, filas, mensagens e webhooks, não apenas na interface.
- Usar restrições e índices no banco para impedir inscrições e atribuições duplicadas e referências entre eventos incompatíveis.
- Manter autenticação segura, autorização por recurso, CSRF quando aplicável, prevenção de XSS, proteção contra abuso e segredos fora do código.
- Para login social, usar fluxos e bibliotecas mantidos, validar estado/retorno e restringir redirecionamentos; documentar provedores e política de vinculação de contas.
- Introduzir migrações de banco versionadas antes da evolução de dados. Não depender de sincronização automática para transformar produção.
- Sorteio e entrega são processos distintos: resultado persistido primeiro; tarefa de envio registrada de forma confiável; processamento com retentativas limitadas e idempotência.
- Autenticar webhooks e validar seu escopo antes de atualizar estados. Não incluir link secreto completo no histórico operacional.
- Avaliar versões suportadas de Node, Express, Sequelize e dependências com base em suporte, segurança e compatibilidade no momento da implementação.
- Decidir por registro de arquitetura se o frontend permanece estático ou adota framework. Considerar complexidade de formulários, autenticação, manutenção, hospedagem e acessibilidade. Não autorizar reescrita ampla apenas por atualização visual.
- Definir volume esperado de famílias, eventos, participantes e mensagens antes de estabelecer metas de desempenho e infraestrutura.
- Dados e serviços de desenvolvimento/homologação devem ficar separados de produção; mensagens de teste devem usar sandbox ou destinatários explicitamente autorizados.

## 8. Modelo conceitual proposto

Entidades a detalhar tecnicamente após aprovação:

- **Usuário/conta** e **identidade de autenticação**.
- **Atribuição de papel global** e **registro de ação administrativa**, separados dos vínculos e papéis por família/evento.
- **Família/grupo** e **vínculo de usuário com papel**.
- **Pessoa/perfil assistido**, distinta da identidade de login.
- **Evento** e **inscrição de participante**, incluindo convidado sem conta.
- **Autorização de responsável**, com escopo e permissões.
- **Restrição**, referenciada às inscrições do mesmo evento.
- **Execução de sorteio** e **atribuições**, identificando a versão do resultado.
- **Sugestão de presente**, vinculada à inscrição.
- **Convite**, **credencial de acesso** e **consentimento de comunicação**.
- **Tarefa/tentativa de envio** e registro mínimo de ações sensíveis.

Não inferir que telefone ou e-mail é único por participante: vários dependentes podem compartilhar o contato de um responsável. Alterar uma participação não deve alterar retroativamente outros eventos.

## 9. Fluxos principais de aceite

1. **Família autônoma:** administrador geral cria a família e convida organizador → convidado cria conta ou aceita com a conta já autenticada correspondente → organizador cria evento na família autorizada e convida familiares → familiares aceitam e participam → organizador define restrições → sorteia → libera resultados → sistema notifica por e-mail → participante entra em “Meu resultado” e vê as sugestões de quem tirou.
2. **Participação assistida:** organizador cadastra pessoa sem conta → informa contato autorizado ou mantém distribuição manual → inscreve no evento → pessoa abre link sem login.
3. **Responsável:** organizador cadastra dependentes e delegação → sorteio é confirmado e liberado → responsável com conta consulta os resultados autorizados no painel; sem conta, usa links identificados → gerencia somente sugestões autorizadas.
4. **Convidado avulso:** organizador adiciona convidado apenas ao evento → participação não cria vínculo obrigatório com a família → acesso continua limitado àquele evento.
5. **Falha de entrega:** sorteio permanece válido → erro aparece no painel → organizador corrige o destino autorizado e reenvia, ou copia o link → nenhuma nova atribuição é gerada.
6. **Sorteio impossível:** sistema informa impossibilidade sem persistência parcial e sem disparar mensagens de resultado.
7. **Reabertura/reset:** organizador confirma impacto → tarefas antigas são canceladas → política de revogação é aplicada → participantes recebem comunicação aprovada; nenhuma alteração silenciosa.
8. **Administração geral:** administrador acessa painel global → gerencia família ou convida organizador → ação é registrada → organizador acessa apenas a família autorizada; o papel global não abre resultados.
9. **Papéis acumulados:** usuário que também é administrador geral entra no painel de sua família → organiza seu evento com permissões locais → não obtém acesso aos sorteios das demais famílias.

## 10. Entrega incremental proposta

Todos os itens solicitados compõem o objetivo da 2.0. As etapas abaixo organizam dependências; não removem funcionalidades do escopo.

| Etapa | Entrega | Critério de saída |
|---|---|---|
| V2-M0 — decisões e arquitetura | Validar PRD, permissões, provedores, custos, modelo e migração | Decisões bloqueadoras respondidas; protótipos dos fluxos assistido e responsável aprovados |
| V2-M1 — fundação | Contas, autenticação, famílias, eventos, papéis globais/locais, painel do administrador geral, auditoria e migrações | Testes de isolamento e acesso aprovados; administração global sem acesso a resultados; dados legados preservados em ensaio |
| V2-M2 — participação | Painel do organizador, convites, cadastros assistidos/avulsos, responsáveis e restrições por evento | Fluxos com e sem conta funcionais e autorizados; organizador limitado ao próprio escopo |
| V2-M3 — sorteio e presentes | Sorteio por evento, sugestões e nova tela de resultado | Integridade, sigilo, delegação e edição de listas testados |
| V2-M4 — comunicações | E-mail, lembretes programados, fila, estados e reenvio; compartilhamento manual de links assistidos | Ensaio com destinos autorizados, falhas, duplicatas e reset durante envio |
| V2-M5 — homologação e lançamento | Revisão visual transversal, acessibilidade, regressão e migração ensaiada | Aceite em celular/desktop e plano de produção aprovado |

Interface responsiva e testes devem acompanhar todas as etapas, não ficar apenas para a última. Cada etapa deve produzir relatório de evidências e riscos. Não iniciar implementação com decisões de segurança ou modelo de dados bloqueadoras em aberto.

## 11. Matriz mínima de testes

| ID | Cenário | Resultado esperado |
|---|---|---|
| V2-T01 | Conta tenta acessar família/evento alheio por ID | Acesso negado, sem revelar dados |
| V2-T02 | Mesmo usuário participa de eventos distintos | Dados e resultados independentes |
| V2-T03 | Organizador cadastra pessoa sem contato/conta | Participação e distribuição manual funcionam |
| V2-T04 | Convidado aceita convite repetido, vencido ou revogado | Sem duplicação ou elevação de privilégio |
| V2-T05 | Tentativa de vincular cadastro alheio a conta | Bloqueada sem comprovação/autorização |
| V2-T06 | Login social e vinculação de identidade | Fluxo legítimo funciona; retorno adulterado e vínculo indevido falham |
| V2-T07 | Responsável com vários dependentes | Acessa apenas resultados e listas delegados |
| V2-T08 | Contato compartilhado por dependentes | Links identificados e atribuições distintas |
| V2-T09 | Responsável alterado/revogado | Acessos seguem política aprovada; nenhum envio ao antigo destino |
| V2-T10 | Sorteio inviável, falha de banco ou concorrência | Sem pares parciais ou execuções conflitantes |
| V2-T11 | Usar credencial de resultado para editar presentes | Operação negada |
| V2-T12 | Presente com HTML ou URL maliciosa | Conteúdo inerte e URL rejeitada |
| V2-T13 | Repetir envio, tarefa ou webhook | Sem duplicação indevida; estado consistente |
| V2-T14 | Provedor indisponível ou contato inválido | Erro visível, retentativa controlada e alternativa manual |
| V2-T15 | Reset enquanto existem envios pendentes | Tarefas obsoletas não enviam resultado antigo |
| V2-T16 | Prévia de link, logs e cache | Sem nome sorteado ou credenciais expostas |
| V2-T17 | Celular, desktop, teclado e leitor de tela | Fluxos principais utilizáveis; sem conteúdo inacessível |
| V2-T18 | Migração de cópia isolada da versão estável | Participantes, restrições, pares e links preservados conforme plano |
| V2-T19 | Consultar resultado calculado, mas não liberado | Negado tanto por sessão quanto por link; nenhuma mensagem de resultado enviada |
| V2-T20 | Prévia automática versus ação de revelar | Apenas ação explícita registra visualização; sem alegar identidade por link |
| V2-T21 | Duplicar evento | Sem resultados, credenciais, confirmações ou tarefas herdados |
| V2-T22 | Vários responsáveis e revogação de um deles | Demais acessos autorizados preservados; revogado perde acesso |
| V2-T23 | Login válido sem convite ou participação | Não concede ingresso na plataforma ou em evento alheio |
| V2-T24 | Prazo de confirmação e lembretes obsoletos | Regras de prazo respeitadas; tarefas antigas canceladas e sem duplicidades |
| V2-T25 | Administrador geral tenta abrir pares, links ou presentes privados pelo papel global | Acesso negado, sem dados sensíveis em respostas ou painel |
| V2-T26 | Organizador tenta acessar painel/API global ou outra família | Acesso negado, mesmo manipulando IDs ou requisições |
| V2-T27 | Conta acumula papel global e local | Cada operação usa o escopo correto; nenhuma autorização implícita em outros eventos |
| V2-T28 | Concessão/revogação de papel e suspensão de conta | Ação auditada, sem autoelevação indevida; sessões existentes respeitam a mudança |
| V2-T29 | Inspeção de auditoria e falhas de e-mail nos painéis | Sem credenciais ou resultados; organizador vê somente registros do próprio escopo |
| V2-T30 | Menu em tela pequena, teclado e troca de contexto | Abre/fecha, comunica estado e preserva foco; itens recolhidos não recebem foco |
| V2-T31 | Definir, substituir ou remover imagem da família | Apenas organizador autorizado; imagem opcional, nome preservado e alternativa sem imagem |
| V2-T32 | Imagem inválida, excessiva ou de outra família | Rejeição segura/negação de acesso no servidor; imagem anterior preservada em falha |

## 12. Compatibilidade e implantação

- A branch `main` permanece como base estável; trabalhar em `v2.0` não garante, por si só, isolamento de banco ou hospedagem.
- Confirmar que a branch de desenvolvimento não dispara deploy no serviço estável; usar ambiente e banco de homologação próprios.
- Proposta de migração: representar os dados existentes em uma família e um evento legados, preservando os vínculos e resultados. Detalhar a conversão após inspecionar o schema real.
- Preservar links existentes sempre que seguro e viável; qualquer quebra exige aprovação, comunicação e redistribuição planejadas.
- Antes de produção: backup atual, restauração ensaiada, migração em cópia isolada e plano de reversão compatível com mudanças de dados.
- Não executar reset real, invalidar links, enviar mensagens reais, contratar serviços ou publicar sem autorização explícita.

## 13. Decisões confirmadas e pendentes

### Confirmadas pelo responsável

- Login com Google, e-mail/senha e link de acesso por e-mail.
- Plataforma somente para convidados.
- Criação de famílias exclusiva do administrador geral. Organizadores não podem criar novas famílias.
- Dois painéis administrativos: administrador geral da plataforma e organizador da família/evento, com permissões separadas. Papel global não concede acesso aos resultados.
- PRD aprovado para iniciar desenvolvimento; mudanças estruturais permitidas com justificativa e preservação dos dados e da experiência assistida.
- Retorno sobre o primeiro protótipo: direção visual bem recebida, ajuste do menu em celular e inclusão de imagem opcional por família. Experiência permanece em refinamento antes do fechamento do M0.
- Protótipo refinado aprovado pelo responsável, com imagem da família também na administração geral; autorizado prosseguimento. Fundação técnica de V2-M1 pode avançar de forma isolada, mantendo operações dependentes de políticas ainda abertas bloqueadas. O aceite do protótipo não resolve automaticamente decisões de contas, criação/suspensão de famílias ou migração de produção.
- Vários responsáveis por dependente e opção de acesso próprio do dependente.
- Em 13/11/2026: responsáveis cadastrados podem consultar resultados de dependentes mesmo sem participar do sorteio, **com autorização explícita e revogação individual por evento**. Não altera o acesso próprio do dependente nem os outros responsáveis.
- Resultados e suas comunicações somente após liberação explícita do organizador.
- Modelo híbrido aprovado: página comum autenticada e links individuais seguros para participantes e responsáveis sem conta.
- Integração automática com WhatsApp retirada do escopo, sem previsão de entrega futura. E-mail para comunicações automáticas e compartilhamento manual como alternativa assistida.
- Inclusão de S01, S02, S03, S05, S06 e S07, detalhadas na seção 5.

### Pendentes

1. **Comunicações por e-mail:** escolher provedor e remetente; validar preferências de recebimento e alternativas assistidas para quem não usa e-mail.
2. **Administração:** criação de famílias exclusiva do administrador geral já confirmada. Primeiro administrador local cadastrado pelo titular, que validou família e aceite de convite; não repetir bootstrap. Haverá vários organizadores por família/evento e delegação de convites de organizador? Como suspensão de família afeta links assistidos? Convites e gestão de organizadores pelo administrador geral já estão previstos.
3. **Participantes com conta:** completar convites/onboarding e vínculos próprios de participação. Nesta entrega local, uma conta existente guarda acesso individual somente por prova do link destinado a ela + confirmação explícita e sessão recente; não se infere identidade pelo contato ou papel. Autorizações de sugestões/presentes continuam pendentes. A política de responsável não participante foi confirmada acima.
4. **Conflito de segredo:** apenas avisar quando um dependente puder tirar o próprio responsável ou oferecer restrição para evitar esse caso?
5. **Presentes:** quem pode editar cadastro assistido? Descrição e link bastam? Quantas sugestões por pessoa?
6. **Comunicação:** orçamento e regras de frequência dos lembretes por e-mail.
7. **Prazo:** validar a política final de participação tardia. A implementação local inicial permite confirmação assistida antes do prazo e bloqueia alterações após ele; é preciso prorrogar a configuração/reabrir explicitamente, sem exceção silenciosa.
8. **Acesso por link:** homologar duração e retenção do histórico. Política local provisória: link de resultado vale 30 dias, reemissão gira a credencial e remove o vínculo com conta, revogação remove ambos. Vínculo de conta já confirmado não expira junto ao bearer, mas sempre exige sessão ativa, família ativa e concessão não revogada/substituída. Compartilhamento manual exige destinatário conferido; posse do link não comprova identidade civil.
9. **Escala:** quantidade estimada de famílias, eventos simultâneos, participantes por evento e mensagens.
10. **Interface:** manter identidade atual ou criar nova direção visual? Aprovar protótipos antes da implementação.

## 14. Registro das sugestões adicionais

| ID | Sugestão | Decisão |
|---|---|---|
| S01 | Data da troca, faixa de valor e instruções do encontro | Incluída |
| S02 | Confirmação de participação e prazo de resposta no painel | Incluída |
| S03 | Confirmação de visualização do resultado | Incluída; registrar ação de revelar com limitações de identidade explícitas |
| S04 | Evitar repetir o amigo do evento anterior | Não selecionada; fora do escopo |
| S05 | Duplicar evento reaproveitando convidados e restrições | Incluída, sem copiar resultados ou credenciais |
| S06 | Lembretes programados de aceite, acesso e data da troca | Incluída; canais a decidir |
| S07 | Modelos de restrições para casais ou moradores da mesma casa | Incluída, sempre com revisão explícita |

**Fora do escopo:** integração automática com WhatsApp (retirada por decisão do responsável), pagamentos, compra de presentes, marketplace, chat, aplicativo nativo, exposição pública de listas/resultados, promessa de uniformidade entre todas as soluções válidas e reescrita completa sem justificativa.

## 15. Definição de pronto

**Evolução local em 12/11/2026:** o responsável validou administrador, família e aceite de organizador e autorizou continuar com gerenciamento. Primeira entrega de eventos e pessoas conectadas ao banco, com cadastros sem conta, reutilização familiar, dependentes e responsáveis preparatórios. Não é aceite integral de M2: convites/acessos de participante, restrições, duplicação, sorteio, sugestões e resultados persistentes seguem pendentes. Evidências em `docs/v2/relatorio-v2-m2.md`.

**Evolução local em 13/11/2026:** gerenciamento testado e aprovado pelo responsável, com autorização para prosseguir. Restrições direcionais/recíprocas e modelos para casais/mesma casa agora estão conectados, com prévia, revisão, remoção explícita e verificação de viabilidade entre confirmados. Não há sorteio ou liberação real; regras não geram resultado nem concedem acesso de participantes/responsáveis. M2 continua parcial. Evidências na atualização de 13/11 em `docs/v2/relatorio-v2-m2.md`.

**Evolução seguinte em 13/11/2026:** autorizado preparar sorteio para teste conjunto. Implementado cálculo/persistência privado, transacional, com confirmação explícita, inscrições encerradas, pendências resolvidas, pelo menos dois confirmados e respeito às restrições. Pares não aparecem ao organizador; liberação, consulta autorizada e reset/refazer não foram implementados nesta entrega. Não foi executado sorteio no banco persistente pelo agente. Evidências em `docs/v2/relatorio-v2-m3.md`. M2/M3 continuam parciais e nenhuma política pendente de acesso foi considerada aprovada por este incremento.

**Retorno do teste em 13/11/2026:** o titular confirmou ter gerado o sorteio e pediu encerramento de inscrições junto à preparação, sem voltar a configurações distantes. Adicionado atalho com confirmação explícita e atualização da revisão no mesmo painel, sem sortear automaticamente. Redesenho da tela de restrições solicitado para etapa posterior, ainda a discutir; as regras atuais não foram alteradas.

**Prioridade seguinte em 13/11/2026:** a pedido do titular, o redesenho das restrições foi pausado para implementar liberação e consulta individual. Entregues localmente liberação explícita com `LIBERAR`, links privados por participante/destinatário, delegação independente para responsáveis inclusive não participantes, revogação/rotação, revelação consciente e “Meus resultados” por vínculo explícito com conta existente. Migração `008` aplicada preservando tabelas anteriores, inclusive o sorteio do titular; o agente não liberou, emitiu credenciais reais ou consultou seu resultado. Sem notificações externas, onboarding completo, sugestões ou reset/resorteio; M2/M3 continuam parciais. Evidências e roteiro em `docs/v2/relatorio-v2-m3-resultados.md`.

- Requisitos e decisões da etapa aprovados, código revisável e testes reproduzíveis.
- Fluxos assistidos tão funcionais quanto os de usuários com conta.
- Nenhuma regressão nas garantias de sorteio, segurança e links da versão estável.
- Migrações e contratos documentados; dependências/provedores e custos conhecidos.
- Evidências de homologação sem dados familiares reais ou segredos no repositório.
- Pendências, riscos residuais e aprovações de produção registrados explicitamente.

**Marco de sucesso:** um organizador consegue gerenciar famílias e eventos independentes, incluir pessoas com ou sem conta, sortear com segurança e liberar os resultados; usuários com conta consultam a página comum, pessoas sem conta usam links seguros e os avisos automáticos são enviados por e-mail. Cada participante ou responsável autorizado acessa somente o que lhe cabe e encontra sugestões úteis numa interface simples em qualquer tela.
