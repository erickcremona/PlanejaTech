# Transformar a cópia em projeto real

## 0. Prepare o ambiente

Antes de executar os comandos abaixo, o agente segue a [etapa zero](preparar-ambiente.md), mesmo sem Node.js ou npm. Ele pede sua autorização para instalar somente as ferramentas obrigatórias e repete as verificações. A adoção não é materializada enquanto houver dependências obrigatórias pendentes.

## 1. Prepare a cópia sem decidir a arquitetura

Em uma cópia nova do modelo, registre somente nome, problema e provedor da IDE:

```bash
npm run toolkit -- adoption-start --name AgendaFacil --problem "Organizar agendamentos sem horários duplicados" --provider codex
```

Use `--dry-run` para conferir a intenção sem gravar nada. A etapa bloqueia origem canônica, links e conflitos de integridade, mas não exige pesquisa externa, suíte completa, stack ou arquitetura aprovada. Só grava `.scratch/adoption-intent.json` no checkout local: não renomeia arquivos, não instala adaptadores e não muda `is_model`. Repetir os mesmos dados não reescreve o registro; dados diferentes não sobrescrevem a intenção anterior. Use `onboarding` para ler o registro e retomar. Não inclua segredos ou dados pessoais.

A tecnologia é recomendada durante a adoção pelos especialistas e skills competentes, com base no contexto e na pesquisa. O usuário aprova a recomendação, sem precisar escolher uma linguagem ou framework. Aplicação simples é um ponto de partida, não uma decisão assinada. Na descoberta, use a avaliação contextual para propor módulos ou camadas somente se houver requisitos que os justifiquem. Explique motivo, custo e alternativa; só aplique uma decisão com aceite humano. Para sistemas existentes, mantenha o fluxo de vínculo e a arquitetura atual até uma proposta de evolução ser aprovada.

## 2. Materialize o projeto depois dos aceites

Abra uma cópia própria do modelo no Codex, Claude Code ou Cursor e informe nome e problema. Exemplo:

> O projeto se chamará MensagensCliente. Quero automatizar mensagens do WhatsApp para os atendentes. Adote esta cópia como meu projeto e continue a descoberta do negócio.

A fábrica consulta project.json. Enquanto is_model=true, pergunta somente o dado ausente. Ao receber nome e problema, ela prepara o contexto e segue [a decisão tecnológica](decisao-tecnologica.md): pesquisa alternativas, apresenta a escolha para aceite e só então mostra a simulação e aplica a adoção autorizada na mesma pasta. Após selecionar a alternativa tecnológica, registre `required_tools` com os requisitos locais identificados. O resultado de `technology-check` apresenta as pendências; o agente solicita autorização e instala conforme a fonte oficial pesquisada, revalida e só prossegue se o diagnóstico estiver pronto. Uma lista vazia só se nenhuma ferramenta adicional for indispensável para adoção. Antes de materializar, confirme as dependências do provedor escolhido e a evidência atual de `npm run verify`. Reaproveite um resultado válido da mesma cópia e ambiente em vez de repetir por rotina; se estiver ausente ou desatualizado, rode a verificação e corrija falhas antes de avançar. Quando o diagnóstico identificar requisito global obrigatório ausente ou incompatível, apresente motivo, fonte oficial e comando sugerido, e aguarde autorização explícita antes da instalação. Depois, rode novamente a checagem. Se não for possível inspecionar um comando, `verification_required` bloqueia a adoção sem presumir que a ferramenta está ausente. Plugins/MCPs externos são avaliados durante discovery pelo contexto e pesquisa; instalação só ocorre após escopo aprovado e autorização. A adoção exige evidência aprovada vinculada ao conteúdo atual. Não é necessário editar JSON ou digitar comandos manualmente. A IA segue instruções; seu comportamento completo em conversa ainda depende da sessão e das permissões do provedor.

Enquanto conduz a adoção, registre por iniciativa própria os atritos técnicos observados. Não espere o desenvolvedor pedir feedback: use `feedback-add`, com evidência técnica mínima e sem conteúdo privado, e não duplique um achado já capturado. No fechamento, execute `feedback-close` e, se houver pacote, informe o caminho e oriente o envio manual depois da revisão. [Como registrar e fechar o feedback](fluxo-toolkit.md).

