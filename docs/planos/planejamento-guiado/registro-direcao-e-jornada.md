# PlanejaTech — direção visual e jornada inicial (proposta)
 
**Direção escolhida:** Planejamento guiado (proposta 2, SHA-256 db94514826e4a17686f20e1eb53f11ed7531fa1953d7c4fe882e7313e8751c70).
Em 22/12/2026 às 22h43 (Brasília), o responsável escolheu explicitamente a direção 2. A escolha é de identidade visual, não aceite de toda a jornada, código, plano de negócio ou design de entrega.
 
## Jornada inicialmente proposta
1. Primeira configuração: cadastrar/reutilizar turma, ano e disciplina, sem lista de alunos.
2. Definir período configurável, objetivos, conteúdos e seleção verificável de habilidades; rascunho permitido.
3. Criar aula ligada ao período com dados reaproveitados, editáveis de forma independente.
4. Gravar localmente e oferecer "Ver plano", "Planejar outra aula", "Meus planos". Erro de gravação nunca anuncia sucesso.
 
Os mockups usam dados fictícios e datas ilustrativas; no passo 1, retirar o chip de bimestre enquanto o professor ainda não escolheu o período. A interface se adapta a telas pequenas com ilustração oculta e campos em uma coluna. Não há prova de produto implementado. States vazio, validação, erro, offline e retomada serão inspecionados no protótipo interativo e cobertos por E2E.
 
## Referências de decisão
- GOV.UK Design System — tarefas múltiplas: passos e estados explícitos.
- W3C WCAG 2.2 — foco visível e sem obstrução.
- SEDU — formação docente e planejamento: integração de currículo e intervenção; não prova UX.
 
## Artefatos propostos
- `visual/00-inicio-guiado.png`: `db94514826e4a17686f20e1eb53f11ed7531fa1953d7c4fe882e7313e8751c70`
- `visual/01-turma-e-disciplina.png`: `c0055c1884dd4a4285b7792d884ea2c84bb63a0ee7509f5ccd965c4500291de4`
- `visual/02-plano-do-periodo.png`: `7b67f7cc0a7e9fd4c95d0d861d354cbbea846b775b525d7679691bbd76ffed37`
- `visual/03-plano-de-aula.png`: `794810cde28b661193ec3613b882a64b4f92fefdd15a3791cbe8b928d266a5ba`
- `visual/04-plano-salvo.png`: `b24264ae321a5bf2b711cbcd8035c3da880a039b7c8e8d4d1b3c7ff51a386347`

`interface-design-draft.json` segue o contexto atual e permanece draft. `domain-consultation-candidate.json` registra consulta local ao especialista e hashes para a próxima fase. Aguardam aceite das telas e plano SDD. Sem modificação da main ou execução de implementação, testes reais de UI ou modelo externo pago nesta etapa.
