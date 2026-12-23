# Entrada e evidências do IntegraTech

**Fase:** manutenção do toolkit. **Responsável:** CTO. **Aceite:** pedido do mantenedor em 22/12/2026 para implementar as melhorias avaliadas. Não é aceite de negócio de um projeto adotado.

## Decisão
Preferir melhorar a documentação de entrada e reutilizar as verificações existentes a criar outro onboarding, executor ou gate. Um exemplo sintético isolado permite experimentar o fluxo sem instalar uma stack de produto nem consumir saldo de IA. Um registro manual opcional de métricas, alimentado pelas evidências já existentes, evita coleta automática ou nova dependência.

## Escopo e critérios
- README com três passos, pedido copiável e resultado visível; guia de primeiro projeto alinhado ao SDD v2. Preservar guias técnicos.
- Exemplo demonstrativo separado, reproduzível e claramente identificado como sintético; não copiar seus dados ou aceites para novos produtos.
- Matriz documentada de provedores, sistema operacional e verificação efetiva; estado de CI visível com ressalvas sobre simulação e isolamento.
- Evidências de adoção sanitizadas, links a melhorias verificáveis, pendências separadas e roteiro opcional de medição. Ausência de dados históricos permanece desconhecida.
- Não alterar gates, isolamento, dispatcher, catálogo, política, estado de projetos adotados, PR #7 ou publicação. Sem chamadas pagas.
- Validar links e coerência do fluxo, testar o exemplo pela entrada documentada, revisar o diff, atualizar somente os hashes controlados afetados, executar `npm test`, `npm run check` e `npm run verify`. CI Windows e Linux antes de considerar integração.