O processo atualiza a identidade do toolkit e skills, sem gerar solução ou projetos de produto. A pasta raiz aberta na IDE não muda de nome. Os fatos do usuário são preservados e lacunas essenciais precisam ser respondidas antes da materialização. project.json passa a is_model=false, com adoption.status=adopted. O perfil arquitetural aceito deve coincidir com o menor perfil recomendado por `architecture-assess`; uma escolha acima ou abaixo bloqueia até corrigir os requisitos contextuais. A adoção gera references/toolkit-readiness.md e references/capability-recommendations.md e devolve status e caminhos, sem repetir o conteúdo na saída padrão. Apresente um resumo antes de qualquer trabalho do produto. O arquivo de prontidão é resumido por padrão; use `adopt-project --details` para gerar o inventário completo e incluir os relatórios na saída. O relatório de prontidão lista papéis, skills, rotas, comandos, contratos, testes disponíveis e limitações; a execução verificada é vinculada por hash ao estado do toolkit. O relatório contextual avalia plugins, skills, agents e ferramentas, registra motivos, alternativas, riscos e fontes, e permanece vinculado ao hash do contexto. Sugestões não instalam ou conectam componentes. Nas próximas sessões, a fábrica lê o contexto real e continua discovery, sem repetir o onboarding.

A impressão digital da verificação usa os bytes já conferidos na mesma operação. Não há cache entre execuções. Antes de escrever e durante a aplicação, o toolkit volta a conferir os arquivos na cópia para detectar mudanças e colisões. Os gates de adoção não mudam.

## Acompanhar o progresso

Em terminal interativo, `adoption-preflight` e `adopt-project` mostram avisos curtos no stderr. Em automações ou sessões sem terminal, use `--progress` para ativá-los; o JSON final permanece no stdout.

```bash
npm run toolkit -- adoption-preflight --provider codex --progress
```

Os avisos indicam pré-checagem, verificação, prévia, aplicação e conclusão ou recuperação, conforme a operação. Uma preparação demorada emite no máximo um aviso de espera. A simulação termina na prévia; bloqueios mostram que a etapa não avançou, sem marcar validações pendentes como aprovadas. Na conversa, o agente resume esses marcos e aponta a próxima ação sem copiar logs.

## Verificação do ambiente

O preflight indica `model_verification.status`. Com `current`, reaproveite a evidência aprovada da mesma cópia enquanto o conteúdo e o ambiente não mudarem. Com `verification_required`, execute `npm run verify` antes de materializar. Rode novamente se mudou de computador ou executor; não copie a evidência de outro ambiente como substituto da validação local.

Assim que a cópia estiver aberta, rode `npm run toolkit -- adoption-preflight`. A checagem preliminar não exige contexto, pesquisa ou decisões e não modifica arquivos. Ela verifica a proteção do modelo, agrupa conflitos de arquivos e mostra os pré-requisitos pendentes. Se o contexto já estiver no arquivo controlado, indique-o com `--context-file references/business-context.json`. Continue a descoberta enquanto resolve os bloqueios da materialização.

Se o launcher npm estiver indisponível, use `node tools/PlanejaTech.IA.Toolkit/scripts/toolkit.mjs adoption-preflight` e `node tools/PlanejaTech.IA.Toolkit/scripts/verify-model.mjs`. Os atalhos npm são opcionais. Em cópia extraída do ZIP, a verificação usa um inventário local sem Git e continua a varredura de padrões de credenciais. Use uma pasta própria e limpa: links, arquivos atípicos e entradas acima dos limites bloqueiam a varredura, sem ler fora da cópia. Pastas de anexos do Codex e de credenciais AWS/SSH bloqueiam a verificação pelo caminho, sem abrir seu conteúdo. A evidência de verificação vinculada ao conteúdo aprovado continua obrigatória.

`dependencies` verifica a versão do Node.js, npm, `curl`, Git quando a cópia contém `.git` e as CLIs/flags usadas pelo dispatcher de revisão independente. CLI ausente limita o dispatcher, mas não invalida a sessão nativa Codex/Claude; o relatório sugere a instalação como opcional. A autenticação não é verificada. Cursor usa a sessão nativa e não requer CLI/revisor automatizado. Plugins externos e servidores MCP não são requisitos universais; avalie-os apenas quando um plano aprovado exigir essas capacidades. O diagnóstico não instala ferramentas. A adoção bloqueia dependências centrais obrigatórias ausentes/incompatíveis e itens cuja inspeção não pôde ser concluída.

