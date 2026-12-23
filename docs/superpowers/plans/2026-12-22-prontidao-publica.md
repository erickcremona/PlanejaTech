# Prontidão pública — plano de correções e validação

**Goal:** fechar regressões confirmadas na auditoria e preparar documentação visual clara, sem reduzir segurança. **Architecture:** manter núcleo JS/Node, contratos e provas de versão; desenvolver pequenos conjuntos independentes com testes negativos. **Spec:** [design](../specs/2026-12-22-prontidao-publica-design.md).

## Escopo e verificações

- A01–A03: `paths`, `secret-patterns`, `dispatcher`, `domain-research`, `providers`, testes de despacho/pesquisa/fallback. Verificar token artificial no pacote, política de destino, erro pós-start. Sem modelo externo.
- A04, A07, M07–M08: `product-status`, `environment-readiness`, `secret-scan`, CLI, verificação e adoção. Confirmar dois projetos, ZIP sem `.git`, inventário seguro, provedor explícito e rede não provada.
- A05–A06, M01–M02: `sdd-workflow`, `sdd-completion`, `task-loop`, `engineering-loop` e testes. Verificar oráculo ausente, gestor duplicado e escrita concorrente, criação parcial e execução de validação prevista para docs.
- A08, A10, M04–M06: `isolated-validation`, `host-dependencies`, `process-fallback`, testes. Cada arquivo original observado e preservado, rejeitar troca de oráculo, runtime 24.14.0 mínimo testável, SDK resolvido com segurança, limites informados, erro depois do início não vira nova tentativa.
- A09, M03, M09: `release-workflow`, `release-preflight`, CLI e documentação. Reconciliar recibo imutável antes e depois da cópia, hash bruto inclusive BOM, vínculo de aceite, orientação ao registro específico sem eco de conteúdo sensível.
- README, documentação de suporte e atualização, avisos de licença já existentes, arquivo de contribuição e política de segurança, diagramas autocontidos. Não distribuir anexos de conversa. Apresentar a prévia ao responsável e manter aprovação visual pendente até decisão explícita.

## Gates de execução

1. Reproduzir falha em fixture descartável, observar RED, implementar menor ajuste, observar GREEN; manter provas anteriores e revisar alterações em conjunto.
2. Atualizar manifesto dos arquivos controlados, guias, mínimo de runtime e baseline somente após conferir os diffs. Testar `npm test`, `npm run check`, `npm run verify`, tutorial Atendimento e adoção completa sem Git. Verificar ausência de dados reais/locais, links e referência visual.
3. Revisar em separado segurança, concorrência, autorização, retomada, invariantes de estado e cenário de substituição de artefato antes de consolidar.
4. Exigir CI geral e .NET real em Linux/Windows no HEAD exato antes de integrar quando autorizado. Nenhuma afirmação de suporte a todo host ou provedor; autenticação, execução de IA real, isolamento SO e teste de pessoas permanecem provas separadas. Não promover release pública automaticamente.
