# Catálogo online — plano de implementação candidato
**Objetivo:** seleção dinâmica de modelos com configuração de chave por provedor e avisos de ciclo de vida.
**Arquitetura:** Node + SQLite + React existente. Separar consulta de metadados da geração simulada, manter o cofre DPAPI existente e exigir autorização de composição real. Sem mudanças no SDD ativo.
**Especificação:** design.md.
## Etapas
- [ ] Contratos de consulta GET paginada: testes de múltiplas páginas, ausência, rejeição de cursor repetido, respostas malformadas, erro autenticado, limites de bytes/tempo e isolamento de cabeçalho. Normalizar somente campos necessários, sem eco de segredo.
- [ ] Ciclo de vida: validar campos de OpenAI/Anthropic e cruzar a tabela oficial Gemini por ID exato; desconhecido em caso de falha do documento.
- [ ] Persistência separada: migração 12, lista completa armazenada em transação, seleção preservada e aviso quando indisponível; rotação remove lista antiga, falha retém cache, expiração visível; testes de concorrência e restart. Credenciais somente ciphertext; nenhuma chave devolvida.
- [ ] Expor UI com o mesmo estilo Estúdio (combo, chave mascarada, salvar/remover, atualizar, status e avisos); consulta real candidata usa composição separada, ensaio offline explicitamente fictício; não liberar geração por descoberta. Testar via navegador.
- [ ] Rodar regressões produto e UX, empacotar apenas candidato isolado. Prova Windows, revisão formal, custo e uso real continuam pendentes.
## Registro execução
- Candidato anterior recuperado e conferido pelo SHA-256 da Library; sem checkout Git ativo. Sem alteração em main.
- Catálogo: RED (módulo ausente), GREEN com fixture HTTP e paginação, ciclo de vida, limites, cache, seleção e rotação. Uso real não executado. Real metadata exige autorização do controlador local e probe DPAPI.
- Interface: ensaio Chromium; seletor de teste ambíguo com nome acessível de novos botões corrigido para role textbox e nome exato; sem relaxar asserções.
- Ícones: sugestão local demonstrativa quando conexão não configurada, integração simulada com reserva e consentimento quando ativa; sem envio de registros. Ajuda em campos e ações pedagógicas, sem decidir presença/notas.
- Ruling: catálogo de descoberta não libera geração de modelos desconhecidos; preços e políticas exigem validação individual (não inventar tarifas).
- Ruling: pacote continua somente fictício porque cofre Windows e revisão independente não foram comprovados; modo online real implementado no controlador opcional, não fornecido pelo launcher de homologação.
- Estado ativo SDD não incluído no checkpoint, toolkit runtime não recuperado nesta etapa; não alegar aceites formais ou feedback-close.
