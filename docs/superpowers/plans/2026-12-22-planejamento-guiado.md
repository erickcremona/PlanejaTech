# Planejamento guiado — plano de implementação da primeira jornada

> **Para executores:** siga o plano sequencial e os gates do toolkit; use implementação orientada a testes, revisão independente e validação do candidato exato. Este documento acompanha a proposta SDD v2 revisada após pareceres de desenho, não é aceite de execução. Os hashes do pacote v2 são registrados em revisao-preliminar-v2.md.

**Objetivo:** criar a primeira jornada funcional local do PlanejaTech, da turma e período à aula vinculada, rascunho e confirmação real.

**Arquitetura:** monólito modular local aprovado; runtime Node serve o frontend React/Vite em loopback e coordena módulos currículo/planejamento e banco SQLite. O navegador não acessa diretamente banco, arquivos ou credenciais.

**Tecnologias:** Node 24.24.0, React/ReactDOM 19.3.1, Vite 8.3.7; SQLite com adaptador node:sqlite candidato sujeito a prova; Playwright 1.65.0 e axe 4.14.0; lockfile e sem CDN. Não instalar .NET para o produto.

**Especificação e plano:** references/propostas/planejamento-guiado/{functional-spec,technical-design,business-plan-v2}.json; os bytes são vinculados pelos hashes no plano SDD. Consulte o contexto, especialista, referências de interface e telas aceitas em docs/planos/planejamento-guiado.

## Restrições globais

- Nenhum aluno nominal, conta externa, pagamento ou chamada IA; o fluxo básico funciona local e offline. Nunca inventar habilidades BNCC.
- Os mockups são referência visual escolhida pelo responsável; não pré-preencher dados fictícios em banco real. Status de sucesso só após gravação confirmada. O bimestre não aparece antes de sua definição.
- Antes de código de negócio, fechar as revisões de desenho de segurança, arquitetura, dados e UX aplicáveis, e registrar aceite do plano. Observar protótipo renderizado, com estados e tamanhos representativos. Não fabricar parecer, orçamento ou isolamento.
- Runtime local em 127.0.0.1; observar o protocolo SEC-D01/D02/D04 do desenho v2, inclusive expiração e troca atômica, Host/Origin exatos, CSRF, CSP, texto literal, caminhos e dados/QA segregados. Sem CORS, sem exposição arbitrária de arquivos; nenhuma senha/token/conteúdo pedagógico em logs. Não alegar proteção contra software executado na mesma conta.
- Testes reais e rascunhos em diretório descartável, não no caminho real do professor. Transação e operação estável para evitar gravações duplicadas. Protocolo de edição: entityId nulo para criar, ID existente para alterar, expectedRevision para alterar, operationId novo por ação de edição. Dentro da mesma transação, checar action+operationId e digest do payload ANTES de verificar expectedRevision: replay idêntico após commit devolve o resultado original, diferente conflita, operação nova valida a revisão atual. Testar replay pós-commit e duas abas explicitamente. Preservar original do plano ao criar/editar aula.
- Windows 10/11 alvo futuro de instalação. E2E browser em executor suportado; não declarar instalador, distribuição, exportação, backup completo ou qualidade real da assistência de IA nesta primeira jornada.

## Foco da revisão

1. Repetição do clique ou requisição sem novo registro duplicado (T1 e T3).
2. Diretório local não disponível, erro durante commit: conservar versão íntegra e formulário; jamais mostrar sucesso (T1–T3).
3. Host/Origin de outra página, sessão ausente e caminhos inesperados: rejeitar antes do banco (T1).
4. Datas invertidas, data de aula fora do período, duração não positiva e catálogo ausente: erros claros, rascunho preservado (T2 e T3).
5. Janela pequena, zoom, teclado e foco; retomada após fechamento e ausência de rede (T1–T3).

### T1 — Base local e turma/disciplina

**Arquivos e ownership:** SDD task guiado-turma-base. Runtime em src/runtime, currículo em src/modules/curriculo, frontend em frontend; provas tests/runtime-local.test.mjs, tests/turmas.test.mjs e frontend/tests/turma.spec.mjs.

**Interfaces planejadas:** runtime startLocalApplication({dataDirectory, port:0}) → endereço loopback, função close e sessão de teste controlada; currículo saveClassAndSubject({operationId, schoolYear, segment, grade, className, subjectName}) → IDs estáveis classId, subjectId; listClassesAndSubjects() → registros; DTO validado no servidor. O contrato HTTP será fixado antes de congelar cada teste; sessão e storage isolados do renderer.

