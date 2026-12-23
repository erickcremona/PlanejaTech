# IntegraTech.IA.Toolkit

Núcleo comum para Codex, Claude Code e Cursor. [Uso no Cursor](../../docs/inicio/cursor.md). Requer Node.js >=24.14.0 para operar o toolkit. Runtimes e SDKs do produto seguem a tecnologia aprovada e o plano do produto. A implementação ocorre na sessão nativa; o dispatcher automatiza exclusivamente revisões independentes.

[Orientação ao usuário e fluxo completo](../../docs/inicio/fluxo-toolkit.md). Este manual detalha a operação direta; o README principal apresenta o uso pela conversa. Mudanças de comportamento devem atualizar ambos, os guias afetados e o mapa mental quando o fluxo mudar.

## Uso a partir da raiz

Adoção na cópia atual: `onboarding` identifica somente os dados ausentes; execute `npm run toolkit -- dependencies --provider <codex|claude|cursor|both|all>` e `npm run verify` antes de aplicar. A verificação de dependências não instala ferramentas: itens ausentes/incompatíveis geram solicitação com motivo, fonte oficial e comando sugerido para autorização humana. Itens não verificáveis bloqueiam adoção até nova inspeção. Falhas devem ser corrigidas no modelo e a verificação repetida; a adoção exige evidência aprovada para o conteúdo atual. `adopt-project --name Nome --context-file PATH --technology-file DECISAO --architecture-file ARQUITETURA --dry-run` simula e o mesmo comando sem --dry-run aplica a identidade e o contexto, preservando a pasta raiz e o Git. O levantamento precisa avaliar plugins, skills, agents e ferramentas usando contexto e fontes consultadas. O resultado inclui o readiness report e o relatório `capability-recommendations.md` para apresentação antes do trabalho do produto. Sugestões não instalam componentes. Consulte [adoção guiada](../../docs/inicio/adotar-projeto.md). A operação exige baseline sem conflitos e bloqueia remotos canônicos. `restore-adoption --journal PATH` ou o recover.mjs do backup permite recuperação protegida por hashes.

Ao manter o modelo, qualquer mudança em arquivo controlado exige revisar a mudança e atualizar o baseline antes de publicar: `node tools/IntegraTech.IA.Toolkit/scripts/update-template-baseline.mjs --write`. Sem --write, o comando apenas verifica. Nunca execute essa atualização no onboarding para contornar conflitos. O baseline detecta customizações acidentais; não é uma assinatura criptográfica de autoria. Projetos reais não podem ser adotados novamente por inferência.

Para iniciar outro produto, use `create-project --name MeuProjeto --target DESTINO --context-file CONTEXTO --preparation-file PESQUISA --technology-file DECISAO --architecture-file ARQUITETURA --provider all`. Contexto completo, consultas externas, avaliação de plugins/skills/agents/ferramentas e decisões aprovadas são obrigatórios. A criação verifica dependências centrais para o provedor solicitado antes de materializar; use `--dry-run` para ver o relatório de dependências, o relatório de recomendações e a lista de arquivos. CLIs de Codex/Claude são capacidades opcionais do dispatcher de revisão; sem elas, a sessão nativa continua disponível. A criação materializa o toolkit, os registros do produto, as decisões e os adaptadores selecionados; não gera código ou estrutura de produto nem instala recomendações. O plano aprovado define a implementação conforme o contexto e as capacidades disponíveis. Siga [especialista de domínio](../../docs/inicio/especialista-dominio.md) para pesquisa e consulta por funcionalidade. Sem acesso às fontes necessárias, bloqueie e retome depois; não há fallback offline.

O executor dos perfis acompanha o sistema operacional da sessão de desenvolvimento e registra execução controlada no host, sem alegar isolamento do usuário ou da rede. O coletor de pesquisa funciona em Windows e Linux com DNS do Node.js e `curl`; conexão direta fixa os IPs públicos validados sem perder TLS/SNI. Usa `HTTPS_PROXY`/`https_proxy` ou `ALL_PROXY`/`all_proxy` quando configurados. URLs de proxy com credenciais embutidas são rejeitadas para não expor segredos. A revalidação compara URL final e SHA-256; fontes alteradas precisam de publicação oficial equivalente, achados revisados e nova coleta.

