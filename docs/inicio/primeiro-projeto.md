# Do problema à primeira entrega

Antes da adoção, o agente prepara e verifica seu computador seguindo a [etapa zero](preparar-ambiente.md). Você só precisa autorizar as instalações necessárias quando forem explicadas; não precisa executar comandos manualmente.

Você não precisa conhecer os comandos do toolkit, editar JSON nem invocar cada especialista. Abra a pasta do projeto na sua ferramenta de IA e conduza o trabalho pela conversa.

## 1. Diga o nome e o problema

Para uma nova aplicação, comece em uma cópia própria do modelo. Abra a raiz no Codex, Claude Code ou Cursor, com Node.js 24.14.0 ou superior e `curl` disponíveis. Envie, por exemplo:

> Meu projeto se chamará AgendaFacil. Quero organizar agendamentos e evitar horários duplicados. Entenda o problema, os usuários e as restrições, pesquise alternativas e apresente um plano. Não implemente antes dos aceites necessários.

O agente registra a intenção com o nome, o problema e o provedor; verifica dependências e aproveita o que já foi informado. Na retomada, o toolkit usa o provedor registrado, sem exigir que você escolha novamente. Se houver bloqueio de ambiente, ele deve explicar o limite e o que ainda pode fazer sem instalar nada por conta própria. **Resultado:** intenção e próximo passo, ainda sem alterar a identidade do modelo ou implementar funcionalidades.

Já tem uma aplicação? Peça [vínculo com o sistema existente](sistemas-existentes.md), sem adotar o modelo sobre o código legado. Se esta pasta já é um produto adotado, pule o onboarding e peça a retomada.

## 2. Revise as propostas antes de aprovar

O agente esclarece o contexto, pesquisa fontes, recomenda a tecnologia e arquitetura mais simples adequadas ao problema e propõe capacidades opcionais somente quando justificadas. Você revisa as decisões técnicas e autoriza a adoção da própria cópia; nenhuma stack é instalada como padrão. Depois da adoção, o agente prepara especificação, desenho e plano por fases com critérios de aceite e testes. Para produto com interface, há proposta visual e aceite correspondente.

**Resultado:** documentos e decisões identificáveis, plano SDD v2 validado antes do aceite. A IA prepara os registros e os vínculos; não pode simular sua aprovação. O aceite técnico não substitui o de negócio.

[Escolha de tecnologia](decisao-tecnologica.md) · [Adoção guiada](adotar-projeto.md) · [Especialista de domínio](especialista-dominio.md) · [Arquitetura contextual](arquitetura-contextual.md) · [Interface e UX](interfaces.md) · [Plano SDD v2](sdd.md)

## 3. Peça uma tarefa de cada vez e retome pelo estado

> Implemente a próxima tarefa liberada do plano aprovado, execute as validações e as revisões aplicáveis e informe o que passou, o que ficou bloqueado e qual é o próximo passo.

O agente trabalha na sessão nativa, consulta `product-status`, registra o candidato, vincula evidências à versão avaliada e só fecha a tarefa se os gates aplicáveis passarem. Não confunda teste local com entrega aprovada, nem entrega técnica com liberação de produção.

Para continuar amanhã ou com outro provedor, peça:

> Retome este projeto pelos registros existentes. Confira a tarefa atual, as evidências e os bloqueios, sem repetir validações ainda válidas ou solicitar novamente decisões já registradas.

**Resultado:** fase e task identificadas, checkpoint quando realmente concluída, próximo passo definido, sem reiniciar o onboarding.

[Loop e validação](loop-engenharia.md) · [Retomada](../../references/README.md) · [Publicação e prontidão](publicacao.md).

## 4. Chegue à publicação e operação

Quando houver contexto suficiente, antes de aprovar o plano, peça:

> Além de desenvolver, quero entender como vou usar e distribuir o produto. Recomende o caminho mais simples, o que preciso ter, quanto pode custar e o que consigo testar antes de liberar para os usuários finais.

O CTO e o agente de publicação analisam o formato do produto e a estratégia de entrega. Um desktop local não exige necessariamente servidor; uma aplicação web pode precisar de hospedagem, e um app mobile pode exigir requisitos da loja. O agente prepara uma proposta e explica as alternativas. Não contrate recursos nem forneça senhas no chat. [Planejamento de entrega](planejamento-entrega.md).

Depois de as tarefas estarem concluídas e as evidências válidas, peça:

> Prepare a versão de teste, mostre o que já foi comprovado e o que falta. Depois de validar comigo, prepare a publicação do mesmo artefato no destino escolhido e um plano de atualização e recuperação.

Há três momentos distintos: **versão pronta para testar**, **versão homologada** (funcionou no ambiente de teste identificado) e **produção observada** (publicada e verificada no destino). Uma cópia do arquivo não prova que uma aplicação funcionou. O agente orienta e executa apenas ações autorizadas e suportadas, registra provas da versão e não reutiliza automaticamente o aceite de homologação para produção. Se o destino exigir uma ação sua, explica em passos curtos o que fazer e por quê.

Para acompanhar a jornada toda em qualquer momento:

> Onde paramos? Qual é o próximo passo, o que falta e o que depende de mim? Não repita trabalho já validado.

[Da solução à distribuição](publicacao.md) · [Capacidades e limites](confiabilidade.md).

## Referência técnica para quem opera a CLI

O agente pode chamar os comandos abaixo em sua sessão. São referências, não passos manuais obrigatórios para o usuário. A raiz deve ser a cópia/gestão correta; siga os guias correspondentes para preparar os arquivos e aceites.

| Quando | Comando |
| --- | --- |
| Diagnóstico de entrada | `npm run toolkit -- doctor --quick` |
| Intenção em cópia nova | `npm run toolkit -- adoption-start --name AgendaFacil --problem "Evitar horários duplicados" --provider codex` |
| Pré-checagem da adoção | `npm run toolkit -- adoption-preflight` |
| Contexto em descoberta | `npm run toolkit -- precheck --phase discovery` |
| Plano candidato, antes do aceite | `npm run toolkit -- sdd-plan-check --plan-file PATH` |
| Após o aceite de negócio | `npm run toolkit -- sdd-plan --dry-run` |
| Consultar próxima ação da jornada | `npm run toolkit -- product-status` |
| Consultar próxima tarefa e checkpoints | `npm run toolkit -- sdd-status` |
| Antecipar entrega (quando a estratégia estiver em preparação) | `npm run toolkit -- release-preflight` |
| Consultar uma versão e seu ambiente | `npm run toolkit -- product-status --id ID --stage staging` |

O `doctor --quick --provider cursor` (troque `cursor` pela ferramenta em uso) confere os arquivos do provedor escolhido. Sem a opção, usa a intenção já registrada ou a configuração da pasta; não verifica acesso à rede, autenticação nem janela gráfica. Em projetos existentes, preserve a seleção `--project ID` e a raiz de gestão indicada pelo painel, mesmo quando mudar de pasta.

O preflight e os testes não autenticam aprovações nem validam automaticamente uma sessão de IA ou seu isolamento. Consulte [capacidades e confiabilidade](confiabilidade.md#matriz-de-capacidades). Use o [guia SDD](sdd.md) para materializar e executar o plano aprovado; planos v1 são legados e exigem migração explícita.
