# Revisão consultiva independente (não parecer formal)
25/12 12h30 BRT — análise independente de assets/store/validate/database/local-app e testes. Sem execução externa, alteração de código ou acesso a credenciais. Findings priorizados:
* ALTA: JPEG falso SOI+SOF0 len8 (0 componentes)+SOS len2+EOI aceita como pronto. Fixture ffd8ffc00008080001000100ffda0002ffd9. PNG indexado sem PLTE e ordem de chunks. Garantir PNG válido e só habilitar JPEG quando decoder real demonstrado; não declarar parser como prova de decode.
* ALTA: milhões de linhas de chunk de 1 byte até quota nominal; impor teto de partes e número de uploads/pending por projeto. 
* ALTA: listagem .all payload completo (500 × 256 KiB + cópias), histórico sem limite. Paginar sumários e limitar metadata/histórico para memória do celular.
* MÉDIA: begin e append idempotência e retorno perdido; testar replay exato e conflito de bytes.
* MÉDIA: duplicação com mídia compartilhada e quota combinada, listagem da mídia que pertence à origem; evitar duplo armazenamento.
* MÉDIA: ducking string truthy, fade somado e início+duração excedem limite; conferir duração do áudio real. 
* MÉDIA: backup apenas soma bytes; restaurar em diretório descartável, verificar referência, hash e histórico. 
* LIMITE: payload UTF-8 pode exceder limite de requisição mesmo com quantidades por campo; limite agregado explícito e feedback.
A correção deve preservar os oráculos R1/R2/R3 e criar novo ciclo/documento de teste; nunca falsificar parecer formal. 
R3 plano e86b20b14eaddc72c98d9af3391d19b4bfa4dab81c37ec526a7214d833548691; ciclo sdd-802e30a1c544-c90cf2cee33479e6d7a6, candidato 9347b66f343bebe04ded92f6dc629eb9d1e5353492d1a66000b9fa4c48b17c4e, revision 5. Testes Node 252/252; navegador 2/2 (diagnóstico, incluindo axe observado). Executor formal real CI 51807307362 bloqueado antes do início no ui-source-record; workflow posterior apenas diagnóstico. R4 não altera arquitetura, classificação ou escopo: incorpora critérios de segurança e dados da revisão consultiva. R1/R2/R3 intactos.
