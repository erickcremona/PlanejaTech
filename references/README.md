# Retomada da fábrica

1. Leia project.json, SOLUTION_CONTEXT.md, project-state.json e business-context.json.
   `project-state.json`, o plano aprovado e as tarefas SDD são autoritativos. Trate README/handoff como resumo: confira seus hashes/links e compare fase, plano e próximo passo com `sdd-status`, `loop-status` e `project-state.json` antes de continuar. Use `product-status` para resumir próximo passo e dúvidas em linguagem comum; o painel não é fonte de autorização. O loop retorna um resumo versionado por padrão; use `--full` quando a inspeção exigir o registro integral. Se os resumos divergirem, sinalize-os como desatualizados e regenere apenas o resumo atual; preserve o histórico de execuções e IDs de tarefa.
2. Sem contexto definido, use discovery e o guia docs/inicio/primeiro-projeto.md.
3. Para desenho, valide o contexto em design. Para implementar, exija plano/aceite e precheck business.
   Antes de apresentar referências de capacidades como atuais, confira `capability-status`; após mudança de contexto, gere nova avaliação com `capability-report` e preserve a versão anterior.
4. Para manter o toolkit, use toolkit. Essa fase não libera implementação de negócio.
5. Ao alternar Codex/Claude Code/Cursor, confira handoff, arquivos e autorização atuais.
6. Para feedback da adoção, consulte `references/toolkit-feedback.jsonl`; não sobrescreva eventos antigos. Registre atritos observados sem esperar pedido do usuário. No fechamento, execute `npm run toolkit -- feedback-close`; se houver pacote, informe o caminho para revisão e envio manual à pessoa responsável pelo modelo.

Mantenha este arquivo como orientação curta de retomada. Estado vivo vem de `references/project-state.json` e `sdd-status`; execução, tentativas e revisões ficam em `qa-artifacts/loops/<ID>/state.json`. Não copie o histórico detalhado para este resumo. Se o texto de retomada divergir do plano/estado, marque-o como desatualizado e atualize somente o resumo depois de conferir o próximo passo liberado.

Novos projetos não herdam resultados, contexto, evidências ou aprovações do modelo. Integrações, persistência e autenticação só entram quando necessárias ao problema.

Após `project.json` deixar de ser modelo (`is_model=false`), avalie se o contexto e a decisão aprovada justificam instalar Playwright, Supabase, Strix, SkillUI ou Context7. Instale somente os necessários; confira fonte oficial, compatibilidade e permissões e registre adiamentos ou bloqueios. Veja `docs/inicio/adotar-projeto.md`.

Rastreabilidade: mantenha traceability-graph.json como índice dos documentos existentes; consulte graph impact antes de mudar itens registrados e graph validate após atualizar vínculos. Índice vazio não valida cobertura nem autoriza tarefas. Veja docs/inicio/grafo-rastreabilidade.md.

Preenchimento: o agente traceability-maintainer usa graph sync --dry-run/graph sync. Revise needs_review e aprovações afetadas antes de reconhecer atualizações de fontes; inferências ficam em propostas separadas.

Orientação ao usuário: consulte README.md e docs/inicio/fluxo-toolkit.md para o fluxo completo, exemplos de pedidos, decisões e limites. Atualize esses materiais junto com mudanças no funcionamento do toolkit.

Interface: quando houver seleção estruturada aprovada, consulte references/interface-profile.json e ui-status antes de retomar; leia docs/inicio/interfaces.md. Não repetir geração sobre frontend personalizado nem converter diagnóstico local em aprovação isolada.

Experiência: classifique o impacto de cada tarefa como direto, indireto, não aplicável ou desconhecido, com justificativa. Aplique o gate UX proporcional ao risco; desconhecido ou ferramenta/evidência necessária indisponível bloqueia, não aprova. Registre achados com dono, prioridade, aceite e testes; só encerre após reauditoria independente.
