# B6 — proposta de correção isolada de oráculo
**Proposta não aprovada; não ativar nesta preparação.** Escopo do produto EC03–07, responsabilidades, integração, privacidade, revisores, critérios e limites permanecem os mesmos. Nenhum código de produto é modificado nesta proposta.

B5 foi aprovado explicitamente em 2026-12-25T21:27:27Z. O estado oficial B5 registrado em rev3, run sdd-9ecbb9e10de3-3567f1267846fb1c4dcd, permanece preservado e imutável (SHA registrado f802ce112e54e4debf2642a070270cf580be1aca45f7bd254c0bfddd22b4583d). A base de fonte limpa é archive do commit B5 64e65c393022fd58d119c0c3acabd48c2de35675, tree aa080ebdfd840e85c085e3be1250599a122078ce, fingerprint de produto f1bf6c9f26685e216b3d115eae4e0b2dd0ef14d97ef19af9e979ada2a73d3b25. B5 não recebe substituição de testes, reset, validação ou aprovação fictícia.

## Defeito e ajuste de fixture
No Node.js v24.24.0, uma linha retornada por DatabaseSync/StatementSync.get() tem protótipo nulo. O teste B5 (SHA 1a755317f2d32ca555f9300f30d9377049b7e8f2eff2f3953510c9e774d60fbf), na linha 227, compara estritamente essa linha a um literal de protótipo Object.prototype. Mesmo com todos os campos iguais a comparação falha. A cópia B6 normaliza apenas o container da linha por spread e mantém assert.deepEqual de node:assert/strict; não muda consultas, valores esperados, contagem, permissões, etapas históricas, cenários, dados ou outras asserções. Spread conserva as propriedades enumeráveis, inclusive campo inesperado; valor errado, campo extra ou linha ausente ainda falham. A prova diagnóstica da equipe sobre código candidato, sem alterar os bytes congelados B5, passou toda a migração staged/direct e restauração, mas não substitui validação oficial.

Prova local independente sobre SQLite :memory: constatou o protótipo nulo; a igualdade original falhou, a proposta passou, e valor diferente, propriedade extra e linha ausente falharam como esperado. Na base de produto histórica v20 sem implementação, tanto B5 quanto B6 continuaram RED no teste de migração: o registro esperado não existe, porque o backfill da seleção prefixada ainda não ocorre nesta base. B6 não simula o registro nem elimina a prova de backfill.

## Vínculos da proposta
- Base B6 SHA-256 do inventário: 3a08ca91c256142a00990468c2ae5b915932944705c410d2b43654c19cedb655.
- Teste proposto SHA: a00c0d3a645be95dac7aff0f137d0aec1b0666fdfa6aaf4e4bb076f3f3497bfb.
- Especificação SHA: 97d7dffcf04bdb63ee0b10e92b85e070dd1b9f2eb941efb21c8691e1263bbddd.
- Desenho SHA: 677156a9e3e8bec31c26dd0b1a775a35f7af144778e86bbcd10166739ed9d5ef.
- Decisão arquitetural digest: 4b81a2ef8b0bd4bf859d16d0501411323725ed93e671e18df55d7a2b097a9054.
- Plano SHA: 851ffd6088fd875afee5ba200d4f35783abf94afa73017efb6b750cca1b77f63.

Os três contratos estruturais passaram. System-design-assess permanece required, e inspectArchitectureDecision com requireApproval:false reconhece a decisão. O sdd-plan-check oficial bloqueia a proposta ainda não aprovada/ativa, sem autorização de implementação B6. Se o responsável aprovar explicitamente os hashes, a nova época poderá ser ativada com o estado B5 histórico integralmente preservado, a base B6 congelada antes da aplicação do candidato, e nova validação formal, revisões independentes e demais gates sobre os bytes efetivos do candidato. Não contabilizar revisão/validação anterior como aprovação B6.