O instalador abaixo é destinado à instalação e manutenção da fábrica; não gera a solução completa do produto. Para o negócio, siga [o guia de início](../../docs/inicio/primeiro-projeto.md) e a tecnologia aprovada no contexto do produto.
```powershell
npm run toolkit -- dependencies --provider both
npm test
npm run check
npm run toolkit -- precheck --phase toolkit
npm run toolkit -- precheck --phase business
npm run toolkit -- providers
npm run toolkit -- route --category application
npm run toolkit -- install --provider both --dry-run
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs loop-start --task delegation.json --phase toolkit --provider codex
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs loop-status --id TASK_RUN_ID
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs loop-advance --id TASK_RUN_ID --revision 1 --event gate_checked
```

`dependencies` verifica Node.js, npm, `curl`, Git quando aplicável e as CLIs/flags usadas pelo dispatcher de revisão independente. A ausência de CLI é uma limitação opcional: a sessão nativa do provedor continua utilizável, mas as revisões automatizadas pelo dispatcher ficam indisponíveis até a instalação. A autenticação é declarada `not_checked`; plugins externos/MCPs não são requisitos universais e só entram quando exigidos por plano de produto aprovado. Cursor exige confirmação manual porque o toolkit usa a sessão nativa do editor.

Fases: toolkit (manutenção técnica), discovery (contexto incompleto permitido), design (contexto válido) e business (contexto/plano/aceite vinculados por hashes). Os comandos de instalação/validação aceitam cursor ou all; a adoção também aceita --provider para selecionar os adaptadores explicitamente. Sem seleção explícita, validate usa a última seleção do manifesto local ou project.provider. O precheck retorna código 2 enquanto os requisitos da fase estiverem pendentes. `ready` permite a fase; não autoriza ações externas. A validação não autentica o aprovador. Os arquivos .yaml usam sintaxe JSON, subconjunto válido de YAML, para não exigir parser adicional.

O loop assistido registra candidatos, validação isolada e pareceres vinculados ao mesmo digest. Seus comandos retornam `task-run-summary` compacto por padrão; `--full` exibe o registro integral. `run-state` mostra categorias sanitizadas para falhas de revisão e a validação Node conserva diagnósticos limitados por hash/código allowlisted, nunca texto bruto ou stack traces. Use `loop-candidate`, `loop-validate`, `loop-review` e `loop-handoff` após os gates. `loop-status` recalcula delivery_valid; alterações invalidam evidências. Há limites persistidos de tentativas, correções e tempo. Isolamento indisponível e revisão interrompida sem término dos descendentes comprovado bloqueiam, sem fallback no host ou replay. Implementação automática permanece desabilitada. [Procedimento e limites](../../docs/inicio/loop-engenharia.md).

`sdd-status` deriva a fase atual e a liberação de implementação do plano aprovado e dos checkpoints, sem alterar o histórico em `project-state.json`. Use `capability-status` para conferir se o relatório de recomendações ainda corresponde ao contexto; após nova pesquisa, `capability-report --repo PATH --preparation-file PATH` arquiva a versão anterior e publica a atual. Erros operacionais informam comando, código e recuperação sem imprimir conteúdo privado.

## Instalação e manutenção

```powershell
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs install --provider both
# Em outro destino, o núcleo também é copiado:
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs install --provider claude --target C:\MeuDestino --dry-run
```

O instalador gera agentes e skills a partir do núcleo. Codex: AGENTS.md, .agents/skills e .codex/agents. Claude Code: CLAUDE.md, .claude/skills e .claude/agents. Cursor: AGENTS.md, .cursor/rules, .cursor/skills e .cursor/agents. both permanece Codex+Claude; all inclui as três ferramentas. Não cria repositório Git e não instala nem autentica os provedores. Não instala a solução de produto em outro destino.

No início do uso, `npm run toolkit -- doctor --quick` verifica Node.js, curl e os agentes/skills do provedor selecionado. Se faltar adaptador, o diagnóstico mostra preview e comando de recuperação; `install` restaura somente arquivos esperados e recusa sobrescrever personalizações. Se faltar um agente mas a skill canônica existir, o CTO pode executar diretamente e continuar discovery/trabalho independente. `doctor` completo também verifica as CLIs, sem comprovar autenticação; Cursor opera pela sessão nativa.

Arquivo existente diferente sem ownership comprovado causa conflito antes das escritas. Atualizações só substituem arquivos ainda iguais ao hash da instalação anterior. Alterações manuais são preservadas. Links/junctions no caminho são rejeitados. Edição do núcleo requer regenerar os adaptadores; `validate` detecta deriva. Não execute instaladores simultâneos no mesmo destino.

## Revisão independente

