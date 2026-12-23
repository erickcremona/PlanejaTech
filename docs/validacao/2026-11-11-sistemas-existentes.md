# Sistemas existentes — validação

> **Registro histórico — não é orientação vigente.** Este documento preserva decisões, exemplos e evidências da época, inclusive referências à implementação original. O IntegraTech atual é um toolkit sem tecnologia de produto predefinida; consulte a [arquitetura vigente](../arquitetura/base.md). Exemplos, comandos e verificações antigas não constituem requisitos atuais de adoção.

Vínculo externo com registros separados, seleção explícita, SDD incremental, snapshots/revisões do fonte original e namespace source/ no grafo. Registro e dry-run não modificam o sistema. A gestão dedicada não instala exemplos .NET; soluções pertencentes ao legado são preservadas. Templates compartilhados continuam disponíveis para novos produtos.

A verificação global npm run verify terminou com exit 0, cobrindo 24 verificações de testes, adaptadores, builds, ciclo de vida, geração e adoção. Testes SDD com fonte externo percorrem duas tarefas e checkpoints reais, usando validação/revisores explicitamente simulados. Não houve avaliação com provedores reais nem comprovação de isolamento disponível neste host.

A revisão independente identificou sobreposição de fontes e colisão entre caminhos de entradas e controle nos snapshots. Ambos foram reproduzidos por testes falhando e corrigidos; as regressões passaram. O revisor foi interrompido por limite de uso antes do parecer final; a revisão restante foi feita pelo implementador. Capacidades de validação de stacks e UI continuam limitadas aos perfis existentes e bloqueiam quando indisponíveis.

Nenhum sistema real do usuário foi anexado, nenhum fonte externo real foi alterado e não houve push ou publicação nesta implementação.