Tanto `dependencies` quanto `adoption-preflight` mostram `research_route` separadamente do estado das ferramentas. Um proxy configurado sem política de destinos públicos verificável gera `blocked` / `research_proxy_unverified` e aparece nas pendências de materialização da pré-checagem. Continue normalmente a descoberta (`discovery_allowed: true`); organize a coleta em um executor autorizado com DNS e HTTPS direto ou uma rota de pesquisa verificável. Não desative proxy, TLS ou outras proteções, nem trate pesquisas preliminares da sessão como recibos oficiais. Sem proxy relevante detectado, a rota fica `not_checked`: apenas `research-collect` e a revalidação podem produzir as evidências exigidas.

Para produtos que processam dados não confiáveis em subprocessos no Windows, a adoção inclui também [o fluxo de isolamento Windows](isolamento-windows.md). A referência orienta discovery, desenho de segurança, probes reais, gates e revisão independente. Ela não instala nem declara pronto um executor AppContainer; o plano deve justificar aplicabilidade e prever implementação compatível com a stack aprovada. Um perfil indisponível ou sem evidência de rede suficiente continua bloqueado.

## Verificar plugins e ferramentas após a adoção

Avalie plugins, skills, agents e ferramentas no próprio levantamento de domínio antes de criar/adotar. Inclua candidatos pertinentes e também uma justificativa quando nenhuma opção for indicada. Recomendações externas de instalar/avaliar precisam de fonte oficial pesquisada e comprovada. Após o aceite, instale somente os itens justificados pelo escopo aprovado; confira suporte ao sistema operacional, permissões, rede e credenciais. Registre o motivo para instalar, adiar ou rejeitar. Se um bloqueio de ambiente impedir uma instalação autorizada, informe sem simular sucesso.

Quando o contexto indicar interface ou jornadas de usuário, avalie o plugin Product Design como candidato opcional e confirme disponibilidade na superfície realmente selecionada. Não trate compatibilidade de ChatGPT/Codex como suporte à CLI, Claude Code ou Cursor. Se indisponível, registre o limite e mantenha as responsabilidades e gates UX internos. Não conecte nem instale o plugin automaticamente; para produto sem interação humana, justifique não aplicabilidade.

## Utilitários usados pela fábrica

O CTO pode preparar um arquivo temporário ignorado, como .scratch/contexto-inicial.json, contendo apenas os fatos fornecidos. A decisão em .scratch/decisao-tecnologica.json deve estar pesquisada, vinculada ao contexto e aprovada conforme o guia. O contexto deve estar completo e estruturado; texto parcial inicia apenas descoberta. Prepare também .scratch/pesquisa.json conforme [especialista-dominio.md](especialista-dominio.md). Pesquisa indisponível bloqueia a materialização. Se a fonte não puder ser revalidada, procure uma publicação oficial equivalente e, se houver, versionada; registre e valide essa substituição antes de materializar, sem dispensar a confirmação. Não incluir segredos, tokens ou dados pessoais reais.

```powershell
npm run toolkit -- onboarding --name MensagensCliente --context-file .scratch/contexto-inicial.json
npm run toolkit -- adopt-project --name MensagensCliente --context-file .scratch/contexto-inicial.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/decisao-tecnologica.json --architecture-file .scratch/arquitetura.json --dry-run
npm run toolkit -- adopt-project --name MensagensCliente --context-file .scratch/contexto-inicial.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/decisao-tecnologica.json --architecture-file .scratch/arquitetura.json
```

Use --provider cursor para Cursor isolado ou --provider all para as três ferramentas; sem override, a seleção de project.json é preservada.

Após renomear o toolkit, continue usando npm run toolkit, que já terá o caminho novo. Feche/reabra o workspace na IDE se necessário. Execute npm test e npm run check para o toolkit; valide o produto conforme a estratégia e as ferramentas definidas no plano aprovado.

## Proteções

O repositório-modelo canônico permanece modelo. Se um remoto da cópia apontar para ele, a adoção é bloqueada: use uma cópia sem Git ou um repositório próprio criado a partir do template. Não há remoção/troca automática de origin. .git, arquivos pessoais, credenciais e configurações locais não são alterados.

