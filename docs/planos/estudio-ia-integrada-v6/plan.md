# V6 Implementation Plan
Goal: usar plano ChatGPT nos campos de planejamento já aprovados.
Architecture: cofre separado, controlador contextual SQLite por modo, prévia efêmera vinculada à seleção; reutilizar UI contextual e transporte SIWC.
Spec: design.md
1. TDD: migração 14 e controlador de ativação/preview/consentimento, captura de tentativa antes de despacho, falha incerta bloqueada duravelmente, recuperação com prazo e consentimento; preservar V5.
2. TDD: runtime não permite habilitar real sem caminho de launcher e autorização; normal fixture permite jornada simulada. Native gate verifica prova, consentimento e separa cofre; recusa/erro mantém offline.
3. TDD E2E: ativação, configuração, clique ✦, tema, prévia, créditos, revisão e acrescentar; nenhuma gravação do plano antes do aceite normal; duas solicitações distintas, desligar e ausência de fallback; axe e reflow.
4. Regressão completa e build, manifesto/ZIP Windows, fonte/evidências. Teste nativo real pelo usuário; revisão independente e main pendentes.

Execução: tarefas 1–4 aptas em homologação fictícia; 157 Node + 50 E2E. Retomada de checkpoint sem toolkit ativo, sem pareceres ou aceite de produção inventados.