Preencha uma cópia de `fabrica/templates/delegation.json`. Crie um JSON array com os caminhos textuais necessários, incluindo código, aceite e evidências sanitizadas. Use arquivos selecionados, sem segredos ou configurações locais.

```powershell
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs dispatch --provider codex --task minha-delegacao.json --files meus-arquivos.json --phase toolkit
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs dispatch --provider claude --task minha-delegacao.json --files meus-arquivos.json --phase toolkit
node tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs resume --file CAMINHO_DO_HANDOFF
```

O pacote possui limite de 80 arquivos, 256 KiB por arquivo e 1 MiB total. Arquivos ocultos, binários, configuração sensível e padrões de segredo são bloqueados. A triagem automática é uma barreira adicional, não garantia de detectar todo dado sensível; o CTO seleciona e sanitiza os arquivos.

Codex recebe execução read-only, sem aprovação para ampliar permissões e com capacidades externas desativadas nos argumentos. Claude recebe pacote no prompt, ferramentas desativadas, modo bare e MCP desativado. Não se permite shell arbitrário configurado pelo usuário no dispatcher. Cada provedor precisa disponibilizar as flags verificadas no preflight. No Windows, use o executável nativo, não um shim .cmd.

Revisor não executa testes: avalia os arquivos e resultados fornecidos. Ausência de evidência deve produzir blocked. O dispatcher valida o contrato, identidade da tarefa e tipo do parecer antes de salvar review.json/handoff.json em qa-artifacts/agents. `status=completed` significa processo e contrato concluídos; o aceite depende de `verdict`, riscos e gates.

`providers` verifica executável e flags de Codex/Claude, não autenticação nem disponibilidade de modelo. Para Cursor informa suporte de editor e automação unsupported; não inicia CLI/SDK Cursor. Provedor ausente/incompatível, erro, timeout e JSON inválido bloqueiam a rodada; não há fallback silencioso. Testes com processo simulado não comprovam acesso real ao provedor.

## Contratos e retomada

Contratos delegation/return/review são adaptados da referência. Handoff registra provedor, objetivo, fase, arquivos, validações, evidências, pendências, gate e próximo passo. Para implementação nativa, o CTO preenche esse mesmo contrato manualmente ao trocar de provedor. `resume` valida e exibe; não executa ações.

O validador implementa somente as keywords usadas nos contratos versionados e rejeita keywords novas não suportadas. Não é um motor completo de JSON Schema. Retornos completed exigem testes/evidências e ausência de pendências.

`npm run check` também verifica se todos os esquemas de contrato suportados usam somente keywords implementadas. `toolkit help` lista dinamicamente os tipos de contrato, ações e rotas disponíveis.

## Grafo de rastreabilidade

Use `graph validate [--repo PATH] [--file RELATIVE]` e `graph impact --id ID [--repo PATH] [--file RELATIVE]`. O arquivo padrão é references/traceability-graph.json. [Formato e limites](../../docs/inicio/grafo-rastreabilidade.md). Consultas somente leitura; JSON Pointer e SHA-256 opcionais relacionam arquivos existentes sem duplicar seus conteúdos. Grafo inválido/vazio retorna código 2. Isso não substitui especialista, plano, aceites, task-loop, testes ou revisão global.

Preenchimento automático: `graph sync --dry-run` inspeciona e `graph sync` aplica inclusões explícitas; fontes alteradas retornam needs_review até reconhecimento com --accept-changes. O agente traceability-maintainer (rota traceability) preserva vínculos manuais e separa sugestões. Precheck/loop-start/loop-advance/specialist-status/coherence-run expõem a sincronização em traceability, sem mudar os gates existentes.


## Interfaces contextuais

Use ui-capabilities, ui-prepare --dry-run/ui-prepare e ui-status em projeto real com seleção estruturada aprovada. create/adopt preparam a especialização sem frontend quando a UI foi declarada. ui-generate --dry-run/ui-generate exige gates de negócio e preserva customizações. Somente React/Vite possui gerador neste incremento; Next/Vue/Angular/Blazor/MAUI têm orientação específica. ui-recover reconcilia preparação interrompida após comprovar escritor encerrado.

ui-validate bloqueia a execução isolada não disponível; ui-validate --local executa diagnóstico explícito de build/browser com dependências já preparadas. Esse relatório nunca promove delivery_valid. UI exige revisão UX adicional e evidências isoladas específicas no loop; verificações genéricas do toolkit não bastam. [Guia completo](../../docs/inicio/interfaces.md).


