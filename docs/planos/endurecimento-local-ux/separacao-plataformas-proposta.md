# Ajuste restrito do plano aprovado — proposta

Plano anterior b79389a5e09fbea39a33f5993ba66bfa3dc58efd987389832128ab84d4bc72a4 preservado. Nenhum loop novo iniciado. O executor Linux usa Docker e rejeita qualquer teste omitido. O oráculo anterior misturava caso portável e caso real Windows com skip, que bloquearia sem necessidade mesmo com produto correto. Separar o caso Windows em arquivo dedicado, obrigatório no Windows, sem skip, reforçando preservação bytes e ACL. O teste portável retém todas as asserções de avaliação de ACL. Sem alterar produto, escopo, contexto, requisitos, tecnologia, rollback, orçamento ou gates. A prova Windows não substitui pareceres independentes ou homologação cliente. A prova técnica da versão 257e5a14 em andamento permanece registrada e não será contada como essa prova reforçada.

Plano proposto SHA-256: c7cb62a90bded139cacf1b3bd574a5b6ec9927fee64a32209b2a7ae1fec8d1b9