Arquivos do modelo precisam corresponder ao baseline versionado. Alterações próprias ou colisões bloqueiam antes de aplicar; o CTO resolve o escopo com o desenvolvedor em vez de sobrescrever. A simulação não escreve. A stack é preservada da decisão aprovada. Uma nova adoção não sobrescreve um projeto já real.

A adoção preserva os gates de escopo e plano funcional. Ao mudar `is_model` para `false`, o toolkit é materializado com o nome do novo projeto; seus comandos, auditoria, restauração de adaptadores, regra Cursor e manifesto de instalação usam os caminhos e a identidade desse projeto. O funcionamento posterior não depende de uma pasta chamada `PlanejaTech` nem de arquivos de adaptadores da cópia do modelo. A skill de domínio e sua pesquisa são geradas, mas a conclusão exige revisão e otimização global com coherence-run/coherence-check. Isso não concede autorização para implementar, push ou deploy.

O toolkit materializado também inclui o fallback de subprocessos que redireciona a saída para arquivos temporários quando o host bloqueia pipes com `EPERM`, o teste correspondente e o preflight de symlink/junction. O fallback trata apenas a limitação de pipes; não contorna restrições de segurança nem transforma validação incompleta em aprovação. Se o host não criar symlink de arquivo, a validação registra `symlink_unavailable` e permanece bloqueada até executar a prova real no Windows CI (`verify-windows-symlinks`) ou em outro host compatível. O teste local simulado é cobertura adicional, não substitui essa prova. Esses arquivos e instruções são transportados pelo manifesto de adoção.

Os arquivos de autoria e avisos de licença permanecem no projeto para preservar créditos e obrigações de distribuição. Essa proveniência não é uma dependência de execução.

O produto adotado recebe a skill `planejatech-seguranca` e o agente existente `security-reviewer` conforme os providers selecionados. O CTO os aciona em decisões de segurança e revisões de código que alterem esses controles. A skill usa referências OWASP conforme tipo de produto e risco; Top 10 é lente de conscientização para web, e ASVS só é aplicado com requisitos/versão definidos. A presença dos arquivos não instala scanners nem comprova revisão, teste de segurança ou certificação do produto.

## Recuperação

Antes de substituir os arquivos, a operação guarda snapshots somente dos arquivos controlados, os novos arquivos e journal em .scratch/adoptions/adopt-.... Não copia .git ou credenciais. Essa pasta continua ignorada pelo Git e deve permanecer local, pois pode conter o contexto de negócio informado.

Falha durante aplicação tenta restaurar automaticamente; interrupção de processo pode exigir recuperação explícita. Use o recover.mjs independente indicado no resultado, que continua disponível mesmo se o caminho antigo do toolkit tiver sido removido:

```powershell
node .scratch/adoptions/adopt-ID/recover.mjs --dry-run
node .scratch/adoptions/adopt-ID/recover.mjs
```

Também existe restore-adoption --journal PATH no toolkit. A restauração verifica snapshots/hashes e recusa descartar arquivos modificados depois da adoção. Não promete atomicidade total do sistema de arquivos. Arquivos pessoais fora da operação são preservados. Não execute duas adoções/recuperações simultaneamente na mesma pasta.


## Apresentação após adoção

README.md, SOLUTION_CONTEXT.md, references/README.md e o README da fábrica passam a priorizar o produto, seus fatos e próximos passos. As entradas dos provedores continuam o produto em desenvolvimento, sem onboarding condicional como instrução principal. Manuais gerais continuam disponíveis como consulta secundária. O estado inicial é identificado como ponto de partida; atualize os resumos conforme a evolução e consulte project-state.json para a fase atual. A base técnica não é apresentada como funcionalidade de negócio concluída. Atualizações não sobrescrevem silenciosamente documentação personalizada de projetos já existentes.


Sistema legado externo: quando o usuário informar que o produto já existe, siga [sistemas existentes](sistemas-existentes.md). Solicite o local acessível se faltar, registre o vínculo externo e mantenha o fonte na origem e os registros na gestão separada. Não use adoção do modelo sobre esse sistema.


Consulte [arquitetura contextual](arquitetura-contextual.md) para escolher o menor perfil adequado, registrar decisão/aceite e reavaliar evolução. Criação/adoção exigem `--architecture-file PATH`; planos SDD de produtos com arquitetura gerenciada exigem `architecture_sha256`. Migrações dependem de aprovação, fases, compatibilidade, recuperação e entrega validada antes de distribuição.