## Autoria da ferramenta

Criado por **[Erick Cremona](https://www.linkedin.com/in/erick-cremona-6983a1383/)**. Consulte [AUTHORS.md](../../AUTHORS.md) para distinguir a autoria da ferramenta da autoria de cada produto.


Execução SDD: em produtos novos, use especificação funcional e desenho técnico vinculados ao contexto, plano business v2 com tarefas/dependências antes do aceite e os comandos sdd-plan, sdd-task, sdd-complete e sdd-status após aprovação. Consulte [docs/inicio/sdd.md](../../docs/inicio/sdd.md). Planos v1 são legados e não equivalem a esse fluxo; não migrar ou aprovar automaticamente.


Sistemas externos: attach-project --id ID --source PATH [--name NOME] [--provider all] [--dry-run] registra gestão privada sem escrever no fonte. attached-projects lista vínculos; project-status --project ID mostra as duas raízes. Use --project ID nos comandos de contexto/especialista/SDD/loop/grafo/coerência/interface/dispatch. Veja [sistemas existentes](../../docs/inicio/sistemas-existentes.md).


Código e segurança são revisados em paralelo sobre o mesmo candidato, aguardando ambos os resultados; UX continua depois da aprovação dos dois. Análises independentes somente de leitura podem ser delegadas pelo CTO na sessão nativa, até duas por produto, com entradas fixadas e consolidação. Não há executor automático dessas análises. Implementação permanece sequencial. Recomendações devem explicar fundamentos, alternativas, custos e limites, inclusive quando for melhor simplificar, adiar ou não implementar.


Jornada guiada: product-status [--id ID] [--stage staging|production] consulta andamento e próxima ação, somente leitura; release-preflight [--plan-file PATH] antecipa decisões de entrega/operação por contexto, sem novo gate ou acesso à rede. Ambos aceitam --project ID. Publicação: release-init --id ID prepara rascunho; release-check --id ID --stage staging|production informa critérios atendidos/obrigatórios e bloqueios. release-deploy --id ID --dry-run mostra distribuição local; execução real exige --approval-file PATH e gates válidos. Aceita --project ID. Não inicia aplicação nem automatiza cloud/lojas. release-validate --id ID --stage staging|production --evidence-file PATH registra prova pós-distribuição vinculada à versão; produção exige homologação vinculada ao mesmo artefato. Veja [publicação](../../docs/inicio/publicacao.md).


Design gráfico: rota graphic-design/visual-assets/motion-design aciona graphic-designer e a skill integratech-design-grafico para imagens e animações conforme as ferramentas disponíveis. Veja [guia de design gráfico](../../docs/inicio/design-grafico.md).

Engenharia enxuta: durante implementação/refatoração, o CTO carrega a skill `ponytail` junto ao especialista para favorecer a menor solução completa que cumpra o plano. Ela não remove escopo, critérios, testes, segurança ou gates; hooks/plugins upstream não são instalados. Consulte [skill](fabrica/skills/ponytail/SKILL.md) e [licença/proveniência](../../THIRD-PARTY-NOTICES.md).


Consulte [arquitetura contextual](../../docs/inicio/arquitetura-contextual.md) para escolher o menor perfil adequado, registrar decisão/aceite e reavaliar evolução. Criação/adoção exigem `--architecture-file PATH`; planos SDD de produtos com arquitetura gerenciada exigem `architecture_sha256`. Migrações dependem de aprovação, fases, compatibilidade, recuperação e entrega validada antes de distribuição.


O system design é avaliado pelos riscos registrados na especificação; quando necessário, seu registro integrado cobre componentes, dados, integrações, falhas, segurança, observabilidade, validação e pontos de UX e fica coberto pelo aceite do plano. Consulte [system design](../../docs/inicio/system-design.md).

Pesquisa HTTPS, preparação do especialista, criação/adoção e atualização de recomendações aguardam as operações assíncronas de DNS e rede antes de validar evidências ou gravar. A verificação do modelo mantém TAP isolado por execução e invalida a evidência se o toolkit mudar durante a suíte.

Se uma distribuição local for interrompida, use `release-reconcile --id ID --receipt-file PATH --dry-run` para conferir o recibo e o destino sem redistribuir. Após prova sanitizada e confirmação do encerramento da tentativa, `--evidence-file PATH` registra resolução imutável. Resultado incerto ou lock ativo continua bloqueado; não edite recibos nem reinicie a distribuição para corrigir o estado.
