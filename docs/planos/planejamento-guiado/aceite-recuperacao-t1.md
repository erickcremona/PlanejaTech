# Recuperação controlada do incremento T1 — 23/12/2026

O responsável pelo produto autorizou expressamente em 23/12/2026 às 08:51:30 (UTC−03): “Sim, retome com os registros preservados”, em resposta à proposta de preservar os registros e retomar o mesmo candidato com uma nova validação controlada, sem custo pago e sem dispensar revisões.

O plano v3, contexto, especificação, desenho, aceite visual e requisitos permanecem os mesmos. O aceite original e plano de ação original são preservados; um novo recibo de aceite registra a autorização de recuperação, gerando nova identidade SDD sem substituir o histórico anterior.

A execução anterior `sdd-184eaf9e90e5-84a13c19fcffb008e720` perdeu seu estado local em reinicialização do ambiente. Última observação: revisão 11, validation_pending, zero tentativas iniciadas, duas correções registradas (limite). O estado original não foi recuperado; valores observados não são recibo verificável. Não se presume saldo disponível nem conclusão. O ciclo anterior não foi recriado.

- Candidato funcional preservado: commit c81136600ab71d796ccdf25b6970eda5ef324ac0; inventário anterior 8204f3743c3578fa754639724554435b7131e588a3f40b7a186de3835347f0f8.
- Prova real anterior: https://github.com/erickcremona/PlanejaTech/actions/runs/51235066468, não equivalente a checkpoint original.
- Quatro oráculos congelados preservados no commit 35c522b87a10c68b2c7cea2031b1d046966cc1ca, em .scratch/t1-proof/frozen. Seus hashes devem ser verificados antes da nova execução.
- Nova autorização limitada a uma execução de validação isolada T1 e revisões independentes obrigatórias, sem retries ou novas correções implícitas; se houver falha, registrar e parar para decisão. Candidato de produto deve permanecer byte a byte igual; apenas os registros de recuperação têm novos hashes.
- Não se trata de autorização de publicação, uso de dados reais, credenciais ou serviços pagos. T2/T3 continuam dependentes de checkpoint válido.

A nova baseline é construída de forma explícita a partir dos documentos aprovados do candidato, sem os 18 arquivos T1 adicionados identificados pelo diff Git entre 3f0ef9e e 80ed4fb. Não é apresentada como recuperação binária da baseline histórica perdida. Os testes históricos preservados são congelados nessa baseline; o candidato existente é reaplicado sem alterações de produto; a validação real deverá ser executada sobre a nova identidade, os mesmos testes e o produto exato.
