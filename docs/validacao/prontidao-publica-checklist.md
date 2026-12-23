# Checklist de disponibilização de uma versão do IntegraTech

Este roteiro complementa as verificações automáticas. É uma orientação de manutenção do modelo, não uma exigência de tecnologia para seus produtos.

1. Fixe o commit aprovado e confira que todos os achados bloqueadores da auditoria foram tratados, com regressões e revisão independente. Valide a prova de CI geral e fixture .NET; ela não precisa ser instalada pelo usuário de outra stack.
2. Revise README/diagramas, documentação de atualização, histórico de versão, licença, avisos de terceiros e canal de relatos sensíveis. Verifique que a promessa corresponde às capacidades observadas. Mantenha os experimentos e validações de modelo real separados.
3. Use uma cópia limpa do commit aprovado para compor o pacote. Confira todo o inventário rastreado; a varredura de padrões não inspeciona binários nem todo histórico. Não inclua anexos de sessões, logs, `.scratch`, `.integratech`, `qa-artifacts`, saídas de publicação, caches, credenciais, arquivos de produtos alheios ou dados pessoais. Gitignore não retira arquivos previamente rastreados. Revise binários e histórico de forma apropriada antes de divulgar.
4. Prepare um ZIP do commit com caminho de conteúdo fixo, SHA-256 dos bytes e referência do commit, sem segredo de build. Extraia-o em pasta nova sem `.git` e use o procedimento público de adoção; confira `verify`, primeira intenção/retomada, materialização fictícia, validação e próxima ação. Faça prova semelhante via template. Não use a mesma pasta que contém dados reais. Registre a versão exata e a evidência do ensaio.
5. Confirme com pessoas convidadas em beta controlada (incluindo iniciantes) se compreendem a próxima decisão, limitações, gastos e como recuperar de um bloqueio. Não use dados reais ou chamadas externas sem autorização específica. Colete feedback minimizado somente após revisão do participante.
6. Promova uma tag de versão imutável e publique o pacote/changelog somente após autorização de publicação e gates aplicáveis. Não apresente beta como suporte universal; indique limites por provedor, runtime, host e tipo de entrega. Faça atualização em projeto já adotado em cópia separada antes de recomendá-la a todos.

A aprovação de uma versão do toolkit não publica automaticamente produtos adotados nem certifica uma sessão nativa de IA, Windows do usuário ou isolamento de sistema operacional.