- [ ] Preparar oráculos Node RED e autorização por runner antes ou conforme procedimento suportado de T1: inicialização em diretório fictício, bind 127.0.0.1, host/origin/sessão negados, entrada inválida, operação repetida gera um vínculo único, rollback/reabertura, não rede externa. Teste de seleção técnica do SQLite exige transação, reabrir e consultar os mesmos valores; se contraindicado, bloquear e avaliar opção alternativa com aceite.
- [ ] Executar provas RED pelo command do plano, verificar que falham pela ausência da capacidade.
- [ ] Implementar launcher/runtime local, schema inicial versionado e armazenamento com queries parametrizadas; rotas limitadas. Implementar primeira tela aprovada e rótulos, estado vazio e reutilização.
- [ ] Rodar testes GREEN, build e browser turma; teclado/zoom/foco e erro de gravação. Registrar revisão e candidato no loop. Nada de deploy ou integração antecipada.

### T2 — Plano do período e catálogo curricular seguro

**Arquivos e ownership:** SDD task guiado-plano-periodo. Módulo planejamento, seletor local/currículo, extensão restrita de src/runtime para rotas/migrações, UI correspondente; tests/periodo.test.mjs, tests/catalogo.test.mjs e browser periodo.

**Interfaces:** savePeriod({operationId,periodId,expectedRevision,classId,subjectId,label,periodicity,start,end,objectives,contents,skillIds,status}) → periodId, revision; getPeriod(periodId) → estado; listPeriods({classId,subjectId}) → lista. searchSkills({query,year,subject}) → resultado versionado/indisponível. A fonte oficial e hash ficam vinculados ao catálogo e às habilidades; fixture identificada de QA não é catálogo real.

- [ ] Retomar checkpoint T1 e iniciar T2 conforme frontier; só então preparar e vincular novos oráculos RED pelo procedimento suportado, preservando todos os anteriores. RED: vínculo existente, intervalo inválido, rascunho retomado, catálogo indisponível, seleção de ID inexistente rejeitada, versão e proveniência conferidas. Falha de commit não cria novo período.
- [ ] Executar RED; implementar período e UI aprovada. Permitir rascunho sem habilidade; se catálogo nacional oficial integral ainda não estiver demonstrado, desabilitar seleção real com explicação, nunca preencher códigos inventados. Dados fictícios apenas QA.
- [ ] GREEN: Node testes do período/catálogo, regressão T1, build e browser período. Provar acessibilidade relevante. Revisores técnicos e UX conforme gates.

### T3 — Criar aula, salvar e retomar, QA E2E

**Arquivos e ownership:** SDD task guiado-plano-aula. Planejamento, extensão restrita de src/runtime para rotas/migrações, frontend e provas tests/aulas.test.mjs, tests/retomada.test.mjs e frontend/tests/jornada-guiada.spec.mjs.

**Interfaces:** createLessonDraft({periodId}) → DTO editável independente, sem confirmar persistência; saveLesson({operationId,lessonId,expectedRevision,periodId,title,date,durationMinutes,objective,content,method,resources,assessment,skillIds,status}) → lessonId, revision; getLesson(lessonId) → conteúdo persistido; listLessons(periodId) → ordenação. Alterar aula não modifica período original. Repetir operationId recupera o mesmo resultado.

- [ ] Retomar checkpoint T2 e iniciar T3 conforme frontier, vincular novos oráculos pelo procedimento suportado sem enfraquecer anteriores. RED: aula reaproveita os campos e permite editar sem modificar período; duplicação de operação, data fora do período, validação, falha transacional, rascunho e reabertura sem rede.
- [ ] Implementar editor, leitura e confirmação com as telas aprovadas; Meu planos/planejar outra mantêm contexto; IA desativada. Salvar rascunho e plano distintos, confirmar somente após commit.
- [ ] GREEN: rodar toda suíte Node, build, Playwright real com fixture fictícia e axe. Testar fluxo primeira abertura → turma → período → aula → salvar → fechar processo → reabrir, inclusive navegação por teclado, zoom, janela estreita e estado de erro. Bloquear tráfego externo nas provas, medir zero chamadas, preservar registros e capturas. Nenhum skip contado como prova.
- [ ] Solicitar revisões independentes previstas (código, segurança, arquitetura, dados, UX), atestar a mesma versão candidata, integrar somente se resultado autorizado verde. Se executor/revisão não puder ser comprovado, registrar bloqueio específico e alternativa formal; não alterar gate para concluir.

## Depois dessa jornada

Exportação DOCX/PDF por perfil de escola, registro do realizado e replanejamento avançado, backup/restauração completo, catálogo BNCC integral com fonte oficial verificável, assistência IA opcional e prova de pacote instalado Windows 10/11 são incrementos subsequentes. Não declarar lançamento com este incremento apenas.
